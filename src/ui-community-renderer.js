import { computeDaoSummary, ROOM_PRESETS } from './community-dao.js';
import { createSafeElement, createSafeSVG } from './security.js';
import {
  buildKpiCard,
  captureFocusId,
  captureOpenThreads,
  commitFragment,
  ICON_PATHS,
  restoreFocusById,
} from './ui-studio-renderer.js';

/** Builds an `aria-pressed` action button without repeated option bags. */
function makeToggleBtn(id, pressed, offClass, text, dataset) {
  return createSafeElement('button', {
    id,
    className: pressed ? 'btn btn-primary btn-sm' : offClass,
    text,
    attrs: { type: 'button', 'aria-pressed': pressed ? 'true' : 'false' },
    dataset,
  });
}

/** Updates the Room CADR deficit / DIY Corsi-Rosenthal banner concisely. */
function renderCadrBanner(bannerEl, cadr) {
  if (!bannerEl) {
    return;
  }
  const title = cadr.needsCorsiBox
    ? `CADR Deficit: +${cadr.cadrDeficitM3h} m³/h Needed`
    : 'Target Room Turnover Achieved';
  const desc = cadr.needsCorsiBox
    ? 'Deploy a low-cost DIY Corsi-Rosenthal MERV-13 Box Fan (~300 m³/h CADR) to reach 5 ACH indoor smog turnover.'
    : `Purifier provides ${cadr.effectiveAch} eACH cleanly within winter smog turnover targets.`;
  bannerEl.className = cadr.needsCorsiBox ? 'status-banner is-locked' : 'status-banner is-clear';
  const frag = document.createDocumentFragment();
  frag.append(
    createSafeSVG(
      '0 0 24 24',
      cadr.needsCorsiBox ? ICON_PATHS.wind : ICON_PATHS.check,
      'icon banner-icon',
    ),
    createSafeElement('div', { className: 'banner-copy' }, [
      createSafeElement('strong', { text: title }),
      createSafeElement('p', { text: desc }),
    ]),
  );
  commitFragment(bannerEl, frag);
}

/**
 * Renders interactive room CADR presets, KPI cards, and DIY Corsi-Rosenthal guidance.
 * @param {object} refs Cached DOM element refs.
 * @param {import('./config.js').RoomCadrMetrics} cadr Computed room CADR metrics.
 * @param {string} activePresetId Active preset room ID or `'custom'`.
 * @returns {void}
 */
export function renderRoomCadrPanel(refs, cadr, activePresetId) {
  if (refs.cadrAreaVal) {
    refs.cadrAreaVal.textContent = `${cadr.areaSqm} m²`;
  }
  if (refs.cadrPurifierVal) {
    refs.cadrPurifierVal.textContent = `${cadr.purifierCadr} m³/h`;
  }
  refs.cadrAreaInput?.setAttribute('aria-valuetext', `${cadr.areaSqm} square meters`);
  refs.cadrPurifierInput?.setAttribute(
    'aria-valuetext',
    `${cadr.purifierCadr} cubic meters per hour`,
  );

  const focusId = captureFocusId(refs.cadrPresets);
  const presetFrag = document.createDocumentFragment();
  for (const preset of ROOM_PRESETS) {
    const active = preset.id === activePresetId;
    presetFrag.appendChild(
      createSafeElement('button', {
        id: `room-preset-${preset.id}`,
        className: active ? 'preset-pill is-active' : 'preset-pill',
        text: preset.label,
        attrs: { type: 'button', 'aria-pressed': active ? 'true' : 'false' },
        dataset: { roomPreset: preset.id },
      }),
    );
  }
  commitFragment(refs.cadrPresets, presetFrag, () => restoreFocusById(focusId));

  const kpiFrag = document.createDocumentFragment();
  const cleanLabel = cadr.cleanTime90Min !== null ? `${cadr.cleanTime90Min} min` : 'No Filter';
  const deficitMeta =
    cadr.cadrDeficitM3h > 0 ? `Deficit: ${cadr.cadrDeficitM3h} m³/h` : 'Winter target met';
  kpiFrag.append(
    buildKpiCard(
      `Target CADR (${cadr.targetAch} ACH)`,
      `${cadr.targetCadrM3h} m³/h`,
      `Room vol: ${cadr.volumeM3} m³`,
      'tone-impact',
    ),
    buildKpiCard('Effective ACH', `${cadr.effectiveAch} eACH`, 'Winter target: >= 4.8 eACH'),
    buildKpiCard('Est. 90% Clean Time', cleanLabel, deficitMeta),
  );
  commitFragment(refs.cadrKpis, kpiFrag);
  renderCadrBanner(refs.cadrBanner, cadr);
}

