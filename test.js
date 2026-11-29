import assert from 'node:assert/strict';

import { createGeminiHandler } from './api/gemini.js';
import { askBreatheSafeCoach, buildVerifiedContext, clearSessionApiKey, generateLiveAdvisory, hasSessionApiKey, setSessionApiKey } from './src/ai.js';
import { createCitySearchManager } from './src/app-state.js';
import { API_CONFIG, SMOG_THRESHOLDS } from './src/config.js';
import { GEMINI_MODEL_PRIORITY, PRESET_CITIES } from './src/constants.js';
import { calculateChoiceImpact, clearImpactCache, filterHacksByBudget } from './src/impact-engine.js';
import { createSafeElement, escapeHTML, isSafeUrl, safeJSONParse, sanitizeInput, sanitizeUrl, validateApiKey } from './src/security.js';
import { analyzeAtmosphericState, calculateIndiaNaqiFromPm25, calculateUsAqiFromPm25, computeVentilationCoefficient, findBestVentilationWindow, getAqiCategory, isInversionLocked } from './src/smog-engine.js';
import { clearSessionSnapshot, exportSessionJson, getSessionSnapshot, saveSessionSnapshot } from './src/storage.js';
import { getNextOptionIndex, getNextTabIndex } from './src/ui-accessibility.js';
import { clearWeatherCache, estimateFallbackPbl, fetchCityAirSnapshot, searchCities, validateCoordinates, validateOpenMeteoUrl } from './src/weather-api.js';
import { createAbortError, createDeferredSearch, createFallbackWeatherFetch, mockRes, SAMPLE_ANALYSIS, SAMPLE_PROFILE, VALID_TEST_KEY, withMockDom } from './tests/helpers.js';

let passed = 0;

/** Runs an async unit test and increments pass count. */
async function test(name, fn) { await fn(); passed += 1; }

