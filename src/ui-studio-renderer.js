import { createSafeElement, createSafeSVG } from './security.js';
import { BUDDY_PROFILES } from './simulator-catalog.js';

export const ICON_PATHS = Object.freeze({
  wind: [
    'M9.59 4.59A2 2 0 1 1 11 8H2',
    'M12.59 19.41A2 2 0 1 0 14 16H2',
    'M17.73 7.73A2.5 2.5 0 1 1 19.5 12H2',
  ],
  clock: ['M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z', 'M12 6v6l4 2'],
  check: ['M20 6L9 17l-5-5'],
});

/** Resolves expressive BreatheBuddy mascot variant and kid/family verdict from AQI category. */
function getBuddyProfile(categoryKey) {
  if (categoryKey === 'good') {
    return BUDDY_PROFILES.safe;
  }
  if (categoryKey === 'moderate' || categoryKey === 'sensitive') {
    return BUDDY_PROFILES.caution;
  }
  return BUDDY_PROFILES.shield;
}

/** Captures focused descendant ID inside container when focus sits inside it. */
export function captureFocusId(container) {
  if (typeof document === 'undefined' || !container?.contains(document.activeElement)) {
    return '';
  }
  return document.activeElement?.id || '';
}

/** Restores keyboard focus cleanly after fragment replacement without scrolling. */
export function restoreFocusById(id) {
  if (id && typeof document !== 'undefined') {
    document.getElementById(id)?.focus({ preventScroll: true });
  }
}

/** Collects expanded `<details data-thread-id>` IDs to keep threads open across re-renders. */
export function captureOpenThreads(container) {
  const open = new Set();
  for (const el of container?.querySelectorAll?.('details[data-thread-id]') || []) {
    if (el.open) {
      open.add(el.dataset.threadId);
    }
  }
  return open;
}

/**
 * Schedules a non-blocking DOM replacement using DocumentFragment inside requestAnimationFrame.
 * @param {HTMLElement|null} container Target DOM container.
 * @param {DocumentFragment} fragment Prepared fragment nodes.
 * @param {Function} [afterCommit] Optional callback executed right after DOM replacement.
 * @returns {void}
 */
export function commitFragment(container, fragment, afterCommit = undefined) {
  if (!container) {
    return;
  }
  const apply = () => {
    container.replaceChildren(fragment);
    afterCommit?.();
  };
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(apply);
    return;
  }
  apply();
}

/**
 * Builds a single telemetry or impact KPI metric card node.
 * @param {string} label Metric title.
 * @param {string} value Formatted reading.
 * @param {string} meta Supporting caption.
 * @param {string} [toneClass=''] Optional severity class name.
 * @returns {HTMLElement} Constructed KPI card element.
 */
export function buildKpiCard(label, value, meta, toneClass = '') {
  return createSafeElement('article', { className: `kpi-card ${toneClass}`.trim() }, [
    createSafeElement('span', { className: 'kpi-label', text: label }),
    createSafeElement('strong', { className: 'kpi-value mono', text: value }),
    createSafeElement('span', { className: 'kpi-meta', text: meta }),
  ]);
}

/**
 * Builds the elevated hero US AQI card with a fixed-height 0-500 EPA color severity gauge bar.
 * @param {import('./config.js').CurrentTelemetry} cur Current telemetry readings.
 * @returns {HTMLElement} Hero US AQI card node.
 */
export function buildPrimaryAqiCard(cur) {
  const pct = Math.min(98, Math.max(2, Math.round((Number(cur.usAqi || 0) / 500) * 100)));
  const buddy = getBuddyProfile(cur.categoryKey);
  const marker = createSafeElement('span', { className: 'aqi-gauge-marker' });
  marker.style.left = `${pct}%`;
  return createSafeElement(
    'article',
    { className: `kpi-card kpi-card--hero tone-${cur.categoryKey}` },
    [
      createSafeElement('div', { className: 'hero-aqi-top' }, [
        createSafeElement('span', { className: 'kpi-label', text: 'US AQI (EPA Scale)' }),
        createSafeElement('span', {
          className: `buddy-verdict ${buddy.cls}`,
          text: buddy.label,
        }),
      ]),
      createSafeElement('div', { className: 'hero-aqi-main' }, [
        createSafeElement('strong', {
          className: 'kpi-value kpi-value--hero mono',
          text: String(cur.usAqi),
        }),
        createSafeSVG('0 0 56 56', buddy.paths, `breathe-buddy ${buddy.cls}`),
      ]),
      createSafeElement(
        'div',
        {
          className: 'aqi-gauge',
          attrs: {
            role: 'img',
            'aria-label': `US AQI ${cur.usAqi} out of 500 (${cur.categoryLabel})`,
          },
        },
        [createSafeElement('div', { className: 'aqi-gauge-fill' }), marker],
      ),
      createSafeElement('span', {
        className: 'kpi-meta',
        text: `${cur.categoryLabel} · Live Neighborhood Air Status`,
      }),
    ],
  );
}

/**
 * Builds a grid container fragment using a card factory callback.
 * @param {Array<object>} items Array of card data entries.
 * @param {Function} builder Item-to-element factory function.
 * @param {string} gridClass Grid CSS class name.
 * @returns {DocumentFragment} Fragment holding populated grid container.
 */
function buildCardListFragment(items, builder, gridClass) {
  const frag = document.createDocumentFragment();
  const grid = createSafeElement('div', { className: gridClass });
  for (const item of items || []) {
    grid.appendChild(builder(item));
  }
  frag.appendChild(grid);
  return frag;
}

/**
 * Builds one routine phase card for the Daily Routine tab.
 * @param {object} step Routine phase item.
 * @returns {HTMLElement} Routine card element.
 */
