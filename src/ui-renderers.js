import { PRESET_CITIES, SIMULATOR_CHOICES } from './constants.js';
import { createSafeElement, createSafeSVG } from './security.js';

const ICON_PATHS = Object.freeze({
  wind: ['M9.59 4.59A2 2 0 1 1 11 8H2', 'M12.59 19.41A2 2 0 1 0 14 16H2', 'M17.73 7.73A2.5 2.5 0 1 1 19.5 12H2'],
  clock: ['M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z', 'M12 6v6l4 2'],
  check: ['M20 6L9 17l-5-5'],
});

/**
 * Schedules a DOM replacement using DocumentFragment inside requestAnimationFrame.
 * @param {HTMLElement|null} container Target DOM container.
 * @param {DocumentFragment} fragment Prepared fragment.
 * @returns {void}
 */
function commitFragment(container, fragment) {
  if (!container) { return; }
  const apply = () => container.replaceChildren(fragment);
  if (typeof requestAnimationFrame === 'function') { requestAnimationFrame(apply); } else { apply(); }
}

/**
 * Builds a single telemetry KPI metric card node.
 * @param {string} label Metric title.
 * @param {string} value Formatted metric reading.
 * @param {string} meta Supporting caption.
 * @param {string} [toneClass=''] Optional severity class.
 * @returns {HTMLElement} KPI card node.
 */
function buildKpiCard(label, value, meta, toneClass = '') {
  return createSafeElement('article', { className: `kpi-card ${toneClass}`.trim() }, [
    createSafeElement('span', { className: 'kpi-label', text: label }),
    createSafeElement('strong', { className: 'kpi-value mono', text: value }),
    createSafeElement('span', { className: 'kpi-meta', text: meta }),
  ]);
}

/**
 * Updates an atmospheric status banner element safely using SVG icon + copy nodes.
 * @param {HTMLElement|null} el Target banner container.
 * @param {string} className CSS class string.
 * @param {Array<string>} iconPaths SVG path commands.
 * @param {string} heading Bold summary heading.
 * @param {string} body Detail text.
 * @returns {void}
 */
function updateStatusBanner(el, className, iconPaths, heading, body) {
  if (!el) { return; }
  el.className = className;
  el.replaceChildren(
    createSafeSVG('0 0 24 24', iconPaths, 'icon'),
    createSafeElement('div', { className: 'banner-copy' }, [createSafeElement('strong', { text: heading }), createSafeElement('p', { text: body })]),
  );
}

/**
 * Renders quick-select winter-smog preset city buttons.
 * @param {HTMLElement|null} container Preset cities container.
 * @param {string} activeCityName Currently active city name.
 * @returns {void}
 */
export function renderPresetCities(container, activeCityName) {
  const fragment = document.createDocumentFragment();
  const activeLower = String(activeCityName || '').toLowerCase();
  for (const city of PRESET_CITIES) {
    const isActive = city.name.toLowerCase() === activeLower;
    fragment.appendChild(createSafeElement('button', {
      className: isActive ? 'preset-pill is-active' : 'preset-pill', text: city.name,
      attrs: { type: 'button', 'aria-pressed': isActive ? 'true' : 'false' }, dataset: { cityId: city.id },
    }));
  }
  commitFragment(container, fragment);
}

/**
 * Renders live geocoding autocomplete city suggestions safely.
 * @param {HTMLElement|null} container Suggestions `<ul>` container.
 * @param {Array<object>} cities Matched city entries.
 * @returns {void}
 */
export function renderCitySuggestions(container, cities, showEmpty = false) {
  const fragment = document.createDocumentFragment();
  for (let i = 0; i < cities.length; i += 1) {
    const city = cities[i];
    const subtitle = [city.admin1, city.country].filter(Boolean).join(', ');
    fragment.appendChild(createSafeElement('li', {}, [
      createSafeElement('button', { className: 'suggestion-btn', attrs: { type: 'button', role: 'option' }, dataset: { suggestionIndex: String(i) } }, [
        createSafeElement('span', { className: 'suggestion-name', text: city.name }),
        createSafeElement('span', { className: 'suggestion-meta', text: subtitle }),
      ]),
    ]));
  }
  if (cities.length === 0 && showEmpty) {
    fragment.appendChild(createSafeElement('li', { className: 'suggestion-empty', text: 'No matching cities found. Try another spelling or select a preset city.' }));
  }
  if (container) { container.hidden = cities.length === 0 && !showEmpty; }
  commitFragment(container, fragment);
}

