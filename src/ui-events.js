import { UI_LABELS } from './config.js';
import {
  activateAriaTab,
  handleComboboxKeydown,
  handleTablistKeydown,
} from './ui-accessibility.js';

const DOM_ID_MAP = Object.freeze({
  announcer: 'live-announcer',
  byokForm: 'byok-form',
  byokInput: 'byok-key-input',
  byokSubmitBtn: 'byok-submit-btn',
  byokClearBtn: 'byok-clear-btn',
  byokStatus: 'byok-status',
  cityForm: 'city-search-form',
  cityInput: 'city-search-input',
  citySuggestions: 'city-suggestions',
  presetCities: 'preset-cities',
  telemetrySection: 'smog-telemetry',
  refreshWeatherBtn: 'refresh-weather-btn',
  exportReportBtn: 'export-report-btn',
  cityHeading: 'telemetry-city',
  updatedBadge: 'telemetry-updated',
  kpisContainer: 'telemetry-kpis',
  inversionBanner: 'inversion-banner',
  safeWindowCard: 'safe-window-card',
  hourlyTimeline: 'hourly-timeline',
  timelineSummary: 'timeline-summary',
  profileForm: 'profile-form',
  dailyKmInput: 'daily-km',
  dailyKmValue: 'daily-km-val',
  commuteSelect: 'commute-mode',
  cookingSelect: 'cooking-source',
  defenseSelect: 'home-defense',
  budgetSelect: 'budget-tier',
  languageSelect: 'language-select',
  simulatorChoices: 'simulator-choices',
  impactBanner: 'impact-metrics-banner',
  impactNotes: 'impact-health-notes',
  aiStatusBadge: 'ai-status-badge',
  aiStatusNote: 'ai-status-note',
  generateAiBtn: 'generate-ai-btn',
  readAloudBtn: 'read-aloud-btn',
  aiTablist: 'ai-tablist',
  panelRoutine: 'panel-routine',
  panelHacks: 'panel-hacks',
  panelImpact: 'panel-impact',
  panelWhatsapp: 'panel-whatsapp',
  coachForm: 'coach-form',
  coachInput: 'coach-question',
  coachSubmitBtn: 'ask-coach-btn',
  coachPrompts: 'coach-prompts',
  coachResponse: 'coach-response',
  cadrPresets: 'cadr-presets',
  cadrForm: 'cadr-form',
  cadrAreaInput: 'cadr-area',
  cadrAreaVal: 'cadr-area-val',
  cadrPurifierInput: 'cadr-purifier',
  cadrPurifierVal: 'cadr-purifier-val',
  cadrKpis: 'cadr-kpis',
  cadrBanner: 'cadr-banner',
  daoSummaryStrip: 'dao-summary-strip',
  daoProposals: 'dao-proposals',
  daoProposalForm: 'dao-proposal-form',
  daoTitleInput: 'dao-proposal-title',
  daoCategorySelect: 'dao-proposal-category',
  daoProposalStatus: 'dao-proposal-status',
});

/**
 * Queries and caches all static DOM element references once at startup.
 * @returns {object} Dictionary of cached DOM elements keyed by logical role.
 */
export function cacheDomRefs() {
  const refs = {};
  for (const [key, id] of Object.entries(DOM_ID_MAP)) {
    refs[key] = document.getElementById(id);
  }
  return refs;
}

/**
 * Binds BYOK session-key form and city search/preset delegated listeners.
 * @param {object} refs Cached DOM references.
 * @param {object} handlers Application action callbacks.
 * @returns {void}
 */
function bindHeaderAndSearchEvents(refs, handlers) {
  let searchTimer = null;
  const clearDebounce = () => {
    clearTimeout(searchTimer);
    searchTimer = null;
  };
  const cancelAllSearch = () => {
    clearDebounce();
    handlers.onCancelSearch?.();
  };
  refs.byokForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    handlers.onSaveByok(refs.byokInput?.value || '');
  });
  refs.byokClearBtn?.addEventListener('click', () => {
    if (refs.byokInput) {
      refs.byokInput.value = '';
    }
    handlers.onSaveByok('');
  });
  refs.cityForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    clearDebounce();
    handlers.onSearchCity(refs.cityInput?.value || '', true);
  });
  refs.cityInput?.addEventListener('input', (e) => {
    clearDebounce();
    searchTimer = setTimeout(() => handlers.onSearchCity(e.target.value, false), 280);
  });
  refs.cityInput?.addEventListener('keydown', (e) => {
    handleComboboxKeydown(
      e,
      refs.cityInput,
      refs.citySuggestions,
      (idx) => {
        clearDebounce();
        handlers.onSelectSuggestion(idx);
      },
      cancelAllSearch,
    );
  });
  refs.citySuggestions?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-suggestion-index]');
    if (btn) {
      clearDebounce();
      handlers.onSelectSuggestion(Number(btn.dataset.suggestionIndex));
    }
  });
  refs.presetCities?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-city-id]');
    if (btn) {
      cancelAllSearch();
      handlers.onSelectPreset(btn.dataset.cityId);
    }
  });
  document.addEventListener('click', (e) => {
    if (refs.cityForm && !refs.cityForm.contains(e.target)) {
      cancelAllSearch();
    }
  });
}

/**
 * Binds telemetry action buttons, household profile inputs, and simulator toggles.
 * @param {object} refs Cached DOM references.
 * @param {object} handlers Application action callbacks.
 * @returns {void}
 */
