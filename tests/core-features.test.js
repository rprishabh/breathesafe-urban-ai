import assert from 'node:assert/strict';

import {
  askBreatheSafeCoach,
  buildVerifiedContext,
  clearSessionApiKey,
  generateLiveAdvisory,
  hasSessionApiKey,
  setSessionApiKey,
} from '../src/ai.js';
import { createCitySearchManager } from '../src/app-state.js';
import {
  calculateChoiceImpact,
  clearImpactCache,
  filterHacksByBudget,
} from '../src/impact-engine.js';
import { sanitizeInput } from '../src/security.js';
import { analyzeAtmosphericState } from '../src/smog-engine.js';
import {
  clearSessionSnapshot,
  exportSessionJson,
  getSessionSnapshot,
  saveSessionSnapshot,
} from '../src/storage.js';
import { getNextOptionIndex, getNextTabIndex } from '../src/ui-accessibility.js';
import { validateCoordinates, validateOpenMeteoUrl } from '../src/weather-api.js';
import {
  createAbortError,
  createDeferredSearch,
  mockGeminiJsonReply,
  SAMPLE_ANALYSIS,
  SAMPLE_PROFILE,
  VALID_TEST_KEY,
} from './helpers.js';
import { registerProxyTests } from './api-security.test.js';

/** Runs Household Impact Simulator tests (18-21). */
async function registerImpactTests(test) {
  await test('18. calculateChoiceImpact quantifies infiltration, >400 ug dose, and 22 ug/m3 = 1 cig/day', () => {
    clearImpactCache();
    const res = calculateChoiceImpact(SAMPLE_ANALYSIS, SAMPLE_PROFILE, [
      'safe_window_ventilation',
      'corsi_hepa_filtration',
    ]);
    assert.ok(res.indoorPm25After < res.indoorPm25Before && res.dailyLungExposureSavedUg > 400);
    const cig = calculateChoiceImpact(SAMPLE_ANALYSIS, SAMPLE_PROFILE, [
      'wet_mop_no_incense',
      'kitchen_exhaust_induction',
    ]);
    assert.equal(
      cig.cigaretteEquivalentsAvoided,
      Math.round((cig.dailyLungExposureSavedUg / 14 / 22) * 100) / 100,
    );
  });
  await test('19. green-buffered route and metro swap reduce CO2/PM2.5 & include vulnerability notes', () => {
    clearImpactCache();
    const transit = calculateChoiceImpact(SAMPLE_ANALYSIS, SAMPLE_PROFILE, [
      'metro_carpool_commute',
      'green_buffered_route',
    ]);
    assert.ok(transit.weeklyCo2SavedKg > 9 && transit.weeklyPm25SavedMg > 1400);
    assert.equal(
      transit.directHealthExplanation.some((n) => n.includes('Children (<12)')),
      true,
    );
    assert.equal(
      transit.directHealthExplanation.some((n) => n.includes('Asthma')),
      true,
    );
  });
  await test('20. filterHacksByBudget respects free, diy, and all tiers', () => {
    assert.equal(
      filterHacksByBudget('free').every((h) => h.tier === 'free'),
      true,
    );
    assert.equal(
      filterHacksByBudget('diy').every((h) => h.tier !== 'upgrade'),
      true,
    );
    assert.ok(filterHacksByBudget('all').length > filterHacksByBudget('diy').length);
  });
  await test('21. impact engine handles zero pollution gracefully', () => {
    clearImpactCache();
    const zero = calculateChoiceImpact(
      /** @type {*} */ ({ current: { pm25: 0, inversionLocked: false } }),
      SAMPLE_PROFILE,
      [],
    );
    assert.equal(Number.isFinite(zero.indoorPm25Before), true);
    assert.equal(zero.weeklyCo2SavedKg, 0);
  });
}