/**
 * Renders live atmospheric telemetry KPIs, inversion banner, and safe window card.
 * @param {object} refs Cached telemetry DOM elements.
 * @param {object} analysis Verified atmospheric analysis object.
 * @returns {void}
 */
export function renderAtmosphericTelemetry(refs, analysis) {
  const cur = analysis.current;
  const win = analysis.bestWindow;
  if (refs.cityHeading) {
    const region = [analysis.city.admin1, analysis.city.country].filter(Boolean).join(', ');
    refs.cityHeading.textContent = region ? `${analysis.city.name} — ${region}` : analysis.city.name;
  }
  if (refs.updatedBadge) {
    const blhTag = analysis.pblSource === 'open-meteo-blh' ? 'Open-Meteo BLH' : 'Modeled BLH Fallback';
    refs.updatedBadge.textContent = `${cur.tempC}°C · ${cur.humidityPct}% RH · ${blhTag}`;
  }
  const kpiFragment = document.createDocumentFragment();
  kpiFragment.append(
    buildKpiCard('US AQI', String(cur.usAqi), cur.categoryLabel, `tone-${cur.categoryKey}`),
    buildKpiCard('India NAQI', String(cur.indiaNaqi), 'CPCB PM2.5 Scale'),
    buildKpiCard('PM2.5', `${cur.pm25} µg/m³`, `PM10: ${cur.pm10} · NO2: ${cur.no2}`),
    buildKpiCard('PBL Ceiling', `${cur.pblHeightM} m`, 'Mixing Layer Height'),
    buildKpiCard('Wind Speed', `${cur.windSpeedMs} m/s`, `${cur.windSpeedKmh} km/h at 10m`),
    buildKpiCard('Ventilation Coeff', `${cur.ventilationCoeff} m²/s`, cur.inversionLocked ? 'Stagnant (<6000)' : 'Dispersing'),
  );
  commitFragment(refs.kpisContainer, kpiFragment);
  updateStatusBanner(refs.inversionBanner, cur.inversionLocked ? 'status-banner is-locked' : 'status-banner is-clear', ICON_PATHS.wind, cur.inversionStatusLabel, cur.categoryAdvice);
  const winTitle = win.isWindowSafe ? `Best Safe Ventilation Window: ${win.startLabel} – ${win.endLabel}` : `Least-Stagnant Window (Filter On): ${win.startLabel} – ${win.endLabel}`;
  updateStatusBanner(refs.safeWindowCard, 'status-banner is-window', ICON_PATHS.clock, winTitle, `${win.reason} Avg VC ${win.avgVc} m²/s · Avg AQI ${win.avgUsAqi}.`);
}

/**
 * Computes maximum AQI value across the hourly series for bar height scaling.
 * @param {Array<object>} hours Enriched hourly points.
 * @returns {number} Scale peak (>= 150).
 */
function findPeakTimelineAqi(hours) {
  let maxAqi = 150;
  for (const h of hours) {
    if (h.usAqi > maxAqi) { maxAqi = h.usAqi; }
  }
  return maxAqi;
}

/**
 * Renders the accessible 24-hour CSS bar timeline for AQI and dispersion windows.
 * @param {HTMLElement|null} timelineEl Timeline container.
 * @param {HTMLElement|null} summaryEl Accessible text summary element.
 * @param {object} analysis Verified atmospheric analysis object.
 * @returns {void}
 */
