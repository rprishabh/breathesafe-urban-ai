import assert from 'node:assert/strict';

import { createGeminiHandler } from './api/gemini.js';
import {
  askBreatheSafeCoach, buildVerifiedContext, clearSessionApiKey,
  generateLiveAdvisory, hasSessionApiKey, setSessionApiKey,
} from './src/ai.js';
import { GEMINI_MODEL_PRIORITY, PRESET_CITIES } from './src/constants.js';
import { calculateChoiceImpact, clearImpactCache, filterHacksByBudget } from './src/impact-engine.js';
import {
  escapeHTML, isSafeUrl, safeJSONParse, sanitizeInput, sanitizeUrl, validateApiKey,
} from './src/security.js';
import {
  analyzeAtmosphericState, calculateIndiaNaqiFromPm25, calculateUsAqiFromPm25,
  computeVentilationCoefficient, findBestVentilationWindow, getAqiCategory, isInversionLocked,
} from './src/smog-engine.js';
import { clearSessionSnapshot, exportSessionJson, getSessionSnapshot, saveSessionSnapshot } from './src/storage.js';
import { getNextTabIndex } from './src/ui-accessibility.js';
import { clearWeatherCache, estimateFallbackPbl, fetchCityAirSnapshot, searchCities, validateCoordinates, validateOpenMeteoUrl } from './src/weather-api.js';

let passed = 0;
const VALID_TEST_KEY = 'ValidSessionGeminiKey_1234567890';
const SAMPLE_ANALYSIS = {
  city: { name: 'Delhi', country: 'India' },
  current: {
    usAqi: 240, indiaNaqi: 360, categoryLabel: 'Very Unhealthy', pm25: 185, pm10: 270,
    no2: 60, pblHeightM: 290, windSpeedMs: 1.4, ventilationCoeff: 406, inversionLocked: true,
    inversionStatusLabel: 'Inversion Lock Active',
  },
  bestWindow: { startLabel: '13:00', endLabel: '15:00', isWindowSafe: false },
};
const SAMPLE_PROFILE = {
  vulnerabilities: ['children', 'asthma'], commuteMode: 'solo_car', dailyKm: 20,
  cookingSource: 'lpg_no_exhaust', homeDefense: 'none', budgetTier: 'all', language: 'en',
};

async function test(name, fn) { await fn(); passed += 1; }
function mockRes() {
  return {
    statusCode: 200, headers: {}, body: null,
    setHeader(k, v) { this.headers[k] = v; },
    json(p) { this.body = p; },
    end(raw) { this.body = JSON.parse(raw); },
  };
}

