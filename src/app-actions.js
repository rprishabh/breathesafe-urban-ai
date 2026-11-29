import {
  buildDeterministicFallbackAdvisory,
  generateLiveAdvisory,
  hasSessionApiKey,
  setSessionApiKey,
} from './ai.js';
import { getStudioRefs, persistMemorySnapshot } from './app-state.js';
import { UI_LABELS } from './config.js';
import {
  addDaoDiscussionNote,
  calculateRoomCadrMetrics,
  ROOM_PRESETS,
  submitDaoProposal,
  toggleDaoParticipation,
  toggleDaoVote,
} from './community-dao.js';
import { calculateChoiceImpact } from './impact-engine.js';
import { sanitizeInput } from './security.js';
import { analyzeAtmosphericState } from './smog-engine.js';
import { announcePolite, stopSpeechReadout } from './ui-accessibility.js';
import { renderCivicDaoHub, renderRoomCadrPanel } from './ui-community-renderer.js';
import {
  renderAdvisoryStudio,
  renderAtmosphericTelemetry,
  renderHourlyTimeline,
  renderImpactResults,
  renderPresetCities,
  renderSimulatorChoices,
} from './ui-renderers.js';
import { fetchCityAirSnapshot } from './weather-api.js';

/** Recomputes deterministic impact metrics and refreshes simulator and baseline views. */
function recomputeImpactAndViews(state, refs) {
  if (!state.airAnalysis) {
    return;
  }
  state.impact = calculateChoiceImpact(state.airAnalysis, state.profile, state.selectedChoices);
  renderSimulatorChoices(refs.simulatorChoices, state.selectedChoices);
  renderImpactResults(refs.impactBanner, refs.impactNotes, state.impact);
  if (!state.advisory || !state.advisory.isLiveAi) {
    state.advisory = buildDeterministicFallbackAdvisory(
      state.airAnalysis,
      state.impact,
      state.profile,
    );
    renderAdvisoryStudio(getStudioRefs(refs), state.advisory);
  }
  persistMemorySnapshot(state);
}