/** Builds a single neighborhood DAO discussion thread `<details>` block cleanly. */
function buildProposalThread(proposal, isOpen) {
  const list = createSafeElement('ul', { className: 'dao-notes-list' });
  for (const note of proposal.discussions) {
    list.appendChild(
      createSafeElement('li', {}, [
        createSafeElement('strong', { text: `${note.author}: ` }),
        createSafeElement('span', { text: note.text }),
      ]),
    );
  }
  const inputId = `dao-comment-${proposal.id}`;
  const form = createSafeElement(
    'form',
    { className: 'dao-comment-form', dataset: { proposalId: proposal.id } },
    [
      createSafeElement('label', {
        className: 'sr-only',
        text: `Add note for ${proposal.title}`,
        attrs: { for: inputId },
      }),
      createSafeElement('input', {
        id: inputId,
        attrs: {
          type: 'text',
          maxlength: '180',
          autocomplete: 'off',
          placeholder: 'Add neighborhood note (4–180 chars)…',
        },
      }),
      createSafeElement('button', {
        id: `dao-comment-btn-${proposal.id}`,
        className: 'btn btn-secondary btn-sm',
        text: 'Post Note',
        attrs: { type: 'submit' },
      }),
    ],
  );
  return createSafeElement(
    'details',
    {
      className: 'dao-thread',
      attrs: isOpen ? { open: true } : {},
      dataset: { threadId: proposal.id },
    },
    [
      createSafeElement('summary', {
        text: `Community Discussion (${proposal.discussions.length})`,
      }),
      list,
      form,
    ],
  );
}

/** Builds one accessible Civic Clean-Air DAO proposal card with quorum meter, votes & pledge. */
function buildProposalCard(p, daoState, isOpen) {
  const pct = Math.min(100, Math.round((p.votesFor / p.quorumTarget) * 100));
  const vote = daoState.userVotes[p.id];
  const joined = daoState.joinedIds.includes(p.id);
  const barFill = createSafeElement('div', { className: 'dao-progress-fill' });
  barFill.style.width = `${pct}%`;

  return createSafeElement('article', { className: 'dao-card' }, [
    createSafeElement('div', { className: 'dao-card-top' }, [
      createSafeElement('span', { className: 'tier-pill', text: p.category }),
      createSafeElement('span', {
        className: p.status === 'Quorum Reached' ? 'dao-status is-quorum' : 'dao-status',
        text: p.status,
      }),
    ]),
    createSafeElement('h3', { text: p.title }),
    createSafeElement('div', { className: 'dao-quorum-row' }, [
      createSafeElement('span', {
        className: 'mono',
        text: `${p.votesFor} / ${p.quorumTarget} Quorum`,
      }),
      createSafeElement('span', {
        className: 'muted-caption',
        text: `${p.weeklyCo2Kg} kg CO2 · ${p.weeklyPm25Mg} mg PM2.5/wk`,
      }),
    ]),
    createSafeElement(
      'div',
      {
        className: 'dao-progress-track',
        attrs: {
          role: 'progressbar',
          'aria-valuemin': '0',
          'aria-valuemax': String(p.quorumTarget),
          'aria-valuenow': String(p.votesFor),
          'aria-label': `${p.title} quorum`,
        },
      },
      [barFill],
    ),
    createSafeElement('div', { className: 'dao-actions' }, [
      makeToggleBtn(
        `dao-for-${p.id}`,
        vote === 'for',
        'btn btn-secondary btn-sm',
        `Vote For (${p.votesFor})`,
        { daoVote: 'for', proposalId: p.id },
      ),
      makeToggleBtn(
        `dao-against-${p.id}`,
        vote === 'against',
        'btn btn-ghost btn-sm',
        `Against (${p.votesAgainst})`,
        { daoVote: 'against', proposalId: p.id },
      ),
      makeToggleBtn(
        `dao-join-${p.id}`,
        joined,
        'btn btn-ghost btn-sm',
        joined ? `Joined (${p.participants})` : `Join Pledge (${p.participants})`,
        { daoJoin: 'true', proposalId: p.id },
      ),
    ]),
    buildProposalThread(p, isOpen),
  ]);
}

/**
 * Renders collective Civic Clean-Air DAO metrics and interactive neighborhood proposal cards.
 * @param {object} refs Cached DOM element refs.
 * @param {object} daoState Current DAO governance state.
 * @returns {void}
 */
export function renderCivicDaoHub(refs, daoState) {
  const s = computeDaoSummary(daoState);
  const stripCards = [
    ['CO2 Prevented', `${s.totalCo2Kg} kg/wk`, 'Collective mobility & burning', ''],
    ['PM2.5 Averted', `${s.totalPm25Mg} mg/wk`, 'Avoided toxic combustion', ''],
    [
      'Quorum Passed',
      `${s.quorumCount} / ${s.totalCount}`,
      'Proposals reaching quorum',
      'tone-impact',
    ],
    ['Active Citizens', `${s.totalParticipants}`, 'Participating household pledges', ''],
  ];
  const sumFrag = document.createDocumentFragment();
  for (const [label, val, meta, tone] of stripCards) {
    sumFrag.appendChild(buildKpiCard(label, val, meta, tone));
  }
  commitFragment(refs.daoSummaryStrip, sumFrag);

  const openIds = captureOpenThreads(refs.daoProposals);
  const focusId = captureFocusId(refs.daoProposals);
  const cardsFrag = document.createDocumentFragment();
  for (const proposal of daoState.proposals) {
    cardsFrag.appendChild(buildProposalCard(proposal, daoState, openIds.has(proposal.id)));
  }
  commitFragment(refs.daoProposals, cardsFrag, () => restoreFocusById(focusId));
}