// Security tests (1-8)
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
await test('7. constants and config tables are deeply frozen', () => {
  assert.equal(Object.isFrozen(GEMINI_MODEL_PRIORITY), true);
  assert.equal(Object.isFrozen(PRESET_CITIES[0]), true);
  assert.equal(Object.isFrozen(API_CONFIG.allowedOpenMeteoHosts), true);
  assert.equal(Object.isFrozen(SMOG_THRESHOLDS), true);
  assert.deepEqual(GEMINI_MODEL_PRIORITY, ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-3.6-flash']);
  assert.throws(() => { PRESET_CITIES[0].name = 'X'; }, TypeError);
});
await test('8. createSafeElement rejects unsafe tags, handlers, and srcdoc/javascript attrs', () => {
  withMockDom(() => {
    const el = createSafeElement('script', {
      attrs: { onclick: 'evil()', srcdoc: '<b>x</b>', formaction: 'https://evil', href: 'javascript:x()' },
    }, ['hello']);
    assert.equal(el.tagName, 'div');
    assert.equal(el.attributes.onclick, undefined);
    assert.equal(el.attributes.srcdoc, undefined);
    assert.equal(el.attributes.href, undefined);
  });
});

// Smog, PBL & Weather API tests (9-17)
await test('9. calculateUsAqiFromPm25 maps EPA breakpoints accurately', () => {
  assert.equal(calculateUsAqiFromPm25(0), 0);
  assert.equal(calculateUsAqiFromPm25(9.0), 50);
  assert.equal(calculateUsAqiFromPm25(35.4), 100);
});
await test('10. calculateIndiaNaqiFromPm25 maps CPCB breakpoints accurately', () => {
  assert.equal(calculateIndiaNaqiFromPm25(60), 100);
  assert.equal(calculateIndiaNaqiFromPm25(250), 400);
});
await test('11. getAqiCategory resolves category severity bands', () => {
  assert.equal(getAqiCategory(40).key, 'good');
  assert.equal(getAqiCategory(240).key, 'very-unhealthy');
});
await test('12. Ventilation Coefficient and Inversion Lock detection', () => {
  assert.equal(computeVentilationCoefficient(300, 2.0), 600);
  assert.equal(isInversionLocked(350, 7000), true);
  assert.equal(isInversionLocked(500, 5800), true);
  assert.equal(isInversionLocked(700, 6400), false);
});
await test('13. findBestVentilationWindow identifies safe vs clean ambient windows', () => {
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
await test('14. estimateFallbackPbl models nocturnal inversion below daytime mixing', () => {
  assert.ok(estimateFallbackPbl('2026-12-10T04:00:00', 1.2, 85) < 400);
  assert.ok(estimateFallbackPbl('2026-12-10T13:00:00', 4.0, 45) > 800);
});
await test('15. fetchCityAirSnapshot handles BLH fallback and caches response', async () => {
  clearWeatherCache();
  let calls = 0;
  const mockFetch = createFallbackWeatherFetch(() => { calls += 1; });
  const snap = await fetchCityAirSnapshot(PRESET_CITIES[0], mockFetch);
  assert.equal(snap.pblSource, 'diurnal-fallback');
  assert.equal(analyzeAtmosphericState(snap).current.inversionLocked, true);
  const firstCalls = calls;
  await fetchCityAirSnapshot(PRESET_CITIES[0], mockFetch);
  assert.equal(calls, firstCalls);
});
await test('16. searchCities handles short/empty/control inputs and missing results array', async () => {
  clearWeatherCache();
  assert.deepEqual(await searchCities(''), []);
  assert.deepEqual(await searchCities('\u0000\u0007a'), []);
  const res = await searchCities('InvalidCity', async () => ({ ok: true, status: 200, async text() { return '{}'; } }));
  assert.deepEqual(res, []);
});
await test('17. Extreme and negative PM2.5 inputs clamp safely between 0 and 500 AQI', () => {
  assert.equal(calculateUsAqiFromPm25(-25), 0);
  assert.equal(calculateUsAqiFromPm25(Number.NaN), 0);
  assert.equal(calculateUsAqiFromPm25(9999), 500);
  assert.equal(calculateIndiaNaqiFromPm25(9999), 500);
  const clamped = analyzeAtmosphericState({ city: { name: 'Clamp' }, current: { pm25: 9999, usAqi: 999 }, hourly: [] });
  assert.equal(clamped.current.usAqi, 500);
  assert.equal(clamped.current.categoryKey, 'hazardous');
});

// Household Impact Simulator tests (18-21)
await test('18. calculateChoiceImpact quantifies infiltration, >400 ug dose, and 22 ug/m3 = 1 cig/day', () => {
  clearImpactCache();
  const res = calculateChoiceImpact(SAMPLE_ANALYSIS, SAMPLE_PROFILE, ['safe_window_ventilation', 'corsi_hepa_filtration']);
  assert.ok(res.indoorPm25After < res.indoorPm25Before && res.dailyLungExposureSavedUg > 400);
  const cig = calculateChoiceImpact(SAMPLE_ANALYSIS, SAMPLE_PROFILE, ['wet_mop_no_incense', 'kitchen_exhaust_induction']);
  assert.equal(cig.cigaretteEquivalentsAvoided, Math.round(((cig.dailyLungExposureSavedUg / 14) / 22) * 100) / 100);
});
await test('19. green-buffered route and metro swap reduce CO2/PM2.5 & include vulnerability notes', () => {
  clearImpactCache();
  const transit = calculateChoiceImpact(SAMPLE_ANALYSIS, SAMPLE_PROFILE, ['metro_carpool_commute', 'green_buffered_route']);
  assert.ok(transit.weeklyCo2SavedKg > 9 && transit.weeklyPm25SavedMg > 1400);
  assert.equal(transit.directHealthExplanation.some((n) => n.includes('Children (<12)')), true);
  assert.equal(transit.directHealthExplanation.some((n) => n.includes('Asthma')), true);
});
await test('20. filterHacksByBudget respects free, diy, and all tiers', () => {
  assert.equal(filterHacksByBudget('free').every((h) => h.tier === 'free'), true);
  assert.equal(filterHacksByBudget('diy').every((h) => h.tier !== 'upgrade'), true);
  assert.ok(filterHacksByBudget('all').length > filterHacksByBudget('diy').length);
});
await test('21. impact engine handles zero pollution gracefully', () => {
  clearImpactCache();
  const zero = calculateChoiceImpact({ current: { pm25: 0, inversionLocked: false } }, SAMPLE_PROFILE, []);
  assert.equal(Number.isFinite(zero.indoorPm25Before), true);
  assert.equal(zero.weeklyCo2SavedKg, 0);
});

// Gemini Proxy, Timeout, BYOK, Storage & A11y tests (22-32)
await test('22. api/gemini.js rejects GET with 405 and sets security headers', async () => {
  const res = mockRes();
  await createGeminiHandler({ getApiKey: () => '' })({ method: 'GET', headers: {} }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.headers['X-Frame-Options'], 'DENY');
  assert.equal(res.headers['Cache-Control'], 'no-store');
});
await test('23. api/gemini.js returns 415 on invalid Content-Type', async () => {
  const res = mockRes();
  await createGeminiHandler({ getApiKey: () => VALID_TEST_KEY })({ method: 'POST', headers: { 'content-type': 'text/plain' } }, res);
  assert.equal(res.statusCode, 415);
});
await test('24. api/gemini.js returns 413 when payload >= 20 KB and 503 when key missing', async () => {
  const noKey = mockRes();
  await createGeminiHandler({ getApiKey: () => '' })({ method: 'POST', headers: { 'content-type': 'application/json' }, body: {} }, noKey);
  assert.equal(noKey.statusCode, 503);
  const big = mockRes();
  await createGeminiHandler({ getApiKey: () => VALID_TEST_KEY })({
    method: 'POST', headers: { 'content-type': 'application/json' }, body: { contents: [{ parts: [{ text: 'x'.repeat(21000) }] }] },
  }, big);
  assert.equal(big.statusCode, 413);
});
await test('25. api/gemini.js cascades models & enforces 280 token cap for coach mode', async () => {
  const seen = [];
  let sentBody = null;
  const res = mockRes();
  await createGeminiHandler({
    getApiKey: () => VALID_TEST_KEY,
    fetchImpl: async (url, opts) => {
      sentBody = JSON.parse(opts.body);
      const m = url.match(/models\/([^:]+):generateContent/)[1];
      seen.push(m);
      if (m === 'gemini-3.5-flash-lite') { return { ok: false, status: 429, async text() { return '{}'; } }; }
      return { ok: true, status: 200, async text() { return JSON.stringify({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] }); } };
    },
  })({ method: 'POST', headers: { 'content-type': 'application/json' }, body: { mode: 'coach', contents: [{ parts: [{ text: 'Explain' }] }] } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(sentBody.generationConfig.maxOutputTokens, 280);
  assert.deepEqual(seen, ['gemini-3.5-flash-lite', 'gemini-3.8-flash']);
});
await test('26. api/gemini.js returns 504 on AbortError timeout without leaking secrets', async () => {
  const res = mockRes();
  await createGeminiHandler({ getApiKey: () => `  ${VALID_TEST_KEY}  `, fetchImpl: async () => { throw createAbortError(); } })({
    method: 'POST', headers: { 'content-type': 'application/json' }, body: { contents: [{ parts: [{ text: 'Ping' }] }] },
  }, res);
  assert.equal(res.statusCode, 504);
  assert.equal(res.body.error.includes('25s'), true);
});
await test('27. ai.js BYOK closure stores key in memory only & grounds synthesis', async () => {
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
await test('28. askBreatheSafeCoach enforces 280 maxTokens & falls back deterministically on timeout', async () => {
  setSessionApiKey(VALID_TEST_KEY);
  const impact = calculateChoiceImpact(SAMPLE_ANALYSIS, SAMPLE_PROFILE, []);
  const live = await askBreatheSafeCoach('Play cricket at 4 PM?', SAMPLE_ANALYSIS, impact, SAMPLE_PROFILE, async (_u, opts) => {
    const sent = JSON.parse(opts.body);
    assert.equal(sent.generationConfig.maxOutputTokens, 280);
    assert.equal(sent.generationConfig.temperature, 0.3);
    assert.equal(sent.mode, undefined);
    return { ok: true, status: 200, async text() { return JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Keep play indoors.' }] } }] }); } };
  });
  assert.equal(live.isLiveAi, true);
  assert.equal(live.answer, 'Keep play indoors.');
  clearSessionApiKey();
  const fallback = await askBreatheSafeCoach('Play outdoors?', SAMPLE_ANALYSIS, impact, SAMPLE_PROFILE, async () => { throw createAbortError(); });
  assert.equal(fallback.isLiveAi, false);
  assert.equal(fallback.modelUsed, 'deterministic-baseline');
  assert.ok(fallback.answer.includes('timed out'));
});
await test('29. storage.js strips sensitive keys on save and JSON export', () => {
  clearSessionSnapshot();
  saveSessionSnapshot({ city: 'Bhopal', apiKey: 'SecretValue', nested: { token: 't', pm25: 90 } });
  assert.equal(getSessionSnapshot().apiKey, undefined);
  assert.equal(getSessionSnapshot().nested.token, undefined);
  assert.equal(exportSessionJson().includes('SecretValue'), false);
});
await test('30. getNextTabIndex and getNextOptionIndex handle ARIA keyboard navigation cleanly', () => {
  assert.equal(getNextTabIndex(0, 4, 'ArrowLeft'), 3);
  assert.equal(getNextTabIndex(3, 4, 'ArrowRight'), 0);
  assert.equal(getNextTabIndex(2, 4, 'Home'), 0);
  assert.equal(getNextTabIndex(1, 4, 'End'), 3);
  assert.equal(getNextOptionIndex(-1, 3, 'ArrowDown'), 0);
  assert.equal(getNextOptionIndex(2, 3, 'ArrowDown'), 0);
  assert.equal(getNextOptionIndex(0, 3, 'ArrowUp'), 2);
});
await test('31. SSRF protection blocks unapproved weather hosts and out-of-range lat/lon', async () => {
  assert.throws(() => validateOpenMeteoUrl('https://169.254.169.254/latest'), /unapproved/);
  assert.throws(() => validateOpenMeteoUrl('http://api.open-meteo.com/v1/forecast'), /unapproved/);
  assert.throws(() => validateCoordinates(95, 77), /Coordinates/);
  assert.throws(() => validateCoordinates(28, -190), /Coordinates/);
  assert.deepEqual(validateCoordinates(28.61391, 77.20901), { lat: 28.6139, lon: 77.209 });
});
await test('32. Extreme AQI 500+, Indic strings, and missing hourly arrays work safely', () => {
  const indic = 'दिल्ली में गंभीर सर्दी का स्मॉग · मराठी · বাংলা · தமிழ்';
  assert.equal(sanitizeInput(indic, 120), indic);
  const extreme = analyzeAtmosphericState({ city: { name: 'SmogTest' }, current: { us_aqi: 620, usAqi: 620, pm2_5: 540, pm25: 540 }, hourly: [] });
  assert.equal(extreme.current.categoryKey, 'hazardous');
  assert.equal(extreme.current.usAqi, 500);
  assert.equal(extreme.hourly.length, 0);
  assert.equal(extreme.bestWindow.isWindowSafe, false);
  const impact = calculateChoiceImpact(extreme, SAMPLE_PROFILE, ['corsi_hepa_filtration']);
  assert.ok(impact.indoorPm25After < impact.indoorPm25Before);
});
await test('33. stale late city search responses do not reopen suggestions after invalidate', async () => {
  let rendered = 0;
  let cancelled = 0;
  const deferred = createDeferredSearch();
  const mgr = createCitySearchManager({ searchFn: deferred.searchFn, onSuggestions: () => { rendered += 1; }, onPickFirst: () => {}, onCancel: () => { cancelled += 1; } });
  const pending = mgr.search('Lahore', false); mgr.invalidate(); deferred.resolveWith([{ name: 'Lahore', latitude: 31.5, longitude: 74.3 }]); await pending;
  assert.equal(cancelled, 1); assert.equal(rendered, 0);
});

console.log(`All ${passed} automated tests passed!`);