function buildRoutineCard(step) {
  return createSafeElement('article', { className: 'routine-card' }, [
    createSafeElement('div', { className: 'routine-top' }, [
      createSafeElement('strong', { text: step.phase }),
      createSafeElement('span', { className: 'mono routine-window', text: step.window }),
    ]),
    createSafeElement('p', { className: 'routine-action', text: step.action }),
    createSafeElement('p', { className: 'routine-why', text: step.why }),
  ]);
}

/**
 * Builds one indoor air quality hack card for the Indoor Air Hacks tab.
 * @param {object} hack Indoor hack item.
 * @returns {HTMLElement} Hack card element.
 */
function buildHackCard(hack) {
  return createSafeElement('article', { className: 'hack-card' }, [
    createSafeElement('span', { className: 'tier-pill', text: hack.tier }),
    createSafeElement('h3', { text: hack.title }),
    createSafeElement('p', { text: hack.steps }),
    createSafeElement('p', { className: 'hack-impact', text: hack.impact }),
  ]);
}

/**
 * Builds one impact breakdown card for the Impact Breakdown tab.
 * @param {object} row Impact breakdown item.
 * @returns {HTMLElement} Breakdown card element.
 */
function buildImpactCard(row) {
  return createSafeElement('article', { className: 'hack-card' }, [
    createSafeElement('h3', { text: row.habit }),
    createSafeElement('p', { text: row.directImpact }),
    createSafeElement('p', { className: 'hack-impact', text: row.familyBenefit }),
  ]);
}

/**
 * Builds the WhatsApp family bulletin preview and copy button fragment.
 * @param {string} summary Formatted bulletin summary string.
 * @returns {DocumentFragment} WhatsApp panel fragment.
 */
function buildWhatsappFragment(summary) {
  const frag = document.createDocumentFragment();
  frag.append(
    createSafeElement('pre', { className: 'whatsapp-preview', id: 'whatsapp-text', text: summary }),
    createSafeElement('div', { className: 'whatsapp-actions' }, [
      createSafeElement(
        'button',
        { className: 'btn btn-secondary', id: 'copy-whatsapp-btn', attrs: { type: 'button' } },
        [createSafeSVG('0 0 24 24', ICON_PATHS.check, 'icon'), ' Copy WhatsApp Bulletin'],
      ),
      createSafeElement('p', {
        className: 'muted-caption',
        text: 'Plain-text alert ready to share with family or school parent groups.',
      }),
    ]),
  );
  return frag;
}

/**
 * Renders the 4 Gemini Synthesis Studio tab panels safely using DocumentFragment.
 * @param {object} refs Tab panel and status badge DOM elements.
 * @param {object} advisory Structured advisory payload from `ai.js`.
 * @returns {void}
 */
export function renderAdvisoryStudio(refs, advisory) {
  if (refs.statusBadge) {
    refs.statusBadge.textContent = advisory.isLiveAi
      ? `Live AI: ${advisory.modelUsed}`
      : 'Deterministic Baseline (Server Proxy or Optional Key Ready)';
    refs.statusBadge.className = advisory.isLiveAi ? 'ai-badge is-live' : 'ai-badge is-fallback';
  }
  if (refs.statusNote) {
    refs.statusNote.textContent = advisory.statusNote;
  }
  const routineFrag = document.createDocumentFragment();
  routineFrag.append(
    createSafeElement('h3', { className: 'studio-headline', text: advisory.headline }),
    buildCardListFragment(advisory.routineTimeline, buildRoutineCard, 'timeline-cards'),
  );
  commitFragment(refs.routinePanel, routineFrag);
  commitFragment(
    refs.hacksPanel,
    buildCardListFragment(advisory.indoorHacks, buildHackCard, 'hacks-grid'),
  );
  commitFragment(
    refs.impactPanel,
    buildCardListFragment(
      advisory.sustainableImpactBreakdown,
      buildImpactCard,
      'impact-breakdown-list',
    ),
  );
  commitFragment(refs.whatsappPanel, buildWhatsappFragment(advisory.whatsappSummary));
}

/**
 * Renders real-time direct choice impact banner and health explanations.
 * @param {HTMLElement|null} bannerEl Impact metrics banner container.
 * @param {HTMLElement|null} notesEl Health explanation list container.
 * @param {import('./config.js').ImpactMetrics} impact Deterministic impact simulation result.
 * @returns {void}
 */
export function renderImpactResults(bannerEl, notesEl, impact) {
  const bannerFrag = document.createDocumentFragment();
  bannerFrag.append(
    buildKpiCard(
      'Est. Indoor PM2.5',
      `${impact.indoorPm25Before} -> ${impact.indoorPm25After} µg/m³`,
      `-${impact.indoorReductionPct}% indoor burden`,
      'tone-impact',
    ),
    buildKpiCard(
      'Daily Lung Dose Saved',
      `${impact.dailyLungExposureSavedUg} µg/day`,
      `${impact.cigaretteEquivalentsAvoided} cig-eq avoided (22 µg/m³ = 1 cig)`,
      'tone-impact',
    ),
    buildKpiCard(
      'Weekly Emissions Prevented',
      `${impact.weeklyCo2SavedKg} kg CO2`,
      `${impact.weeklyPm25SavedMg} mg tailpipe/cooking PM2.5 prevented`,
      'tone-impact',
    ),
  );
  commitFragment(bannerEl, bannerFrag);
  const notesFrag = document.createDocumentFragment();
  for (const note of impact.directHealthExplanation) {
    notesFrag.appendChild(createSafeElement('li', { text: note }));
  }
  commitFragment(notesEl, notesFrag);
}
