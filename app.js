import { askBreatheSafeCoach, buildDeterministicFallbackAdvisory, generateLiveAdvisory, hasSessionApiKey, setSessionApiKey } from './src/ai.js';
import { createCitySearchManager, createInitialAppState, getStudioRefs, persistMemorySnapshot, readProfileFromDom, stripQueryString } from './src/app-state.js';
import { UI_LABELS } from './src/config.js';
import { PRESET_CITIES } from './src/constants.js';
import { calculateChoiceImpact } from './src/impact-engine.js';
import { createSafeElement, sanitizeInput } from './src/security.js';
import { analyzeAtmosphericState } from './src/smog-engine.js';
import { exportSessionJson, triggerJsonDownload } from './src/storage.js';
import { announcePolite, closeCitySuggestions, stopSpeechReadout, toggleAdvisorySpeech } from './src/ui-accessibility.js';
import { bindDelegatedEvents, cacheDomRefs } from './src/ui-events.js';
import { renderAdvisoryStudio, renderAtmosphericTelemetry, renderCitySuggestions, renderHourlyTimeline, renderImpactResults, renderPresetCities, renderSimulatorChoices } from './src/ui-renderers.js';
import { fetchCityAirSnapshot, searchCities } from './src/weather-api.js';

const state = createInitialAppState();

/**
 * Recomputes deterministic impact metrics and refreshes simulator and baseline views.
 * @param {object} refs Cached DOM elements.
 * @returns {void}
 */
function recomputeImpactAndViews(refs) {
  if (!state.airAnalysis) {
    return;
  }
  state.impact = calculateChoiceImpact(state.airAnalysis, state.profile, state.selectedChoices);
  renderSimulatorChoices(refs.simulatorChoices, state.selectedChoices);
  renderImpactResults(refs.impactBanner, refs.impactNotes, state.impact);
  if (!state.advisory || !state.advisory.isLiveAi) {
    state.advisory = buildDeterministicFallbackAdvisory(state.airAnalysis, state.impact, state.profile);
    renderAdvisoryStudio(getStudioRefs(refs), state.advisory);
  }
  persistMemorySnapshot(state);
}

/**
 * Requests live Gemini synthesis (or deterministic fallback when unavailable).
 * @param {object} refs Cached DOM elements.
 * @returns {Promise<void>} Resolves when studio panels finish updating.
 */
async function runAdvisorySynthesis(refs) {
  if (!state.airAnalysis || !state.impact) {
    return;
  }
  if (refs.generateAiBtn) {
    refs.generateAiBtn.disabled = true;
    refs.generateAiBtn.textContent = UI_LABELS.generatePlanBusy;
  }
  try {
    state.advisory = await generateLiveAdvisory(state.airAnalysis, state.impact, state.profile);
    renderAdvisoryStudio(getStudioRefs(refs), state.advisory);
    persistMemorySnapshot(state);
    announcePolite(refs.announcer, `Updated advisory plan via ${state.advisory.modelUsed}.`);
  } finally {
    if (refs.generateAiBtn) {
      refs.generateAiBtn.disabled = false;
      refs.generateAiBtn.textContent = UI_LABELS.generatePlanDefault;
    }
  }
}

/**
 * Fetches live Open-Meteo data for a city and updates telemetry and advisory views.
 * @param {object} refs Cached DOM elements.
 * @param {import('./src/config.js').CityLocation} city Target city record.
 * @returns {Promise<void>} Resolves after telemetry renders.
 */
async function loadCityTelemetry(refs, city) {
  state.city = city;
  stopSpeechReadout(refs.readAloudBtn);
  renderPresetCities(refs.presetCities, city.name);
  if (refs.updatedBadge) {
    refs.updatedBadge.textContent = 'Syncing Open-Meteo telemetry…';
  }
  try {
    state.airAnalysis = analyzeAtmosphericState(await fetchCityAirSnapshot(city));
    renderAtmosphericTelemetry(refs, state.airAnalysis);
    renderHourlyTimeline(refs.hourlyTimeline, refs.timelineSummary, state.airAnalysis);
    state.advisory = null;
    recomputeImpactAndViews(refs);
    announcePolite(refs.announcer, `Loaded live air quality for ${city.name}: US AQI ${state.airAnalysis.current.usAqi}.`);
    if (hasSessionApiKey()) {
      await runAdvisorySynthesis(refs);
    }
  } catch (err) {
    if (refs.updatedBadge) {
      refs.updatedBadge.textContent = sanitizeInput(err?.message || 'Unable to load Open-Meteo telemetry', 100);
    }
    announcePolite(refs.announcer, 'Failed to fetch live Open-Meteo data.');
  }
}

/**
 * Applies optional in-memory BYOK Gemini API key updates cleanly.
 * @param {object} refs Cached DOM elements.
 * @param {string} rawKey Entered API key string.
 * @returns {void}
 */
function handleByokSave(refs, rawKey) {
  const res = setSessionApiKey(rawKey);
  if (refs.byokStatus) {
    refs.byokStatus.textContent = res.message;
    refs.byokStatus.className = res.active ? 'byok-status is-active' : 'byok-status';
  }
  if (res.ok && res.active) {
    runAdvisorySynthesis(refs);
    return;
  }
  if (!res.active && state.airAnalysis) {
    state.advisory = null;
    recomputeImpactAndViews(refs);
  }
}

