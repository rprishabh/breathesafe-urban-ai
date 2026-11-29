import { PRESET_CITIES } from './src/constants.js';
import {
  askBreatheSafeCoach, buildDeterministicFallbackAdvisory,
  generateLiveAdvisory, hasSessionApiKey, setSessionApiKey,
} from './src/ai.js';
import { calculateChoiceImpact } from './src/impact-engine.js';
import { createSafeElement, sanitizeInput } from './src/security.js';
import { analyzeAtmosphericState } from './src/smog-engine.js';
import { exportSessionJson, saveSessionSnapshot, triggerJsonDownload } from './src/storage.js';
import { announcePolite, stopSpeechReadout, toggleAdvisorySpeech } from './src/ui-accessibility.js';
import { bindDelegatedEvents, cacheDomRefs } from './src/ui-events.js';
import {
  renderAdvisoryStudio, renderAtmosphericTelemetry, renderCitySuggestions,
  renderHourlyTimeline, renderImpactResults, renderPresetCities, renderSimulatorChoices,
} from './src/ui-renderers.js';
import { fetchCityAirSnapshot, searchCities } from './src/weather-api.js';

const state = {
  city: PRESET_CITIES[0], suggestions: [], airAnalysis: null, impact: null, advisory: null,
  selectedChoices: new Set(['safe_window_ventilation', 'wet_mop_no_incense', 'metro_carpool_commute']),
  profile: { vulnerabilities: ['children', 'elderly'], commuteMode: 'solo_car', dailyKm: 12, cookingSource: 'lpg_exhaust', homeDefense: 'wet_seal', budgetTier: 'all', language: 'en' },
};

/**
 * Extracts studio panel element bindings from cached DOM refs.
 * @param {object} refs Cached DOM references.
 * @returns {object} Studio panel element bindings.
 */
function getStudioRefs(refs) {
  return { statusBadge: refs.aiStatusBadge, statusNote: refs.aiStatusNote, routinePanel: refs.panelRoutine, hacksPanel: refs.panelHacks, impactPanel: refs.panelImpact, whatsappPanel: refs.panelWhatsapp };
}

/**
 * Saves verified state snapshot in memory without sensitive keys.
 * @returns {void}
 */
function persistMemorySnapshot() {
  if (!state.airAnalysis || !state.impact) { return; }
  saveSessionSnapshot({
    city: state.city, airAnalysis: state.airAnalysis.current, bestWindow: state.airAnalysis.bestWindow,
    profile: state.profile, selectedChoices: [...state.selectedChoices], impact: state.impact, advisory: state.advisory,
  });
}

/**
 * Reads household profile fields from cached form inputs.
 * @param {object} refs Cached DOM elements.
 * @returns {object} Updated household profile.
 */
function readProfileFromDom(refs) {
  const checkedBoxes = refs.profileForm ? refs.profileForm.querySelectorAll('input[name="vulnerability"]:checked') : [];
  const vulnerabilities = [];
  for (const box of checkedBoxes) { vulnerabilities.push(box.value); }
  const val = (el, fallback) => (el ? el.value : fallback);
  return {
    vulnerabilities,
    commuteMode: val(refs.commuteSelect, 'solo_car'),
    dailyKm: Number(val(refs.dailyKmInput, '12')) || 12,
    cookingSource: val(refs.cookingSelect, 'lpg_exhaust'),
    homeDefense: val(refs.defenseSelect, 'wet_seal'),
    budgetTier: val(refs.budgetSelect, 'all'),
    language: val(refs.languageSelect, 'en'),
  };
}

/**
 * Recomputes deterministic impact metrics and updates simulator + baseline advisory views.
 * @param {object} refs Cached DOM elements.
 * @returns {void}
 */
function recomputeImpactAndViews(refs) {
  if (!state.airAnalysis) { return; }
  state.impact = calculateChoiceImpact(state.airAnalysis, state.profile, state.selectedChoices);
  renderSimulatorChoices(refs.simulatorChoices, state.selectedChoices);
  renderImpactResults(refs.impactBanner, refs.impactNotes, state.impact);
  if (!state.advisory || !state.advisory.isLiveAi) {
    state.advisory = buildDeterministicFallbackAdvisory(state.airAnalysis, state.impact, state.profile);
    renderAdvisoryStudio(getStudioRefs(refs), state.advisory);
  }
  persistMemorySnapshot();
}

