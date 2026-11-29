import assert from 'node:assert/strict';

import { initApp } from '../app.js';
import { createTelemetryController } from '../src/app-state.js';
import { createSafeSVG } from '../src/security.js';
import { updateComboboxActiveOption } from '../src/ui-accessibility.js';
import { bindDelegatedEvents, cacheDomRefs } from '../src/ui-events.js';
import {
  renderAtmosphericTelemetry,
  renderCitySuggestions,
  renderHourlyTimeline,
  renderImpactResults,
  renderPresetCities,
  renderSimulatorChoices,
} from '../src/ui-renderers.js';
import {
  buildKpiCard,
  commitFragment,
  ICON_PATHS,
  renderAdvisoryStudio,
} from '../src/ui-studio-renderer.js';
import { clearWeatherCache } from '../src/weather-api.js';
import { calculateChoiceImpact } from '../src/impact-engine.js';
import { withRichBrowserEnv } from './dom-mock.js';
import { SAMPLE_ANALYSIS, SAMPLE_PROFILE } from './helpers.js';

/** Verifies renderers, combobox tabindex=-1, checkbox focus preservation, and studio output. */
async function runRendererAndFocusChecks() {
  await withRichBrowserEnv(async ({ getEl, mock }) => {
    const svg = createSafeSVG('0 0 24 24', ICON_PATHS.wind);
    assert.equal(svg.tagName, 'svg');
    const card = buildKpiCard('AQI', '240', 'High');
    assert.equal(card.children[1].textContent, '240');

    let committed = false;
    commitFragment(getEl('telemetry-kpis'), document.createDocumentFragment(), () => {
      committed = true;
    });
    assert.equal(committed, true);

    renderPresetCities(getEl('preset-cities'), 'Delhi');
    assert.ok(getEl('preset-cities').children.length > 0);

    const inputEl = getEl('city-search-input');
    const listEl = getEl('city-suggestions');
    renderCitySuggestions(
      listEl,
      [
        { name: 'Delhi', country: 'India' },
        { name: 'Mumbai', country: 'India' },
      ],
      false,
      inputEl,
    );
    const optionBtns = listEl.querySelectorAll('[role="option"]');
    assert.equal(optionBtns[0].getAttribute('tabindex'), '-1');
    updateComboboxActiveOption(inputEl, listEl, 1);
    assert.equal(inputEl.getAttribute('aria-activedescendant'), optionBtns[1].id);

    const simsEl = getEl('simulator-choices');
    renderSimulatorChoices(simsEl, new Set(['safe_window_ventilation']));
    const targetBox = document.getElementById('choice-safe_window_ventilation');
    mock.setActiveElement(targetBox);
    renderSimulatorChoices(simsEl, new Set(['safe_window_ventilation']));
    assert.equal(document.activeElement.id, 'choice-safe_window_ventilation');

    const impact = calculateChoiceImpact(SAMPLE_ANALYSIS, SAMPLE_PROFILE, [
      'safe_window_ventilation',
    ]);
    renderAtmosphericTelemetry(cacheDomRefs(), SAMPLE_ANALYSIS);
    renderHourlyTimeline(getEl('hourly-timeline'), getEl('timeline-summary'), SAMPLE_ANALYSIS);
    renderImpactResults(getEl('impact-metrics-banner'), getEl('impact-health-notes'), impact);
    renderAdvisoryStudio(
      {
        statusBadge: getEl('ai-status-badge'),
        statusNote: getEl('ai-status-note'),
        routinePanel: getEl('panel-routine'),
        hacksPanel: getEl('panel-hacks'),
        impactPanel: getEl('panel-impact'),
        whatsappPanel: getEl('panel-whatsapp'),
      },
      {
        isLiveAi: false,
        modelUsed: 'deterministic-baseline',
        headline: 'H',
        whatsappSummary: 'A\nB',
      },
    );
    assert.ok(getEl('panel-whatsapp').children.length > 0);
  });
}

/** Verifies delegated DOM events (`#daily-km` aria-valuetext), telemetry controller, and `initApp`. */
async function runEventsAndInitChecks() {
  const ctrl = createTelemetryController();
  const s1 = ctrl.begin();
  const s2 = ctrl.begin();
  assert.equal(s1.signal.aborted, true);
  assert.equal(ctrl.isLatest(s1.seq), false);
  assert.equal(ctrl.isLatest(s2.seq), true);

  await withRichBrowserEnv(async ({ getEl }) => {
    const refs = cacheDomRefs();
    bindDelegatedEvents(refs, {
      onSaveByok: () => {},
      onSearchCity: () => {},
      onCancelSearch: () => {},
      onProfileChange: () => {},
    });
    getEl('daily-km').value = '18';
    getEl('profile-form').dispatchEvent({ type: 'input', target: getEl('daily-km') });
    assert.equal(getEl('daily-km').getAttribute('aria-valuetext'), '18 kilometers');
  });

  await withRichBrowserEnv(async ({ getEl, fetchCalls }) => {
    clearWeatherCache();
    initApp();
    assert.equal(getEl('smog-telemetry').getAttribute('aria-busy'), 'true');
    assert.equal(getEl('refresh-weather-btn').disabled, true);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(getEl('smog-telemetry').hasAttribute('aria-busy'), false);
    assert.equal(getEl('refresh-weather-btn').disabled, false);
    assert.ok(fetchCalls.length >= 2);
    const beforeRefresh = fetchCalls.length;
    getEl('refresh-weather-btn').dispatchEvent({
      type: 'click',
      target: getEl('refresh-weather-btn'),
    });
    await new Promise((r) => setTimeout(r, 20));
    assert.ok(fetchCalls.length > beforeRefresh);
  });
}

/**
 * Registers UI renderer, accessibility, event delegation, and app bootstrap tests.
 * @param {Function} test Async test registration function.
 * @returns {Promise<void>} Resolves once all tests complete.
 */
export async function registerUiDomTests(test) {
  await test(
    '40. UI renderers preserve checkbox focus, combobox tabindex=-1 & studio fragments',
    runRendererAndFocusChecks,
  );
  await test(
    '41. Delegated events update aria-valuetext and initApp manages aria-busy cleanly',
    runEventsAndInitChecks,
  );
}