/** Runs BYOK, Storage, ARIA, SSRF, Extreme & Race tests (27-33). */
async function registerByokStorageAndSafetyTests(test) {
  await test('27. ai.js BYOK closure stores key in memory only & grounds synthesis', async () => {
    clearSessionApiKey();
    assert.equal(setSessionApiKey('bad').ok, false);
    assert.equal(setSessionApiKey(VALID_TEST_KEY).active, true);
    assert.equal(hasSessionApiKey(), true);
    const impact = calculateChoiceImpact(SAMPLE_ANALYSIS, SAMPLE_PROFILE, [
      'safe_window_ventilation',
    ]);
    assert.equal(
      buildVerifiedContext(SAMPLE_ANALYSIS, impact, SAMPLE_PROFILE).atmosphere.pm25UgM3,
      185,
    );
    const adv = await generateLiveAdvisory(
      SAMPLE_ANALYSIS,
      impact,
      SAMPLE_PROFILE,
      async (_u, opts) => {
        assert.equal(opts.headers['x-goog-api-key'], VALID_TEST_KEY);
        return mockGeminiJsonReply({
          headline: 'Delhi Plan',
          routineTimeline: [{ phase: 'AM', window: '06-10', action: 'Seal', why: 'Low PBL' }],
          indoorHacks: [],
          sustainableImpactBreakdown: [],
          whatsappSummary: 'AQI 240',
        });
      },
    );
    assert.equal(adv.isLiveAi, true);
    assert.equal(adv.modelUsed, 'gemini-3.5-flash-lite');
    clearSessionApiKey();
  });
  await test('28. askBreatheSafeCoach enforces 280 maxTokens & falls back deterministically on timeout', async () => {
    setSessionApiKey(VALID_TEST_KEY);
    const impact = calculateChoiceImpact(SAMPLE_ANALYSIS, SAMPLE_PROFILE, []);
    const live = await askBreatheSafeCoach(
      'Play cricket at 4 PM?',
      SAMPLE_ANALYSIS,
      impact,
      SAMPLE_PROFILE,
      async (_u, opts) => {
        const sent = JSON.parse(opts.body);
        assert.equal(sent.generationConfig.maxOutputTokens, 280);
        assert.equal(sent.generationConfig.temperature, 0.3);
        assert.equal(sent.mode, undefined);
        return mockGeminiJsonReply('Keep play indoors.');
      },
    );
    assert.equal(live.isLiveAi, true);
    clearSessionApiKey();
    const fallback = await askBreatheSafeCoach(
      'Play outdoors?',
      SAMPLE_ANALYSIS,
      impact,
      SAMPLE_PROFILE,
      async () => {
        throw createAbortError();
      },
    );
    assert.equal(fallback.isLiveAi, false);
    assert.ok(fallback.answer.includes('timed out'));
  });
  await test('29. storage.js strips sensitive keys on save and JSON export', () => {
    clearSessionSnapshot();
    saveSessionSnapshot({
      city: 'Bhopal',
      apiKey: 'SecretValue',
      nested: { token: 't', pm25: 90 },
    });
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
    assert.throws(
      () => validateOpenMeteoUrl('http://api.open-meteo.com/v1/forecast'),
      /unapproved/,
    );
    assert.throws(() => validateCoordinates(95, 77), /Coordinates/);
    assert.deepEqual(validateCoordinates(28.61391, 77.20901), { lat: 28.6139, lon: 77.209 });
  });
  await test('32. Extreme AQI 500+, Indic strings, and missing hourly arrays work safely', () => {
    const indic = 'दिल्ली में गंभीर सर्दी का स्मॉग · मराठी · বাংলা · தமிழ்';
    assert.equal(sanitizeInput(indic, 120), indic);
    const extreme = analyzeAtmosphericState({
      city: { name: 'SmogTest' },
      current: { us_aqi: 620, usAqi: 620, pm2_5: 540, pm25: 540 },
      hourly: [],
    });
    assert.equal(extreme.current.usAqi, 500);
    assert.equal(
      calculateChoiceImpact(extreme, SAMPLE_PROFILE, ['corsi_hepa_filtration']).indoorPm25After <
        500,
      true,
    );
  });
  await test('33. stale late city search responses do not reopen suggestions after invalidate', async () => {
    let rendered = 0;
    const deferred = createDeferredSearch();
    const mgr = createCitySearchManager({
      searchFn: deferred.searchFn,
      onSuggestions: () => {
        rendered += 1;
      },
      onPickFirst: () => {},
      onCancel: () => {},
    });
    const pending = mgr.search('Lahore', false);
    mgr.invalidate();
    deferred.resolveWith([{ name: 'Lahore', latitude: 31.5, longitude: 74.3 }]);
    await pending;
    assert.equal(rendered, 0);
  });
}

/**
 * Registers core impact, proxy, BYOK, storage, ARIA, SSRF, and search race tests (18-33).
 * @param {Function} test Async test registration function.
 * @returns {Promise<void>} Resolves once all tests complete.
 */
export async function registerCoreFeatureTests(test) {
  await registerImpactTests(test);
  await registerProxyTests(test);
  await registerByokStorageAndSafetyTests(test);
}