/**
 * Handles interactive Ask BreatheSafe Coach form submissions.
 * @param {object} refs Cached DOM elements.
 * @param {string} question Submitted user question.
 * @param {AbortSignal} [signal] Active request cancellation signal.
 * @returns {Promise<void>} Resolves when reply renders.
 */
async function handleAskCoach(refs, question, signal) {
  if (!state.airAnalysis || !state.impact) {
    return;
  }
  const reply = await askBreatheSafeCoach(question, state.airAnalysis, state.impact, state.profile, fetch, signal);
  const metaText = reply.isLiveAi ? `Answered by ${reply.modelUsed}` : 'Deterministic Grounded Reply';
  refs.coachResponse?.replaceChildren(
    createSafeElement('span', { className: 'coach-meta mono', text: metaText }),
    createSafeElement('p', { text: reply.answer }),
  );
}

/**
 * Selects an autocomplete city suggestion and collapses the combobox listbox.
 * @param {object} refs Cached DOM elements.
 * @param {number} index Suggestion array index.
 * @param {{invalidate: Function}} [searchMgr] Optional active search manager to invalidate.
 * @returns {Promise<void>} Resolves after city telemetry loads.
 */
async function handleSuggestionPick(refs, index, searchMgr) {
  const chosen = state.suggestions[index];
  if (!chosen) {
    return;
  }
  searchMgr?.invalidate();
  if (refs.cityInput) {
    refs.cityInput.value = chosen.name;
  }
  closeCitySuggestions(refs.cityInput, refs.citySuggestions);
  await loadCityTelemetry(refs, chosen);
}

/**
 * Copies plain-text WhatsApp family bulletin cleanly to clipboard if available.
 * @param {object} refs Cached DOM elements.
 * @returns {Promise<void>} Resolves after clipboard write attempt.
 */
async function handleCopyWhatsapp(refs) {
  const summary = state.advisory?.whatsappSummary;
  if (!summary || !navigator.clipboard?.writeText) {
    return;
  }
  await navigator.clipboard.writeText(summary).catch(() => {});
  announcePolite(refs.announcer, 'WhatsApp family bulletin copied.');
}

/**
 * Builds the sequence-guarded city search manager and UI handler map.
 * @param {object} refs Cached DOM elements.
 * @returns {object} Event callback map.
 */
function createAppHandlers(refs) {
  const searchMgr = createCitySearchManager({
    searchFn: (q, signal) => searchCities(q, fetch, { signal }),
    onSuggestions: (cities, showEmpty) => {
      state.suggestions = cities;
      renderCitySuggestions(refs.citySuggestions, cities, showEmpty, refs.cityInput);
    },
    onPickFirst: () => handleSuggestionPick(refs, 0, searchMgr),
    onReloadCurrent: () => loadCityTelemetry(refs, state.city),
    onEmpty: () => announcePolite(refs.announcer, UI_LABELS.noCityMatch),
    onCancel: () => closeCitySuggestions(refs.cityInput, refs.citySuggestions),
  });
  return {
    onSaveByok: (rawKey) => handleByokSave(refs, rawKey),
    onSearchCity: (q, isSubmit) => searchMgr.search(q, isSubmit),
    onCancelSearch: () => searchMgr.invalidate(),
    onSelectSuggestion: (idx) => handleSuggestionPick(refs, idx, searchMgr),
    onSelectPreset: (id) => {
      searchMgr.invalidate();
      const found = PRESET_CITIES.find((c) => c.id === id);
      if (found) { loadCityTelemetry(refs, found); }
    },
    onRefreshCity: () => loadCityTelemetry(refs, state.city),
    onExportJson: () => {
      triggerJsonDownload(`breathesafe-${state.city.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`, exportSessionJson());
      announcePolite(refs.announcer, 'Exported verified air-quality session JSON.');
    },
    onProfileChange: () => {
      state.profile = readProfileFromDom(refs);
      recomputeImpactAndViews(refs);
      announcePolite(refs.announcer, `Updated impact: indoor PM2.5 ${state.impact?.indoorPm25After ?? '--'} µg/m³.`);
    },
    onToggleChoice: (id, checked) => {
      state.selectedChoices[checked ? 'add' : 'delete'](id);
      recomputeImpactAndViews(refs);
      announcePolite(refs.announcer, `Lung dose saved: ${state.impact?.dailyLungExposureSavedUg ?? 0} µg/day.`);
    },
    onGenerateAdvisory: () => runAdvisorySynthesis(refs),
    onToggleReadAloud: () => toggleAdvisorySpeech(state.advisory ? `${state.advisory.headline}. ${state.advisory.whatsappSummary}` : '', state.profile.language, refs.readAloudBtn, refs.announcer),
    onCopyWhatsapp: () => handleCopyWhatsapp(refs),
    onAskCoach: (question, signal) => handleAskCoach(refs, question, signal),
  };
}

/**
 * Initializes BreatheSafe Urban AI and loads initial city telemetry.
 * @returns {void}
 */
function initApp() {
  stripQueryString();
  const refs = cacheDomRefs();
  bindDelegatedEvents(refs, createAppHandlers(refs));
  state.profile = readProfileFromDom(refs);
  loadCityTelemetry(refs, PRESET_CITIES[0]);
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initApp, { once: true });
  } else {
    initApp();
  }
}