export function renderHourlyTimeline(timelineEl, summaryEl, analysis) {
  const fragment = document.createDocumentFragment();
  const hours = analysis.hourly || [];
  if (hours.length === 0) {
    fragment.appendChild(createSafeElement('p', { className: 'timeline-empty', text: 'Hourly dispersion forecast unavailable for this station.' }));
    commitFragment(timelineEl, fragment);
    if (summaryEl) { summaryEl.textContent = 'Hourly forecast unavailable.'; }
    return;
  }
  const maxAqi = findPeakTimelineAqi(hours);
  const winStart = analysis.bestWindow.startIndex;
  const winEnd = analysis.bestWindow.endIndex;
  for (let i = 0; i < hours.length; i += 1) {
    const h = hours[i];
    const bar = createSafeElement('div', { className: `hour-bar-fill tone-${h.categoryKey}` });
    const scale = Math.max(0.12, Math.min(1, h.usAqi / maxAqi));
    bar.style.transform = `scaleY(${scale.toFixed(3)})`;
    fragment.appendChild(createSafeElement('div', {
      className: i === winStart || i === winEnd ? 'hour-slot is-best-window' : 'hour-slot',
      attrs: { tabindex: '0', 'aria-label': `${h.label}: US AQI ${h.usAqi}, PM2.5 ${h.pm25} µg/m³, VC ${h.ventilationCoeff} m²/s` },
    }, [
      createSafeElement('span', { className: 'hour-aqi mono', text: String(h.usAqi) }),
      createSafeElement('div', { className: 'hour-bar-track' }, [bar]),
      createSafeElement('span', { className: 'hour-label mono', text: h.label.slice(0, 2) }),
    ]));
  }
  commitFragment(timelineEl, fragment);
  if (summaryEl) { summaryEl.textContent = `Highlighted green slots mark the peak 2h dispersion block (${analysis.bestWindow.startLabel}–${analysis.bestWindow.endLabel}).`; }
}

/**
 * Renders checkable lifestyle impact simulator options without per-item listeners.
 * @param {HTMLElement|null} container Choices container.
 * @param {Set<string>} selectedSet Active simulator choice IDs.
 * @returns {void}
 */
export function renderSimulatorChoices(container, selectedSet) {
  const fragment = document.createDocumentFragment();
  for (const choice of SIMULATOR_CHOICES) {
    const checked = selectedSet.has(choice.id);
    const inputId = `choice-${choice.id}`;
    const checkbox = createSafeElement('input', { className: 'choice-checkbox', id: inputId, attrs: { type: 'checkbox', checked }, dataset: { choiceId: choice.id } });
    fragment.appendChild(createSafeElement('label', { className: checked ? 'choice-card is-checked' : 'choice-card', attrs: { for: inputId } }, [
      checkbox,
      createSafeElement('div', { className: 'choice-body' }, [
        createSafeElement('div', { className: 'choice-head' }, [createSafeElement('strong', { text: choice.title }), createSafeElement('span', { className: 'tier-pill', text: choice.tier === 'free' ? 'Free ₹0' : 'Low-Cost DIY' })]),
        createSafeElement('p', { text: choice.summary }),
      ]),
    ]));
  }
  commitFragment(container, fragment);
}

/**
 * Renders real-time direct choice impact banner and health explanations.
 * @param {HTMLElement|null} bannerEl Impact metrics container.
 * @param {HTMLElement|null} notesEl Health explanation list container.
 * @param {object} impact Deterministic impact simulation result.
 * @returns {void}
 */
export function renderImpactResults(bannerEl, notesEl, impact) {
  const bannerFrag = document.createDocumentFragment();
  bannerFrag.append(
    buildKpiCard('Est. Indoor PM2.5', `${impact.indoorPm25Before} -> ${impact.indoorPm25After} µg/m³`, `-${impact.indoorReductionPct}% indoor burden`, 'tone-impact'),
    buildKpiCard('Daily Lung Dose Saved', `${impact.dailyLungExposureSavedUg} µg/day`, `${impact.cigaretteEquivalentsAvoided} cig-eq avoided (22 µg/m³ = 1 cig)`, 'tone-impact'),
    buildKpiCard('Weekly Emissions Prevented', `${impact.weeklyCo2SavedKg} kg CO2`, `${impact.weeklyPm25SavedMg} mg tailpipe/cooking PM2.5 prevented`, 'tone-impact'),
  );
  commitFragment(bannerEl, bannerFrag);
  const notesFrag = document.createDocumentFragment();
  for (const note of impact.directHealthExplanation) { notesFrag.appendChild(createSafeElement('li', { text: note })); }
  commitFragment(notesEl, notesFrag);
}

