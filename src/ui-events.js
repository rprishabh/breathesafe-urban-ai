import { activateAriaTab, handleTablistKeydown } from './ui-accessibility.js';

/**
 * Queries and caches all static DOM element references once at initialization.
 * @returns {object} Dictionary of cached DOM elements.
 */
export function cacheDomRefs() {
  const byId = (id) => document.getElementById(id);
  return {
    announcer: byId('live-announcer'),
    byokForm: byId('byok-form'),
    byokInput: byId('byok-key-input'),
    byokSubmitBtn: byId('byok-submit-btn'),
    byokClearBtn: byId('byok-clear-btn'),
    byokStatus: byId('byok-status'),
    cityForm: byId('city-search-form'),
    cityInput: byId('city-search-input'),
    citySuggestions: byId('city-suggestions'),
    presetCities: byId('preset-cities'),
    refreshWeatherBtn: byId('refresh-weather-btn'),
    exportReportBtn: byId('export-report-btn'),
    cityHeading: byId('telemetry-city'),
    updatedBadge: byId('telemetry-updated'),
    kpisContainer: byId('telemetry-kpis'),
    inversionBanner: byId('inversion-banner'),
    safeWindowCard: byId('safe-window-card'),
    hourlyTimeline: byId('hourly-timeline'),
    timelineSummary: byId('timeline-summary'),
    profileForm: byId('profile-form'),
    dailyKmInput: byId('daily-km'),
    dailyKmValue: byId('daily-km-val'),
    commuteSelect: byId('commute-mode'),
    cookingSelect: byId('cooking-source'),
    defenseSelect: byId('home-defense'),
    budgetSelect: byId('budget-tier'),
    languageSelect: byId('language-select'),
    simulatorChoices: byId('simulator-choices'),
    impactBanner: byId('impact-metrics-banner'),
    impactNotes: byId('impact-health-notes'),
    aiStatusBadge: byId('ai-status-badge'),
    aiStatusNote: byId('ai-status-note'),
    generateAiBtn: byId('generate-ai-btn'),
    readAloudBtn: byId('read-aloud-btn'),
    aiTablist: byId('ai-tablist'),
    panelRoutine: byId('panel-routine'),
    panelHacks: byId('panel-hacks'),
    panelImpact: byId('panel-impact'),
    panelWhatsapp: byId('panel-whatsapp'),
    coachForm: byId('coach-form'),
    coachInput: byId('coach-question'),
    coachSubmitBtn: byId('ask-coach-btn'),
    coachPrompts: byId('coach-prompts'),
    coachResponse: byId('coach-response'),
  };
}

/**
 * Binds BYOK key and city search/preset delegated listeners.
 * @param {object} refs Cached DOM references.
 * @param {object} handlers Action callbacks.
 * @returns {void}
 */
function bindHeaderAndSearchEvents(refs, handlers) {
  let searchTimer = null;
  refs.byokForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    handlers.onSaveByok(refs.byokInput?.value || '');
  });
  refs.byokClearBtn?.addEventListener('click', () => {
    if (refs.byokInput) { refs.byokInput.value = ''; }
    handlers.onSaveByok('');
  });
  refs.cityForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    handlers.onSearchCity(refs.cityInput?.value || '', true);
  });
  refs.cityInput?.addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => handlers.onSearchCity(e.target.value, false), 280);
  });
  refs.citySuggestions?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-suggestion-index]');
    if (btn) { handlers.onSelectSuggestion(Number(btn.dataset.suggestionIndex)); }
  });
  refs.presetCities?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-city-id]');
    if (btn) { handlers.onSelectPreset(btn.dataset.cityId); }
  });
}

/**
 * Binds profile, telemetry actions, and impact simulator delegated listeners.
 * @param {object} refs Cached DOM references.
 * @param {object} handlers Action callbacks.
 * @returns {void}
 */
function bindSimulatorEvents(refs, handlers) {
  refs.refreshWeatherBtn?.addEventListener('click', () => handlers.onRefreshCity());
  refs.exportReportBtn?.addEventListener('click', () => handlers.onExportJson());
  refs.profileForm?.addEventListener('submit', (e) => e.preventDefault());
  refs.profileForm?.addEventListener('input', (e) => {
    if (e.target === refs.dailyKmInput && refs.dailyKmValue) {
      refs.dailyKmValue.textContent = refs.dailyKmInput.value;
    }
  });
  refs.profileForm?.addEventListener('change', () => handlers.onProfileChange());
  refs.simulatorChoices?.addEventListener('change', (e) => {
    const input = e.target.closest('[data-choice-id]');
    if (input) { handlers.onToggleChoice(input.dataset.choiceId, Boolean(input.checked)); }
  });
}

/**
 * Binds Gemini Studio tabs, speech controls, and coach Q&A delegated listeners.
 * @param {object} refs Cached DOM references.
 * @param {object} handlers Action callbacks.
 * @returns {void}
 */
function bindStudioEvents(refs, handlers) {
  let activeCoachController = null;
  refs.generateAiBtn?.addEventListener('click', () => handlers.onGenerateAdvisory());
  refs.readAloudBtn?.addEventListener('click', () => handlers.onToggleReadAloud());
  refs.aiTablist?.addEventListener('click', (e) => {
    const tab = e.target.closest('[role="tab"]');
    if (tab) { activateAriaTab(refs.aiTablist, tab, false); }
  });
  refs.aiTablist?.addEventListener('keydown', (e) => handleTablistKeydown(e, refs.aiTablist));
  refs.panelWhatsapp?.addEventListener('click', (e) => {
    if (e.target.closest('#copy-whatsapp-btn')) { handlers.onCopyWhatsapp(); }
  });
  refs.coachPrompts?.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-prompt]');
    if (chip && refs.coachInput) { refs.coachInput.value = chip.dataset.prompt || ''; refs.coachInput.focus(); }
  });
  refs.coachForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (activeCoachController) { return; }
    activeCoachController = new AbortController();
    if (refs.coachSubmitBtn) { refs.coachSubmitBtn.disabled = true; refs.coachSubmitBtn.textContent = 'Thinking…'; }
    try {
      await handlers.onAskCoach(refs.coachInput?.value || '', activeCoachController.signal);
    } finally {
      activeCoachController = null;
      if (refs.coachSubmitBtn) { refs.coachSubmitBtn.disabled = false; refs.coachSubmitBtn.textContent = 'Ask Coach'; }
    }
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
}