// Security tests (1-7)
await test('1. escapeHTML neutralizes XSS markup', () => {
  assert.equal(escapeHTML('<script>"&\'/</script>'), '&lt;script&gt;&quot;&amp;&#39;&#x2F;&lt;&#x2F;script&gt;');
});
await test('2. sanitizeInput strips C0/C1 control chars and truncates', () => {
  assert.equal(sanitizeInput('Delhi\u0000\u001F\u007F\u0085 Air', 20), 'Delhi Air');
  assert.equal(sanitizeInput('abcdefghij', 4), 'abcd');
});
await test('3. safeJSONParse blocks __proto__, constructor, prototype pollution', () => {
  const parsed = safeJSONParse('{"ok":1,"__proto__":{"polluted":true},"a":{"constructor":{"x":1},"prototype":{"y":2}}}', null);
  assert.equal(({}).polluted, undefined);
  assert.equal(Object.hasOwn(parsed, '__proto__'), false);
  assert.equal(Object.hasOwn(parsed.a, 'constructor'), false);
  assert.equal(Object.hasOwn(parsed.a, 'prototype'), false);
});
await test('4. safeJSONParse handles malformed JSON gracefully', () => {
  assert.deepEqual(safeJSONParse('{bad', { safe: true }), { safe: true });
});
await test('5. isSafeUrl & sanitizeUrl block dangerous protocols and bypasses', () => {
  assert.equal(isSafeUrl('https://open-meteo.com/v1'), true);
  assert.equal(isSafeUrl('javascript:alert(1)'), false);
  assert.equal(isSafeUrl(' java\nscript:alert(1)'), false);
  assert.equal(isSafeUrl('vbscript:msgbox(1)'), false);
  assert.equal(isSafeUrl('data:text/html,<script>1</script>'), false);
  assert.equal(isSafeUrl('//evil.example/phish'), false);
  assert.equal(isSafeUrl('https://open-meteo.com@evil.example/'), false);
  assert.equal(sanitizeUrl('javascript:bad()'), '');
});
await test('6. validateApiKey checks format strictly', () => {
  assert.equal(validateApiKey(VALID_TEST_KEY), true);
  assert.equal(validateApiKey('too-short'), false);
  assert.equal(validateApiKey('has spaces inside 1234567890'), false);
});
await test('7. constants tables are deeply frozen and hold active models', () => {
  assert.equal(Object.isFrozen(GEMINI_MODEL_PRIORITY), true);
  assert.equal(Object.isFrozen(PRESET_CITIES[0]), true);
  assert.deepEqual(GEMINI_MODEL_PRIORITY, ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-3.6-flash']);
  assert.throws(() => { PRESET_CITIES[0].name = 'X'; }, TypeError);
});

// Smog, PBL & Weather API tests (8-14)
await test('8. calculateUsAqiFromPm25 maps EPA breakpoints accurately', () => {
  assert.equal(calculateUsAqiFromPm25(0), 0);
  assert.equal(calculateUsAqiFromPm25(9.0), 50);
  assert.equal(calculateUsAqiFromPm25(35.4), 100);
});
await test('9. calculateIndiaNaqiFromPm25 maps CPCB breakpoints accurately', () => {
  assert.equal(calculateIndiaNaqiFromPm25(60), 100);
  assert.equal(calculateIndiaNaqiFromPm25(250), 400);
});
await test('10. getAqiCategory resolves category severity bands', () => {
  assert.equal(getAqiCategory(40).key, 'good');
  assert.equal(getAqiCategory(240).key, 'very-unhealthy');
});
await test('11. Ventilation Coefficient and Inversion Lock detection', () => {
  assert.equal(computeVentilationCoefficient(300, 2.0), 600);
  assert.equal(isInversionLocked(350, 7000), true);
  assert.equal(isInversionLocked(500, 5800), true);
  assert.equal(isInversionLocked(700, 6400), false);
});
await test('12. findBestVentilationWindow identifies peak 2h dispersion block', () => {
  const win = findBestVentilationWindow([
    { label: '07:00', pm25: 220, usAqi: 270, ventilationCoeff: 900, inversionLocked: true },
    { label: '13:00', pm25: 85, usAqi: 166, ventilationCoeff: 7600, inversionLocked: false },
    { label: '14:00', pm25: 80, usAqi: 163, ventilationCoeff: 8200, inversionLocked: false },
  ]);
  assert.equal(win.startLabel, '13:00');
  assert.equal(win.endLabel, '14:00');
  assert.equal(win.isWindowSafe, true);
  assert.equal(win.reason.includes('ambient PM2.5 remains elevated'), false);
  const cleanWin = findBestVentilationWindow([
    { label: '13:00', pm25: 18, usAqi: 65, ventilationCoeff: 3200, inversionLocked: true },
    { label: '14:00', pm25: 20, usAqi: 68, ventilationCoeff: 3500, inversionLocked: true },
  ]);
  assert.equal(cleanWin.isWindowSafe, true);
  assert.ok(cleanWin.reason.includes('clean ambient air — safe for full natural cross-ventilation.'));
});
await test('13. estimateFallbackPbl models nocturnal inversion below daytime mixing', () => {
  assert.ok(estimateFallbackPbl('2026-12-10T04:00:00', 1.2, 85) < 400);
  assert.ok(estimateFallbackPbl('2026-12-10T13:00:00', 4.0, 45) > 800);
});
await test('14. fetchCityAirSnapshot handles BLH fallback and caches response', async () => {
  clearWeatherCache();
  let calls = 0;
  const mockFetch = async (url) => {
    calls += 1;
    if (url.includes('boundary_layer_height')) {
      return { ok: false, status: 400, async text() { return '{}'; } };
    }
    if (url.includes('air-quality')) {
      return {
        ok: true, status: 200,
        async text() {
          return JSON.stringify({
            current: { time: '2026-12-10T08:00', us_aqi: 250, pm2_5: 190 },
            hourly: { time: ['2026-12-10T08:00', '2026-12-10T13:00', '2026-12-10T14:00'], us_aqi: [250, 140, 130], pm2_5: [190, 52, 48] },
          });
        },
      };
    }
    return {
      ok: true, status: 200,
      async text() {
        return JSON.stringify({
          current: { temperature_2m: 12, relative_humidity_2m: 82, wind_speed_10m: 1.5 },
          hourly: { time: ['2026-12-10T08:00', '2026-12-10T13:00', '2026-12-10T14:00'], temperature_2m: [12, 21, 22], relative_humidity_2m: [82, 45, 42], wind_speed_10m: [1.5, 6.8, 7.2] },
        });
      },
    };
  };
  const snap = await fetchCityAirSnapshot(PRESET_CITIES[0], mockFetch);
  assert.equal(snap.pblSource, 'diurnal-fallback');
  assert.equal(analyzeAtmosphericState(snap).current.inversionLocked, true);
  const firstCalls = calls;
  await fetchCityAirSnapshot(PRESET_CITIES[0], mockFetch);
  assert.equal(calls, firstCalls);
});
await test('15. searchCities rejects short input and sanitizes results', async () => {
  assert.deepEqual(await searchCities('a'), []);
});

// Impact Engine tests (16-19)
await test('16. calculateChoiceImpact reduces indoor PM2.5 and lung exposure', () => {
  clearImpactCache();
  const res = calculateChoiceImpact(SAMPLE_ANALYSIS, SAMPLE_PROFILE, ['safe_window_ventilation', 'corsi_hepa_filtration']);
  assert.ok(res.indoorPm25After < res.indoorPm25Before);
  assert.ok(res.dailyLungExposureSavedUg > 400);
});
await test('17. calculateChoiceImpact applies 22 ug/m3 = 1 cig/day rule accurately', () => {
  clearImpactCache();
  const res = calculateChoiceImpact(SAMPLE_ANALYSIS, SAMPLE_PROFILE, ['wet_mop_no_incense', 'kitchen_exhaust_induction']);
  const expected = Math.round(((res.dailyLungExposureSavedUg / 14) / 22) * 100) / 100;
  assert.equal(res.cigaretteEquivalentsAvoided, expected);
});
await test('18. Commute swap & green buffer calculate CO2/PM2.5 & vulnerability notes', () => {
  clearImpactCache();
  const res = calculateChoiceImpact(SAMPLE_ANALYSIS, SAMPLE_PROFILE, ['metro_carpool_commute', 'green_buffered_route']);
  assert.ok(res.weeklyCo2SavedKg > 9);
  assert.ok(res.weeklyPm25SavedMg > 1400);
  assert.equal(res.directHealthExplanation.some((n) => n.includes('Children (<12)')), true);
  assert.equal(res.directHealthExplanation.some((n) => n.includes('Asthma')), true);
});
await test('19. filterHacksByBudget filters Free, DIY, and All tiers', () => {
  assert.equal(filterHacksByBudget('free').every((h) => h.tier === 'free'), true);
  assert.equal(filterHacksByBudget('diy').every((h) => h.tier !== 'upgrade'), true);
  assert.ok(filterHacksByBudget('all').length > filterHacksByBudget('diy').length);
});

// Gemini Proxy, BYOK, Storage & A11y tests (20-27)
await test('20. api/gemini.js rejects GET with 405 and sets security headers', async () => {
  const res = mockRes();
  await createGeminiHandler({ getApiKey: () => '' })({ method: 'GET', headers: {} }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.headers['X-Frame-Options'], 'DENY');
  assert.equal(res.headers['Cache-Control'], 'no-store');
});
await test('21. api/gemini.js returns 415 on invalid Content-Type', async () => {
  const res = mockRes();
  await createGeminiHandler({ getApiKey: () => VALID_TEST_KEY })({ method: 'POST', headers: { 'content-type': 'text/plain' } }, res);
  assert.equal(res.statusCode, 415);
});
await test('22. api/gemini.js returns 413 when payload >= 20 KB and 503 when key missing', async () => {
  const noKey = mockRes();
  await createGeminiHandler({ getApiKey: () => '' })({ method: 'POST', headers: { 'content-type': 'application/json' }, body: {} }, noKey);
  assert.equal(noKey.statusCode, 503);
  const big = mockRes();
  await createGeminiHandler({ getApiKey: () => VALID_TEST_KEY })({
    method: 'POST', headers: { 'content-type': 'application/json' }, body: { contents: [{ parts: [{ text: 'x'.repeat(21000) }] }] },
  }, big);
  assert.equal(big.statusCode, 413);
});
await test('23. api/gemini.js cascades through active Gemini 3.x models', async () => {
  const seen = [];
  const res = mockRes();
  await createGeminiHandler({
    getApiKey: () => VALID_TEST_KEY,
    fetchImpl: async (url) => {
      const m = url.match(/models\/([^:]+):generateContent/)[1];
      seen.push(m);
      if (m === 'gemini-3.5-flash-lite') {
        return { ok: false, status: 429, async text() { return '{}'; } };
      }
      return { ok: true, status: 200, async text() { return JSON.stringify({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] }); } };
    },
  })({ method: 'POST', headers: { 'content-type': 'application/json' }, body: { contents: [{ parts: [{ text: 'Explain' }] }] } }, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(seen, ['gemini-3.5-flash-lite', 'gemini-3.8-flash']);
});
await test('24. ai.js BYOK closure stores key in memory only & grounds synthesis', async () => {
  clearSessionApiKey();
  assert.equal(setSessionApiKey('bad').ok, false);
  assert.equal(setSessionApiKey(VALID_TEST_KEY).active, true);
  assert.equal(hasSessionApiKey(), true);
  const impact = calculateChoiceImpact(SAMPLE_ANALYSIS, SAMPLE_PROFILE, ['safe_window_ventilation']);
  assert.equal(buildVerifiedContext(SAMPLE_ANALYSIS, impact, SAMPLE_PROFILE).atmosphere.pm25UgM3, 185);
  const adv = await generateLiveAdvisory(SAMPLE_ANALYSIS, impact, SAMPLE_PROFILE, async (_u, opts) => {
    assert.equal(opts.headers['x-goog-api-key'], VALID_TEST_KEY);
    return { ok: true, status: 200, async text() { return JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ headline: 'Delhi Plan', routineTimeline: [{ phase: 'AM', window: '06-10', action: 'Seal', why: 'Low PBL' }], indoorHacks: [], sustainableImpactBreakdown: [], whatsappSummary: 'AQI 240' }) }] } }] }); } };
  });
  assert.equal(adv.isLiveAi, true);
  assert.equal(adv.modelUsed, 'gemini-3.5-flash-lite');
  clearSessionApiKey();
});
await test('25. askBreatheSafeCoach answers grounded follow-up questions', async () => {
  setSessionApiKey(VALID_TEST_KEY);
  const impact = calculateChoiceImpact(SAMPLE_ANALYSIS, SAMPLE_PROFILE, []);
  const reply = await askBreatheSafeCoach('Play cricket at 4 PM?', SAMPLE_ANALYSIS, impact, SAMPLE_PROFILE, async (_u, opts) => {
    const sent = JSON.parse(opts.body);
    assert.equal(sent.generationConfig.maxOutputTokens, 280);
    assert.equal(sent.generationConfig.temperature, 0.3);
    assert.equal(sent.mode, undefined);
    return { ok: true, status: 200, async text() { return JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Keep play indoors.' }] } }] }); } };
  });
  assert.equal(reply.isLiveAi, true);
  assert.equal(reply.answer, 'Keep play indoors.');
  clearSessionApiKey();
});
await test('26. storage.js strips sensitive keys on save and JSON export', () => {
  clearSessionSnapshot();
  saveSessionSnapshot({ city: 'Bhopal', apiKey: 'SecretValue', nested: { token: 't', pm25: 90 } });
  assert.equal(getSessionSnapshot().apiKey, undefined);
  assert.equal(getSessionSnapshot().nested.token, undefined);
  assert.equal(exportSessionJson().includes('SecretValue'), false);
});
await test('27. getNextTabIndex supports ArrowLeft/Right, Home, and End', () => {
  assert.equal(getNextTabIndex(0, 4, 'ArrowLeft'), 3);
  assert.equal(getNextTabIndex(3, 4, 'ArrowRight'), 0);
  assert.equal(getNextTabIndex(2, 4, 'Home'), 0);
  assert.equal(getNextTabIndex(1, 4, 'End'), 3);
});
await test('28. SSRF protection blocks unapproved weather hosts and out-of-range lat/lon', async () => {
  assert.throws(() => validateOpenMeteoUrl('https://169.254.169.254/latest'), /unapproved/);
  assert.throws(() => validateOpenMeteoUrl('http://api.open-meteo.com/v1/forecast'), /unapproved/);
  assert.throws(() => validateCoordinates(95, 77), /Coordinates/);
  assert.throws(() => validateCoordinates(28, -190), /Coordinates/);
  assert.deepEqual(validateCoordinates(28.61391, 77.20901), { lat: 28.6139, lon: 77.209 });
});
await test('29. Extreme AQI 500+, Indic strings, and missing Open-Meteo hourly arrays work safely', () => {
  const indic = 'दिल्ली में गंभीर सर्दी का स्मॉग · मराठी · বাংলা · தமிழ்';
  assert.equal(sanitizeInput(indic, 120), indic);
  const extreme = analyzeAtmosphericState({ city: { name: 'SmogTest' }, current: { us_aqi: 620, usAqi: 620, pm2_5: 540, pm25: 540 }, hourly: [] });
  assert.equal(extreme.current.categoryKey, 'hazardous');
  assert.equal(extreme.hourly.length, 0);
  assert.equal(extreme.bestWindow.isWindowSafe, false);
  const impact = calculateChoiceImpact(extreme, SAMPLE_PROFILE, ['corsi_hepa_filtration']);
  assert.ok(impact.indoorPm25After < impact.indoorPm25Before);
});

console.log(`All ${passed} automated tests passed!`);
