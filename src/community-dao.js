import { sanitizeInput } from './security.js';
import { DAO_CATEGORIES, INITIAL_DAO_PROPOSALS, ROOM_PRESETS } from './simulator-catalog.js';

export { DAO_CATEGORIES, ROOM_PRESETS };

const MEMBER_CO2_BONUS_KG = 2.4;
const MEMBER_PM25_BONUS_MG = 350;
const MAX_DISCUSSIONS_PER_PROPOSAL = 30;
const MAX_PROPOSALS = 20;
const INITIAL_PROPOSALS = INITIAL_DAO_PROPOSALS;

/** Clamps a numeric input strictly within inclusive min/max bounds. */
function clampNum(raw, fallback, min, max) {
  const n = raw === null || raw === undefined || raw === '' ? Number.NaN : Number(raw);
  if (!Number.isFinite(n)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, n));
}

/**
 * Computes deterministic room Clean Air Delivery Rate (CADR) and decay metrics.
 * @param {import('./config.js').RoomCadrInput} input Room dimensions, purifier CADR, and target ACH.
 * @returns {import('./config.js').RoomCadrMetrics} Verified CADR sizing and time-to-clean breakdown.
 */
export function calculateRoomCadrMetrics(input) {
  const areaSqm = clampNum(input?.areaSqm, 14, 6, 120);
  const ceilingM = clampNum(input?.ceilingM, 2.8, 2.2, 5.0);
  const purifierCadr = Math.round(clampNum(input?.purifierCadr, 0, 0, 1200));
  const targetAch = clampNum(input?.targetAch, 5, 1, 10);
  const volumeM3 = Math.round(areaSqm * ceilingM * 10) / 10;
  const targetCadrM3h = Math.ceil(volumeM3 * targetAch);
  const effectiveAch = volumeM3 > 0 ? Math.round((purifierCadr / volumeM3) * 100) / 100 : 0;
  const cadrDeficitM3h = Math.max(0, targetCadrM3h - purifierCadr);
  const cleanTime90Min = effectiveAch > 0 ? Math.round((Math.log(10) / effectiveAch) * 60) : null;
  return {
    areaSqm,
    ceilingM,
    purifierCadr,
    targetAch,
    volumeM3,
    targetCadrM3h,
    effectiveAch,
    cadrDeficitM3h,
    cleanTime90Min,
    needsCorsiBox: cadrDeficitM3h > 0,
  };
}

/**
 * Creates a clean initial session state object for the Civic Clean-Air DAO prototype.
 * @returns {{proposals: Array<import('./config.js').DaoProposal>, userVotes: Object<string, string>, joinedIds: Array<string>, nextSeq: number}} DAO state.
 */
export function createInitialDaoState() {
  return {
    proposals: INITIAL_PROPOSALS.map((p) => ({
      ...p,
      discussions: p.discussions.map((d) => ({ ...d })),
    })),
    userVotes: {},
    joinedIds: [],
    nextSeq: 1,
  };
}

/** Computes proposal status badge label from current votes vs quorum target. */
function deriveStatus(votesFor, quorumTarget) {
  return votesFor >= quorumTarget ? 'Quorum Reached' : 'Active';
}

/**
 * Toggles a resident session vote (`for` or `against`) on a proposal without vote stacking.
 * @param {object} daoState Current DAO state.
 * @param {string} proposalId Target proposal ID.
 * @param {'for'|'against'} direction Desired vote direction.
 * @returns {object} Updated immutable DAO state.
 */
export function toggleDaoVote(daoState, proposalId, direction) {
  const dir = direction === 'against' ? 'against' : 'for';
  const prev = daoState.userVotes[proposalId] || null;
  const nextVote = prev === dir ? null : dir;
  const nextVotes = { ...daoState.userVotes };
  if (nextVote) {
    nextVotes[proposalId] = nextVote;
  } else {
    delete nextVotes[proposalId];
  }
  const proposals = daoState.proposals.map((p) => {
    if (p.id !== proposalId) {
      return p;
    }
    const votesFor = p.votesFor - (prev === 'for' ? 1 : 0) + (nextVote === 'for' ? 1 : 0);
    const votesAgainst =
      p.votesAgainst - (prev === 'against' ? 1 : 0) + (nextVote === 'against' ? 1 : 0);
    return { ...p, votesFor, votesAgainst, status: deriveStatus(votesFor, p.quorumTarget) };
  });
  return { ...daoState, proposals, userVotes: nextVotes };
}

/**
 * Toggles resident participation pledge on a neighborhood proposal, updating collective impact.
 * @param {object} daoState Current DAO state.
 * @param {string} proposalId Target proposal ID.
 * @returns {object} Updated immutable DAO state.
 */