function bindSimulatorEvents(refs, handlers) {
  refs.refreshWeatherBtn?.addEventListener('click', () => handlers.onRefreshCity());
  refs.exportReportBtn?.addEventListener('click', () => handlers.onExportJson());
  refs.profileForm?.addEventListener('submit', (e) => e.preventDefault());
  refs.profileForm?.addEventListener('input', (e) => {
    if (e.target === refs.dailyKmInput && refs.dailyKmValue) {
      refs.dailyKmValue.textContent = refs.dailyKmInput.value;
      refs.dailyKmInput.setAttribute('aria-valuetext', `${refs.dailyKmInput.value} kilometers`);
    }
  });
  refs.profileForm?.addEventListener('change', () => handlers.onProfileChange());
  refs.simulatorChoices?.addEventListener('change', (e) => {
    const input = e.target.closest('[data-choice-id]');
    if (input) {
      handlers.onToggleChoice(input.dataset.choiceId, Boolean(input.checked));
    }
  });
}

/**
 * Binds prompt chips and in-flight-guarded Coach Q&A form submissions.
 * @param {object} refs Cached DOM references.
 * @param {object} handlers Application action callbacks.
 * @returns {void}
 */
function bindCoachEvents(refs, handlers) {
  let activeCoachController = null;
  refs.coachPrompts?.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-prompt]');
    if (chip && refs.coachInput) {
      refs.coachInput.value = chip.dataset.prompt || '';
      refs.coachInput.focus();
    }
  });
  refs.coachForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (activeCoachController) {
      return;
    }
    activeCoachController = new AbortController();
    if (refs.coachSubmitBtn) {
      refs.coachSubmitBtn.disabled = true;
      refs.coachSubmitBtn.textContent = UI_LABELS.askCoachBusy;
    }
    try {
      await handlers.onAskCoach(refs.coachInput?.value || '', activeCoachController.signal);
    } finally {
      activeCoachController = null;
      if (refs.coachSubmitBtn) {
        refs.coachSubmitBtn.disabled = false;
        refs.coachSubmitBtn.textContent = UI_LABELS.askCoachDefault;
      }
    }
  });
}

/**
 * Binds Gemini Synthesis Studio tabs, speech controls, and WhatsApp copy actions.
 * @param {object} refs Cached DOM references.
 * @param {object} handlers Application action callbacks.
 * @returns {void}
 */
function bindStudioEvents(refs, handlers) {
  refs.generateAiBtn?.addEventListener('click', () => handlers.onGenerateAdvisory());
  refs.readAloudBtn?.addEventListener('click', () => handlers.onToggleReadAloud());
  refs.aiTablist?.addEventListener('click', (e) => {
    const tab = e.target.closest('[role="tab"]');
    if (tab) {
      activateAriaTab(refs.aiTablist, tab, false);
    }
  });
  refs.aiTablist?.addEventListener('keydown', (e) => handleTablistKeydown(e, refs.aiTablist));
  refs.panelWhatsapp?.addEventListener('click', (e) => {
    if (e.target.closest('#copy-whatsapp-btn')) {
      handlers.onCopyWhatsapp();
    }
  });
  bindCoachEvents(refs, handlers);
}

/** Handles O(1) parent-delegated clicks on Civic DAO proposals (votes and pledges). */
function handleDaoClick(event, handlers) {
  const voteBtn = event.target?.closest?.('[data-dao-vote]');
  if (voteBtn) {
    handlers.onDaoVote?.(voteBtn.dataset.proposalId, voteBtn.dataset.daoVote);
    return;
  }
  const joinBtn = event.target?.closest?.('[data-dao-join]');
  if (joinBtn) {
    handlers.onDaoJoin?.(joinBtn.dataset.proposalId);
  }
}

/**
 * Binds Room CADR presets/sliders and Civic Clean-Air DAO vote, pledge, and form events.
 * @param {object} refs Cached DOM element refs.
 * @param {object} handlers Application callback handlers.
 * @returns {void}
 */
export function bindCommunityInteractions(refs, handlers) {
  refs.cadrPresets?.addEventListener('click', (e) => {
    const btn = e.target?.closest?.('[data-room-preset]');
    if (btn) {
      handlers.onRoomPreset?.(btn.dataset.roomPreset);
    }
  });
  refs.cadrForm?.addEventListener('input', () => {
    handlers.onCadrInput?.(refs.cadrAreaInput?.value, refs.cadrPurifierInput?.value);
  });
  refs.cadrForm?.addEventListener('submit', (e) => e.preventDefault());
  refs.daoProposals?.addEventListener('click', (e) => handleDaoClick(e, handlers));
  refs.daoProposals?.addEventListener('submit', (e) => {
    e.preventDefault();
    const form = e.target?.closest?.('[data-proposal-id]');
    const input = form?.querySelector?.('input');
    if (form) {
      handlers.onDaoComment?.(form.dataset.proposalId, input?.value || '', input);
    }
  });
  refs.daoProposalForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    handlers.onDaoPropose?.(refs.daoTitleInput?.value || '', refs.daoCategorySelect?.value || '');
  });
}

/**
 * Binds O(1) parent-delegated event listeners across the entire UI.
 * @param {object} refs Cached DOM references.
 * @param {object} handlers Action callbacks provided by `app.js`.
 * @returns {void}
 */
export function bindDelegatedEvents(refs, handlers) {
  bindHeaderAndSearchEvents(refs, handlers);
  bindSimulatorEvents(refs, handlers);
  bindStudioEvents(refs, handlers);
  bindCommunityInteractions(refs, handlers);
}
