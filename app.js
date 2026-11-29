import { createAppActions } from './src/app-actions.js';
import { askBreatheSafeCoach } from './src/ai.js';
import {
  createCitySearchManager,
  createInitialAppState,
  createTelemetryController,
  readProfileFromDom,
  stripQueryString,
} from './src/app-state.js';
import { UI_LABELS } from './src/config.js';
import { PRESET_CITIES } from './src/constants.js';
import { createSafeElement } from './src/security.js';
import { exportSessionJson, triggerJsonDownload } from './src/storage.js';
import {
  announcePolite,
  closeCitySuggestions,
  toggleAdvisorySpeech,
} from './src/ui-accessibility.js';
import { bindDelegatedEvents, cacheDomRefs } from './src/ui-events.js';
import { renderCitySuggestions } from './src/ui-renderers.js';
import { searchCities } from './src/weather-api.js';

const state = createInitialAppState();
const telemetryCtrl = createTelemetryController();
const actions = createAppActions(state, telemetryCtrl);
const { recomputeImpactAndViews, runAdvisorySynthesis, loadCityTelemetry, handleByokSave } =
  actions;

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
  const reply = await askBreatheSafeCoach(
    question,
    state.airAnalysis,
    state.impact,
    state.profile,
    fetch,
    signal,
  );
  const metaText = reply.isLiveAi
    ? `Answered by ${reply.modelUsed}`
    : 'Deterministic Grounded Reply';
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
      if (found) {
        loadCityTelemetry(refs, found);
      }
    },
    onRefreshCity: () => loadCityTelemetry(refs, state.city, { forceRefresh: true }),
    onExportJson: () => {
      triggerJsonDownload(
        `breathesafe-${state.city.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`,
        exportSessionJson(),
      );
      announcePolite(refs.announcer, 'Exported verified air-quality session JSON.');
    },
    onProfileChange: () => {
      state.profile = readProfileFromDom(refs);
      recomputeImpactAndViews(refs);
      announcePolite(
        refs.announcer,
        `Updated impact: indoor PM2.5 ${state.impact?.indoorPm25After ?? '--'} µg/m³.`,
      );
    },
    onToggleChoice: (id, checked) => {
      state.selectedChoices[checked ? 'add' : 'delete'](id);
      recomputeImpactAndViews(refs);
      announcePolite(
        refs.announcer,
        `Lung dose saved: ${state.impact?.dailyLungExposureSavedUg ?? 0} µg/day.`,
      );
    },
    onGenerateAdvisory: () => runAdvisorySynthesis(refs),
    onToggleReadAloud: () =>
      toggleAdvisorySpeech(
        state.advisory ? `${state.advisory.headline}. ${state.advisory.whatsappSummary}` : '',
        state.profile.language,
        refs.readAloudBtn,
        refs.announcer,
      ),
    onCopyWhatsapp: () => handleCopyWhatsapp(refs),
    onAskCoach: (question, signal) => handleAskCoach(refs, question, signal),
    onRoomPreset: (id) => actions.onRoomPreset(refs, id),
    onCadrInput: (area, cadr) => actions.onCadrInput(refs, area, cadr),
    onDaoVote: (id, dir) => actions.onDaoVote(refs, id, dir),
    onDaoJoin: (id) => actions.onDaoJoin(refs, id),
    onDaoComment: (id, txt, inputEl) => actions.onDaoComment(refs, id, txt, inputEl),
    onDaoPropose: (title, cat) => actions.onDaoPropose(refs, title, cat),
  };
}

/**
 * Initializes BreatheSafe Urban AI and loads initial city telemetry.
 * @returns {void}
 */
export function initApp() {
  stripQueryString();
  const refs = cacheDomRefs();
  bindDelegatedEvents(refs, createAppHandlers(refs));
  state.profile = readProfileFromDom(refs);
  actions.initCommunityViews(refs);
  loadCityTelemetry(refs, PRESET_CITIES[0]);
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initApp, { once: true });
  } else {
    initApp();
  }
}