/** Requests live Gemini synthesis or deterministic fallback when unavailable. */
async function runAdvisorySynthesis(state, refs) {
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

/** Updates telemetry busy state cleanly before or after an async fetch. */
function setTelemetryBusy(refs, isBusy) {
  if (isBusy) {
    refs.telemetrySection?.setAttribute('aria-busy', 'true');
  } else {
    refs.telemetrySection?.removeAttribute('aria-busy');
  }
  if (refs.refreshWeatherBtn) {
    refs.refreshWeatherBtn.disabled = isBusy;
  }
}

/** Applies a fetched Open-Meteo telemetry snapshot onto views and triggers optional BYOK synthesis. */
async function applyTelemetrySnapshot(state, telemetryCtrl, seq, refs, city, snap) {
  state.airAnalysis = analyzeAtmosphericState(snap);
  renderAtmosphericTelemetry(refs, state.airAnalysis);
  renderHourlyTimeline(refs.hourlyTimeline, refs.timelineSummary, state.airAnalysis);
  state.advisory = null;
  recomputeImpactAndViews(state, refs);
  announcePolite(
    refs.announcer,
    `Loaded live air quality for ${city.name}: US AQI ${state.airAnalysis.current.usAqi}.`,
  );
  if (hasSessionApiKey() && telemetryCtrl.isLatest(seq)) {
    await runAdvisorySynthesis(state, refs);
  }
}

/** Fetches live Open-Meteo data for a city with sequence guard and `aria-busy` state. */
async function loadCityTelemetry(state, telemetryCtrl, refs, city, opts = {}) {
  const { seq, signal } = telemetryCtrl.begin();
  state.city = city;
  stopSpeechReadout(refs.readAloudBtn);
  renderPresetCities(refs.presetCities, city.name);
  setTelemetryBusy(refs, true);
  if (refs.updatedBadge) {
    refs.updatedBadge.textContent = 'Syncing Open-Meteo telemetry…';
  }
  try {
    const snap = await fetchCityAirSnapshot(city, fetch, {
      signal,
      forceRefresh: opts.forceRefresh,
    });
    if (telemetryCtrl.isLatest(seq)) {
      await applyTelemetrySnapshot(state, telemetryCtrl, seq, refs, city, snap);
    }
  } catch (err) {
    if (!telemetryCtrl.isLatest(seq) || err?.name === 'AbortError') {
      return;
    }
    if (refs.updatedBadge) {
      refs.updatedBadge.textContent = sanitizeInput(
        err?.message || 'Unable to load Open-Meteo telemetry',
        100,
      );
    }
    announcePolite(refs.announcer, 'Failed to fetch live Open-Meteo data.');
  } finally {
    if (telemetryCtrl.isLatest(seq)) {
      setTelemetryBusy(refs, false);
    }
  }
}

/** Applies optional in-memory BYOK Gemini API key updates cleanly. */
function handleByokSave(state, refs, rawKey) {
  const res = setSessionApiKey(rawKey);
  if (refs.byokStatus) {
    refs.byokStatus.textContent = res.message;
    refs.byokStatus.className = res.active ? 'byok-status is-active' : 'byok-status';
  }
  if (res.ok && res.active) {
    runAdvisorySynthesis(state, refs);
    return;
  }
  if (!res.active && state.airAnalysis) {
    state.advisory = null;
    recomputeImpactAndViews(state, refs);
  }
}

/** Updates and renders room CADR panel from state dimensions and purifier output. */
function renderCadrState(state, refs) {
  const metrics = calculateRoomCadrMetrics(state.roomCadr);
  renderRoomCadrPanel(refs, metrics, state.roomCadr.activePresetId);
}

/** Handles preset selection or manual CADR slider changes cleanly. */
function handleRoomPreset(state, refs, presetId) {
  const found = ROOM_PRESETS.find((r) => r.id === presetId);
  if (!found) {
    return;
  }
  state.roomCadr = {
    ...state.roomCadr,
    areaSqm: found.areaSqm,
    ceilingM: found.ceilingM,
    activePresetId: found.id,
  };
  if (refs.cadrAreaInput) {
    refs.cadrAreaInput.value = String(found.areaSqm);
  }
  renderCadrState(state, refs);
  announcePolite(refs.announcer, `Sized room preset: ${found.label}.`);
}

/** Handles floor area or purifier CADR range slider updates cleanly. */
function handleCadrInput(state, refs, areaVal, purifierVal) {
  state.roomCadr = {
    ...state.roomCadr,
    areaSqm: Number(areaVal) || state.roomCadr.areaSqm,
    purifierCadr: Number(purifierVal) || 0,
    activePresetId: 'custom',
  };
  renderCadrState(state, refs);
}

/** Handles Civic DAO comment and new proposal form submissions cleanly. */
function handleDaoFormAction(state, refs, type, idOrTitle, textOrCat, inputEl) {
  const out =
    type === 'comment'
      ? addDaoDiscussionNote(state.dao, idOrTitle, textOrCat)
      : submitDaoProposal(state.dao, idOrTitle, textOrCat);
  state.dao = out.state;
  if (!out.ok) {
    if (type === 'propose' && refs.daoProposalStatus) {
      refs.daoProposalStatus.textContent = out.error || '';
    }
    announcePolite(refs.announcer, out.error || 'Invalid input.');
    return;
  }
  if (type === 'comment' && inputEl) {
    inputEl.value = '';
  }
  if (type === 'propose') {
    if (refs.daoTitleInput) {
      refs.daoTitleInput.value = '';
    }
    if (refs.daoProposalStatus) {
      refs.daoProposalStatus.textContent = 'Added local clean-air initiative cleanly.';
    }
  }
  renderCivicDaoHub(refs, state.dao);
  announcePolite(
    refs.announcer,
    type === 'comment' ? 'Posted neighborhood note.' : 'Submitted neighborhood proposal.',
  );
}

/**
 * Creates core UI orchestration actions bound to runtime state and telemetry cancellation control.
 * @param {object} state Mutable runtime state container.
 * @param {{begin: Function, isLatest: Function}} telemetryCtrl Sequence-guarded fetch controller.
 * @returns {object} Bound UI action handlers.
 */
export function createAppActions(state, telemetryCtrl) {
  return {
    recomputeImpactAndViews: (refs) => recomputeImpactAndViews(state, refs),
    runAdvisorySynthesis: (refs) => runAdvisorySynthesis(state, refs),
    loadCityTelemetry: (refs, city, opts) =>
      loadCityTelemetry(state, telemetryCtrl, refs, city, opts),
    handleByokSave: (refs, rawKey) => handleByokSave(state, refs, rawKey),
    initCommunityViews: (refs) => {
      renderCadrState(state, refs);
      renderCivicDaoHub(refs, state.dao);
    },
    onRoomPreset: (refs, id) => handleRoomPreset(state, refs, id),
    onCadrInput: (refs, area, cadr) => handleCadrInput(state, refs, area, cadr),
    onDaoVote: (refs, id, dir) => {
      state.dao = toggleDaoVote(state.dao, id, dir);
      renderCivicDaoHub(refs, state.dao);
      announcePolite(refs.announcer, `Recorded ${dir} vote cleanly.`);
    },
    onDaoJoin: (refs, id) => {
      state.dao = toggleDaoParticipation(state.dao, id);
      renderCivicDaoHub(refs, state.dao);
      announcePolite(refs.announcer, 'Updated neighborhood pledge status.');
    },
    onDaoComment: (refs, id, txt, inputEl) =>
      handleDaoFormAction(state, refs, 'comment', id, txt, inputEl),
    onDaoPropose: (refs, title, cat) =>
      handleDaoFormAction(state, refs, 'propose', title, cat, null),
  };
}