/**
 * Requests live Gemini synthesis (or honest fallback when unconfigured).
 * @param {object} refs Cached DOM elements.
 * @returns {Promise<void>} Resolves when studio panels update.
 */
async function runAdvisorySynthesis(refs) {
  if (!state.airAnalysis || !state.impact) { return; }
  if (refs.generateAiBtn) { refs.generateAiBtn.disabled = true; refs.generateAiBtn.textContent = 'Synthesizing Plan…'; }
  try {
    state.advisory = await generateLiveAdvisory(state.airAnalysis, state.impact, state.profile);
    renderAdvisoryStudio(getStudioRefs(refs), state.advisory);
    persistMemorySnapshot();
    announcePolite(refs.announcer, `Updated advisory plan via ${state.advisory.modelUsed}.`);
  } finally {
    if (refs.generateAiBtn) { refs.generateAiBtn.disabled = false; refs.generateAiBtn.textContent = 'Generate Personalized Plan'; }
  }
}

/**
 * Loads live Open-Meteo data for a city and triggers UI updates + AI synthesis.
 * @param {object} refs Cached DOM elements.
 * @param {object} city Target city record.
 * @returns {Promise<void>} Resolves after telemetry renders.
 */
async function loadCityTelemetry(refs, city) {
  state.city = city;
  stopSpeechReadout(refs.readAloudBtn);
  renderPresetCities(refs.presetCities, city.name);
  if (refs.updatedBadge) { refs.updatedBadge.textContent = 'Syncing Open-Meteo telemetry…'; }
  try {
    state.airAnalysis = analyzeAtmosphericState(await fetchCityAirSnapshot(city));
    renderAtmosphericTelemetry(refs, state.airAnalysis);
    renderHourlyTimeline(refs.hourlyTimeline, refs.timelineSummary, state.airAnalysis);
    state.advisory = null;
    recomputeImpactAndViews(refs);
    announcePolite(refs.announcer, `Loaded live air quality for ${city.name}: US AQI ${state.airAnalysis.current.usAqi}.`);
    if (hasSessionApiKey()) { await runAdvisorySynthesis(refs); }
  } catch (err) {
    if (refs.updatedBadge) { refs.updatedBadge.textContent = sanitizeInput(err?.message || 'Unable to load Open-Meteo telemetry', 100); }
    announcePolite(refs.announcer, 'Failed to fetch live Open-Meteo data.');
  }
}

/**
 * Handles BYOK session key updates cleanly.
 * @param {object} refs Cached DOM elements.
 * @param {string} rawKey Entered key string.
 * @returns {void}
 */
function handleByokSave(refs, rawKey) {
  const res = setSessionApiKey(rawKey);
  if (refs.byokStatus) { refs.byokStatus.textContent = res.message; refs.byokStatus.className = res.active ? 'byok-status is-active' : 'byok-status'; }
  if (res.ok && res.active) { runAdvisorySynthesis(refs); } else if (!res.active && state.airAnalysis) { state.advisory = null; recomputeImpactAndViews(refs); }
}

/**
 * Handles interactive Ask BreatheSafe Coach form submissions.
 * @param {object} refs Cached DOM elements.
 * @param {string} question User question.
 * @param {AbortSignal} [signal] Active request abort signal.
 * @returns {Promise<void>} Resolves when reply renders.
 */
async function handleAskCoach(refs, question, signal) {
  if (!state.airAnalysis || !state.impact) { return; }
  if (refs.coachSubmitBtn) { refs.coachSubmitBtn.disabled = true; refs.coachSubmitBtn.textContent = 'Thinking…'; }
  try {
    const reply = await askBreatheSafeCoach(question, state.airAnalysis, state.impact, state.profile, fetch, signal);
    refs.coachResponse?.replaceChildren(
      createSafeElement('span', { className: 'coach-meta mono', text: reply.isLiveAi ? `Answered by ${reply.modelUsed}` : 'Deterministic Grounded Reply' }),
      createSafeElement('p', { text: reply.answer }),
    );
  } finally {
    if (refs.coachSubmitBtn) { refs.coachSubmitBtn.disabled = false; refs.coachSubmitBtn.textContent = 'Ask Coach'; }
  }
}

