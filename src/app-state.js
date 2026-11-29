import { createInitialDaoState } from './community-dao.js';
import { PRESET_CITIES } from './constants.js';
import { saveSessionSnapshot } from './storage.js';

/**
 * Creates the initial runtime application state record cleanly.
 * @returns {object} Initial state container.
 */
export function createInitialAppState() {
  return {
    city: PRESET_CITIES[0],
    suggestions: [],
    airAnalysis: null,
    impact: null,
    advisory: null,
    roomCadr: { areaSqm: 14, ceilingM: 2.8, purifierCadr: 0, activePresetId: 'child_bedroom' },
    dao: createInitialDaoState(),
    selectedChoices: new Set([
      'safe_window_ventilation',
      'wet_mop_no_incense',
      'metro_carpool_commute',
    ]),
    profile: {
      vulnerabilities: ['children', 'elderly'],
      commuteMode: 'solo_car',
      dailyKm: 12,
      cookingSource: 'lpg_exhaust',
      homeDefense: 'wet_seal',
      budgetTier: 'all',
      language: 'en',
    },
  };
}

/**
 * Extracts studio panel element bindings from cached DOM refs.
 * @param {object} refs Cached DOM references.
 * @returns {object} Studio panel element bindings.
 */
export function getStudioRefs(refs) {
  return {
    statusBadge: refs.aiStatusBadge,
    statusNote: refs.aiStatusNote,
    routinePanel: refs.panelRoutine,
    hacksPanel: refs.panelHacks,
    impactPanel: refs.panelImpact,
    whatsappPanel: refs.panelWhatsapp,
  };
}

/**
 * Saves verified air/impact state snapshot in memory without sensitive keys.
 * @param {object} state Current app state object.
 * @returns {void}
 */
export function persistMemorySnapshot(state) {
  if (!state.airAnalysis || !state.impact) {
    return;
  }
  saveSessionSnapshot({
    city: state.city,
    airAnalysis: state.airAnalysis.current,
    bestWindow: state.airAnalysis.bestWindow,
    profile: state.profile,
    selectedChoices: [...state.selectedChoices],
    impact: state.impact,
    advisory: state.advisory,
  });
}

/**
 * Reads household profile fields from cached form controls.
 * @param {object} refs Cached DOM elements.
 * @returns {import('./config.js').HouseholdProfile} Updated household profile.
 */
export function readProfileFromDom(refs) {
  const checkedBoxes = refs.profileForm
    ? refs.profileForm.querySelectorAll('input[name="vulnerability"]:checked')
    : [];
  const vulnerabilities = [];
  for (const box of checkedBoxes) {
    vulnerabilities.push(box.value);
  }
  const readVal = (el, fallback) => (el ? el.value : fallback);
  return {
    vulnerabilities,
    commuteMode: readVal(refs.commuteSelect, 'solo_car'),
    dailyKm: Number(readVal(refs.dailyKmInput, '12')) || 12,
    cookingSource: readVal(refs.cookingSelect, 'lpg_exhaust'),
    homeDefense: readVal(refs.defenseSelect, 'wet_seal'),
    budgetTier: readVal(refs.budgetSelect, 'all'),
    language: readVal(refs.languageSelect, 'en'),
  };
}

/**
 * Strips any accidental query parameters from the URL bar on startup.
 * @returns {void}
 */
export function stripQueryString() {
  if (typeof window !== 'undefined' && window.location?.search) {
    window.history.replaceState(
      {},
      document.title,
      window.location.pathname + window.location.hash,
    );
  }
}

/**
 * Creates a sequence-guarded async city search controller preventing stale responses.
 * @param {object} opts Search hooks `{ searchFn, onSuggestions, onPickFirst, onEmpty, onCancel }`.
 * @returns {{search: Function, invalidate: Function}} Race-safe search controller.
 */
export function createCitySearchManager(opts) {
  let latestSeq = 0;
  let activeController = null;

  const abortInFlight = () => {
    latestSeq += 1;
    activeController?.abort();
    activeController = null;
  };

  const invalidate = () => {
    abortInFlight();
    opts.onCancel?.();
  };

  const search = async (query, isSubmit) => {
    const trimmed = String(query || '').trim();
    if (trimmed.length < 2) {
      invalidate();
      if (isSubmit) {
        await opts.onReloadCurrent?.();
      }
      return;
    }
    abortInFlight();
    const seq = latestSeq;
    activeController = new AbortController();
    const cities = await opts.searchFn(query, activeController.signal).catch(() => []);
    if (seq !== latestSeq) {
      return;
    }
    opts.onSuggestions(cities, isSubmit);
    if (isSubmit && cities.length > 0) {
      await opts.onPickFirst(cities);
    } else if (isSubmit && cities.length === 0) {
      opts.onEmpty?.();
    }
  };

  return { search, invalidate };
}

/**
 * Creates a sequence-guarded telemetry controller that aborts superseded city fetches.
 * @returns {{begin: Function, isLatest: Function}} Telemetry sequence guard.
 */
export function createTelemetryController() {
  let latestSeq = 0;
  let activeController = null;

  const begin = () => {
    latestSeq += 1;
    activeController?.abort();
    activeController = new AbortController();
    return { seq: latestSeq, signal: activeController.signal };
  };

  return { begin, isLatest: (seq) => seq === latestSeq };
}