export function toggleDaoParticipation(daoState, proposalId) {
  const isJoined = daoState.joinedIds.includes(proposalId);
  const delta = isJoined ? -1 : 1;
  const joinedIds = isJoined
    ? daoState.joinedIds.filter((id) => id !== proposalId)
    : [...daoState.joinedIds, proposalId];
  const proposals = daoState.proposals.map((p) => {
    if (p.id !== proposalId) {
      return p;
    }
    return {
      ...p,
      participants: Math.max(0, p.participants + delta),
      weeklyCo2Kg: Math.max(0, Math.round((p.weeklyCo2Kg + delta * MEMBER_CO2_BONUS_KG) * 10) / 10),
      weeklyPm25Mg: Math.max(0, p.weeklyPm25Mg + delta * MEMBER_PM25_BONUS_MG),
    };
  });
  return { ...daoState, proposals, joinedIds };
}

/**
 * Appends a sanitized community discussion note (4-180 chars, max 30 per proposal).
 * @param {object} daoState Current DAO state.
 * @param {string} proposalId Target proposal ID.
 * @param {string} rawText Resident note text.
 * @param {string} [author='You (Resident)'] Display label.
 * @returns {{ok: boolean, error?: string, state: object}} Update outcome and DAO state.
 */
export function addDaoDiscussionNote(daoState, proposalId, rawText, author = 'You (Resident)') {
  const text = sanitizeInput(rawText, 180);
  if (text.length < 4) {
    return { ok: false, error: 'Comment must be between 4 and 180 characters.', state: daoState };
  }
  const safeAuthor = sanitizeInput(author, 32) || 'Resident';
  let found = false;
  const proposals = daoState.proposals.map((p) => {
    if (p.id !== proposalId) {
      return p;
    }
    found = true;
    const note = { id: `note-s-${daoState.nextSeq}`, author: safeAuthor, text };
    const nextNotes = [...p.discussions, note].slice(-MAX_DISCUSSIONS_PER_PROPOSAL);
    return { ...p, discussions: nextNotes };
  });
  if (!found) {
    return { ok: false, error: 'Proposal not found.', state: daoState };
  }
  return { ok: true, state: { ...daoState, proposals, nextSeq: daoState.nextSeq + 1 } };
}

/**
 * Submits a new sanitized local clean-air initiative (title 8-90 chars, auto-joined).
 * @param {object} daoState Current DAO state.
 * @param {string} rawTitle Proposed initiative title.
 * @param {string} [rawCategory] Selected category label.
 * @returns {{ok: boolean, error?: string, proposalId?: string, state: object}} Submission outcome.
 */
export function submitDaoProposal(daoState, rawTitle, rawCategory = DAO_CATEGORIES[0]) {
  const title = sanitizeInput(rawTitle, 90);
  if (title.length < 8) {
    return {
      ok: false,
      error: 'Proposal title must be between 8 and 90 characters.',
      state: daoState,
    };
  }
  const category = DAO_CATEGORIES.includes(rawCategory) ? rawCategory : DAO_CATEGORIES[0];
  const proposalId = `dao-custom-${daoState.nextSeq}`;
  const proposal = {
    id: proposalId,
    title,
    category,
    votesFor: 1,
    votesAgainst: 0,
    quorumTarget: 20,
    participants: 1,
    weeklyCo2Kg: 8.5,
    weeklyPm25Mg: 1100,
    status: 'Active',
    discussions: [],
  };
  const proposals = [proposal, ...daoState.proposals].slice(0, MAX_PROPOSALS);
  return {
    ok: true,
    proposalId,
    state: {
      ...daoState,
      proposals,
      userVotes: { ...daoState.userVotes, [proposalId]: 'for' },
      joinedIds: [...daoState.joinedIds, proposalId],
      nextSeq: daoState.nextSeq + 1,
    },
  };
}

/**
 * Aggregates collective neighborhood CO2, PM2.5, citizen count, and quorum milestones.
 * @param {object} daoState Current DAO state.
 * @returns {{totalCo2Kg: number, totalPm25Mg: number, quorumCount: number, totalCount: number, totalParticipants: number}} Summary metrics.
 */
export function computeDaoSummary(daoState) {
  let totalCo2 = 0;
  let totalPm25Mg = 0;
  let quorumCount = 0;
  let totalParticipants = 0;
  const list = daoState?.proposals || [];
  for (const p of list) {
    totalCo2 += p.weeklyCo2Kg;
    totalPm25Mg += p.weeklyPm25Mg;
    totalParticipants += p.participants;
    if (p.status === 'Quorum Reached') {
      quorumCount += 1;
    }
  }
  return {
    totalCo2Kg: Math.round(totalCo2 * 10) / 10,
    totalPm25Mg: Math.round(totalPm25Mg),
    quorumCount,
    totalCount: list.length,
    totalParticipants,
  };
}