/**
 * Handles selecting an autocomplete city suggestion.
 * @param {object} refs Cached DOM elements.
 * @param {number} index Suggestion index.
 * @returns {Promise<void>} Resolves after city telemetry loads.
 */
async function handleSuggestionPick(refs, index) {
  const chosen = state.suggestions[index];
  if (!chosen) { return; }
  if (refs.cityInput) { refs.cityInput.value = chosen.name; }
  if (refs.citySuggestions) { refs.citySuggestions.hidden = true; }
  await loadCityTelemetry(refs, chosen);
}

/**
 * Strips legacy query parameters from address bar.
 * @returns {void}
 */
function stripQueryString() {
  if (typeof window !== 'undefined' && window.location?.search) {
    const cleanUrl = window.location.pathname + window.location.hash;
    window.history.replaceState({}, document.title, cleanUrl);
  }
}

/**
 * Searches Open-Meteo geocoding and handles city dropdown or auto-selection.
 * @param {object} refs Cached DOM elements.
 * @param {string} q Search query text.
 * @param {boolean} first Whether user submitted the search form.
 * @returns {Promise<void>} Resolves once suggestions or city load completes.
 */
async function handleCitySearch(refs, q, first) {
  if (first && q.trim().length < 2) {
    await loadCityTelemetry(refs, state.city);
    return;
  }
  state.suggestions = await searchCities(q).catch(() => []);
  renderCitySuggestions(refs.citySuggestions, state.suggestions, first && q.trim().length >= 2);
  if (first && state.suggestions.length > 0) {
    await handleSuggestionPick(refs, 0);
  } else if (first && state.suggestions.length === 0) {
    announcePolite(refs.announcer, 'No matching cities found.');
  }
}

/**
 * Boots the BreatheSafe Urban AI application cleanly.
 * @returns {void}
 */
function initApp() {
  stripQueryString();
  const refs = cacheDomRefs();
  bindDelegatedEvents(refs, {
    onSaveByok: (rawKey) => handleByokSave(refs, rawKey),
    onSearchCity: (q, first) => handleCitySearch(refs, q, first),
    onSelectSuggestion: (idx) => handleSuggestionPick(refs, idx),
    onSelectPreset: (id) => { const found = PRESET_CITIES.find((c) => c.id === id); if (found) { loadCityTelemetry(refs, found); } },
    onRefreshCity: () => loadCityTelemetry(refs, state.city),
    onExportJson: () => {
      triggerJsonDownload(`breathesafe-${state.city.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`, exportSessionJson());
      announcePolite(refs.announcer, 'Exported verified air-quality session JSON.');
    },
    onProfileChange: () => { state.profile = readProfileFromDom(refs); recomputeImpactAndViews(refs); },
    onToggleChoice: (id, checked) => { state.selectedChoices[checked ? 'add' : 'delete'](id); recomputeImpactAndViews(refs); },
    onGenerateAdvisory: () => runAdvisorySynthesis(refs),
    onToggleReadAloud: () => toggleAdvisorySpeech(state.advisory ? `${state.advisory.headline}. ${state.advisory.whatsappSummary}` : '', state.profile.language, refs.readAloudBtn, refs.announcer),
    onCopyWhatsapp: async () => { if (state.advisory?.whatsappSummary && navigator.clipboard?.writeText) { await navigator.clipboard.writeText(state.advisory.whatsappSummary).catch(() => {}); announcePolite(refs.announcer, 'WhatsApp family bulletin copied.'); } },
    onAskCoach: (question, signal) => handleAskCoach(refs, question, signal),
  });
  state.profile = readProfileFromDom(refs);
  loadCityTelemetry(refs, PRESET_CITIES[0]);
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', initApp, { once: true }); } else { initApp(); }
}