/**
 * Builds a grid of uniform advisory cards from an array of structured entries.
 * @param {Array<object>} items Advisory card data items.
 * @param {Function} builder Function mapping item -> card HTMLElement.
 * @param {string} gridClass CSS grid class name.
 * @returns {DocumentFragment} Prepared fragment.
 */
function buildCardListFragment(items, builder, gridClass) {
  const frag = document.createDocumentFragment();
  const grid = createSafeElement('div', { className: gridClass });
  for (const item of items || []) { grid.appendChild(builder(item)); }
  frag.appendChild(grid);
  return frag;
}

/**
 * Renders the 4 Gemini Synthesis Studio tab panels safely using DocumentFragment.
 * @param {object} refs Tab panel and badge DOM elements.
 * @param {object} advisory Structured advisory from `ai.js`.
 * @returns {void}
 */
export function renderAdvisoryStudio(refs, advisory) {
  if (refs.statusBadge) {
    refs.statusBadge.textContent = advisory.isLiveAi ? `Live AI: ${advisory.modelUsed}` : 'Deterministic Baseline (Add Gemini Key for Live AI)';
    refs.statusBadge.className = advisory.isLiveAi ? 'ai-badge is-live' : 'ai-badge is-fallback';
  }
  if (refs.statusNote) { refs.statusNote.textContent = advisory.statusNote; }
  const routineFrag = document.createDocumentFragment();
  routineFrag.append(
    createSafeElement('h3', { className: 'studio-headline', text: advisory.headline }),
    buildCardListFragment(advisory.routineTimeline, (s) => createSafeElement('article', { className: 'routine-card' }, [
      createSafeElement('div', { className: 'routine-top' }, [createSafeElement('strong', { text: s.phase }), createSafeElement('span', { className: 'mono routine-window', text: s.window })]),
      createSafeElement('p', { className: 'routine-action', text: s.action }),
      createSafeElement('p', { className: 'routine-why', text: s.why }),
    ]), 'timeline-cards'),
  );
  commitFragment(refs.routinePanel, routineFrag);
  commitFragment(refs.hacksPanel, buildCardListFragment(advisory.indoorHacks, (h) => createSafeElement('article', { className: 'hack-card' }, [
    createSafeElement('span', { className: 'tier-pill', text: h.tier }), createSafeElement('h4', { text: h.title }),
    createSafeElement('p', { text: h.steps }), createSafeElement('p', { className: 'hack-impact', text: h.impact }),
  ]), 'hacks-grid'));
  commitFragment(refs.impactPanel, buildCardListFragment(advisory.sustainableImpactBreakdown, (r) => createSafeElement('article', { className: 'hack-card' }, [
    createSafeElement('h4', { text: r.habit }), createSafeElement('p', { text: r.directImpact }), createSafeElement('p', { className: 'hack-impact', text: r.familyBenefit }),
  ]), 'impact-breakdown-list'));
  const waFrag = document.createDocumentFragment();
  waFrag.append(
    createSafeElement('pre', { className: 'whatsapp-preview', id: 'whatsapp-text', text: advisory.whatsappSummary }),
    createSafeElement('div', { className: 'whatsapp-actions' }, [
      createSafeElement('button', { className: 'btn btn-secondary', id: 'copy-whatsapp-btn', attrs: { type: 'button' } }, [createSafeSVG('0 0 24 24', ICON_PATHS.check, 'icon'), ' Copy WhatsApp Bulletin']),
      createSafeElement('p', { className: 'muted-caption', text: 'Plain-text alert ready to share with family or school parent groups.' }),
    ]),
  );
  commitFragment(refs.whatsappPanel, waFrag);
}
