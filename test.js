import assert from 'node:assert/strict';

import {
  addDaoDiscussionNote,
  calculateRoomCadrMetrics,
  computeDaoSummary,
  createInitialDaoState,
  submitDaoProposal,
  toggleDaoParticipation,
  toggleDaoVote,
} from './src/community-dao.js';
import { API_CONFIG, SMOG_THRESHOLDS } from './src/config.js';
import { GEMINI_MODEL_PRIORITY, PRESET_CITIES } from './src/constants.js';
import {
  createSafeElement,
  escapeHTML,
  isSafeUrl,
  safeJSONParse,
  sanitizeInput,
  sanitizeUrl,
  validateApiKey,
} from './src/security.js';
import {
  analyzeAtmosphericState,
  calculateIndiaNaqiFromPm25,
  calculateUsAqiFromPm25,
  computeVentilationCoefficient,
  findBestVentilationWindow,
  getAqiCategory,
  isInversionLocked,
} from './src/smog-engine.js';
import { renderCivicDaoHub, renderRoomCadrPanel } from './src/ui-community-renderer.js';
import { bindCommunityInteractions } from './src/ui-events.js';
import { buildPrimaryAqiCard } from './src/ui-studio-renderer.js';
import {
  clearWeatherCache,
  estimateFallbackPbl,
  fetchCityAirSnapshot,
  searchCities,
} from './src/weather-api.js';
import { registerApiSecurityTests } from './tests/api-security.test.js';
import { registerCoreFeatureTests } from './tests/core-features.test.js';
import { createFallbackWeatherFetch, withRichBrowserEnv } from './tests/dom-mock.js';
import { registerEngineTests } from './tests/engines.test.js';
import { VALID_TEST_KEY, withMockDom } from './tests/helpers.js';
import { registerUiDomTests } from './tests/ui-dom.test.js';

let index = 0;
let passed = 0;
const failures = [];

/** Runs an async unit test without aborting early, recording TAP pass/fail output. */
async function test(name, fn) {
  index += 1;
  const id = index;
  try {
    await fn();
    passed += 1;
    console.log(`ok ${id} - ${name}`);
  } catch (err) {
    failures.push({ id, name, err });
    console.error(`not ok ${id} - ${name}: ${err?.message || err}`);
  }
}

// Security tests (1-8)
await test('1. escapeHTML neutralizes XSS markup', () => {
  assert.equal(
    escapeHTML('<script>"&\'/</script>'),
    '&lt;script&gt;&quot;&amp;&#39;&#x2F;&lt;&#x2F;script&gt;',
  );
});
await test('2. sanitizeInput strips C0/C1 control chars and truncates', () => {
  assert.equal(sanitizeInput('Delhi\u0000\u001F\u007F\u0085 Air', 20), 'Delhi Air');
  assert.equal(sanitizeInput('abcdefghij', 4), 'abcd');
});
await test('3. safeJSONParse blocks __proto__, constructor, prototype pollution', () => {
  const parsed = safeJSONParse(
    '{"ok":1,"__proto__":{"polluted":true},"a":{"constructor":{"x":1},"prototype":{"y":2}}}',
    null,
  );
  assert.equal({}.polluted, undefined);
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
  assert.deepEqual(GEMINI_MODEL_PRIORITY, [
    'gemini-3.5-flash-lite',
    'gemini-3.8-flash',
    'gemini-3.6-flash',
  ]);
  assert.throws(() => {
    PRESET_CITIES[0].name = 'X';
  }, TypeError);
});
await test('8. createSafeElement rejects unsafe tags, handlers, and srcdoc/javascript attrs', () => {
  withMockDom(() => {
    const el = createSafeElement(
      'script',
      {
        attrs: {
          onclick: 'evil()',
          srcdoc: '<b>x</b>',
          formaction: 'https://evil',
          href: 'javascript:x()',
        },
      },
      ['hello'],
    );
    assert.equal(el.tagName, 'div');
    assert.equal(el.getAttribute('onclick'), null);
    assert.equal(el.getAttribute('srcdoc'), null);
    assert.equal(el.getAttribute('href'), null);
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
  assert.ok(
    cleanWin.reason.includes('clean ambient air — safe for full natural cross-ventilation.'),
  );
});
await test('14. estimateFallbackPbl models nocturnal inversion below daytime mixing', () => {
  assert.ok(estimateFallbackPbl('2026-12-10T04:00:00', 1.2, 85) < 400);
  assert.ok(estimateFallbackPbl('2026-12-10T13:00:00', 4.0, 45) > 800);
});
await test('15. fetchCityAirSnapshot handles BLH fallback and caches response', async () => {
  clearWeatherCache();
  let calls = 0;
  const mockFetch = createFallbackWeatherFetch(() => {
    calls += 1;
  });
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
  const res = await searchCities('InvalidCity', async () => ({
    ok: true,
    status: 200,
    async text() {
      return '{}';
    },
  }));
  assert.deepEqual(res, []);
});
await test('17. Extreme and negative PM2.5 inputs clamp safely between 0 and 500 AQI', () => {
  assert.equal(calculateUsAqiFromPm25(-25), 0);
  assert.equal(calculateUsAqiFromPm25(Number.NaN), 0);
  assert.equal(calculateUsAqiFromPm25(9999), 500);
  assert.equal(calculateIndiaNaqiFromPm25(9999), 500);
  const clamped = analyzeAtmosphericState({
    city: { name: 'Clamp' },
    current: { pm25: 9999, usAqi: 999 },
    hourly: [],
  });
  assert.equal(clamped.current.usAqi, 500);
  assert.equal(clamped.current.categoryKey, 'hazardous');
});

await registerCoreFeatureTests(test);
await registerApiSecurityTests(test);
await registerEngineTests(test);
await registerUiDomTests(test);

await test('42. calculateRoomCadrMetrics computes volume, ACH, zero-CADR & deficit cleanly', () => {
  const zero = calculateRoomCadrMetrics({ areaSqm: 14, ceilingM: 2.8, purifierCadr: 0 });
  assert.equal(zero.volumeM3, 39.2);
  assert.equal(zero.targetCadrM3h, 196);
  assert.equal(zero.effectiveAch, 0);
  assert.equal(zero.cadrDeficitM3h, 196);
  assert.equal(zero.cleanTime90Min, null);
  assert.equal(zero.needsCorsiBox, true);
  const sized = calculateRoomCadrMetrics({ areaSqm: 14, ceilingM: 2.8, purifierCadr: 200 });
  assert.equal(sized.cadrDeficitM3h, 0);
  assert.equal(sized.effectiveAch, 5.1);
  assert.equal(sized.cleanTime90Min, 27);
  assert.equal(sized.needsCorsiBox, false);
});

await test('43. Civic DAO prevents duplicate votes, flips quorum & aggregates pledge CO2/PM2.5', () => {
  let dao = createInitialDaoState();
  const baseSummary = computeDaoSummary(dao);
  assert.equal(baseSummary.quorumCount, 1);
  dao = toggleDaoVote(dao, 'dao-neighbor-checkin', 'for');
  assert.equal(
    dao.proposals.find((p) => p.id === 'dao-neighbor-checkin')?.status,
    'Quorum Reached',
  );
  assert.equal(computeDaoSummary(dao).quorumCount, 2);
  dao = toggleDaoVote(dao, 'dao-neighbor-checkin', 'for');
  assert.equal(dao.proposals.find((p) => p.id === 'dao-neighbor-checkin')?.status, 'Active');
  dao = toggleDaoParticipation(dao, 'dao-burning-pact');
  const joinedSummary = computeDaoSummary(dao);
  assert.equal(joinedSummary.totalParticipants, baseSummary.totalParticipants + 1);
  assert.ok(joinedSummary.totalCo2Kg > baseSummary.totalCo2Kg);
  assert.ok(joinedSummary.totalPm25Mg > baseSummary.totalPm25Mg);
});

await test('44. DAO proposal & comment validation rejects short inputs and renders XSS inertly', async () => {
  let dao = createInitialDaoState();
  assert.equal(submitDaoProposal(dao, 'short', 'Smoke-Free Air').ok, false);
  assert.equal(addDaoDiscussionNote(dao, 'dao-burning-pact', 'no').ok, false);
  const xssTitle = '<script>alert(1)</script> Idle-Free Gate';
  const propRes = submitDaoProposal(dao, xssTitle, 'Safe Commutes');
  assert.equal(propRes.ok, true);
  const noteRes = addDaoDiscussionNote(
    propRes.state,
    propRes.proposalId,
    '<script>alert(1)</script> Watch',
  );
  assert.equal(noteRes.ok, true);
  await withRichBrowserEnv(async ({ getEl }) => {
    const refs = {
      daoSummaryStrip: getEl('dao-summary-strip'),
      daoProposals: getEl('dao-proposals'),
    };
    renderCivicDaoHub(refs, noteRes.state);
    const serial = JSON.stringify(getEl('dao-proposals').children);
    assert.equal(serial.includes('"tagName":"script"'), false);
    assert.equal(serial.includes('<script>alert(1)</script>'), true);
  });
});

await test('45. Room CADR renderer, hero AQI gauge & community event bindings work cleanly', async () => {
  await withRichBrowserEnv(async ({ getEl }) => {
    const aqiCard = buildPrimaryAqiCard(
      /** @type {*} */ ({
        usAqi: 240,
        categoryKey: 'very-unhealthy',
        categoryLabel: 'Very Unhealthy',
      }),
    );
    assert.equal(aqiCard.children[2].getAttribute('role'), 'img');
    assert.equal(/** @type {HTMLElement} */ (aqiCard.children[2].children[1]).style.left, '48%');
    const refs = {
      cadrAreaVal: getEl('cadr-area-val'),
      cadrPurifierVal: getEl('cadr-purifier-val'),
      cadrAreaInput: getEl('cadr-area'),
      cadrPurifierInput: getEl('cadr-purifier'),
      cadrPresets: getEl('cadr-presets'),
      cadrKpis: getEl('cadr-kpis'),
      cadrBanner: getEl('cadr-banner'),
      cadrForm: getEl('cadr-form'),
      daoProposals: getEl('dao-proposals'),
      daoProposalForm: getEl('dao-proposal-form'),
      daoTitleInput: getEl('dao-proposal-title'),
      daoCategorySelect: getEl('dao-proposal-category'),
    };
    renderRoomCadrPanel(
      refs,
      calculateRoomCadrMetrics({ areaSqm: 14, ceilingM: 2.8, purifierCadr: 0 }),
      'child_bedroom',
    );
    assert.equal(getEl('cadr-kpis').children.length, 3);
    let presetCalled = '';
    bindCommunityInteractions(refs, {
      onRoomPreset: (id) => {
        presetCalled = id;
      },
    });
    getEl('cadr-presets').dispatchEvent({
      type: 'click',
      target: { closest: () => ({ dataset: { roomPreset: 'living_room' } }) },
    });
    assert.equal(presetCalled, 'living_room');
  });
});

if (failures.length > 0) {
  console.error(`\n${failures.length} of ${index} tests failed:`);
  for (const f of failures) {
    console.error(`FAIL #${f.id} (${f.name}):\n${f.err?.stack || f.err}`);
  }
  process.exit(1);
}
console.log(`All ${passed} automated tests passed!`);
