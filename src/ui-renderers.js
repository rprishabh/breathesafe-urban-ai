import { PRESET_CITIES, SIMULATOR_CHOICES } from './constants.js';
import { createSafeElement, createSafeSVG } from './security.js';
import {
  buildKpiCard,
  commitFragment,
  ICON_PATHS,
  renderAdvisoryStudio,
} from './ui-studio-renderer.js';

export { renderAdvisoryStudio };

/**
 * Updates an atmospheric status banner element safely using SVG icon and copy nodes.
 * @param {HTMLElement|null} el Target banner element.
 * @param {string} className CSS class string.
 * @param {Array<string>} iconPaths SVG path definitions.
 * @param {string} heading Bold summary heading.
 * @param {string} body Descriptive guidance text.
 * @returns {void}
 */
function updateStatusBanner(el, className, iconPaths, heading, body) {
  if (!el) {
    return;
  }
  el.className = className;
  el.replaceChildren(
    createSafeSVG('0 0 24 24', iconPaths, 'icon'),
    createSafeElement('div', { className: 'banner-copy' }, [
      createSafeElement('strong', { text: heading }),
      createSafeElement('p', { text: body }),
    ]),
  );
}

/**
 * Renders quick-select winter-smog preset city pill buttons.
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
      className: isActive ? 'preset-pill is-active' : 'preset-pill',
      text: city.name,
      attrs: { type: 'button', 'aria-pressed': isActive ? 'true' : 'false' },
      dataset: { cityId: city.id },
    }));
  }
  commitFragment(container, fragment);
}

/**
 * Renders live geocoding autocomplete city suggestions safely with combobox ARIA state.
 * @param {HTMLElement|null} container Suggestions `<ul>` container.
 * @param {Array<import('./config.js').CityLocation>} cities Matched city entries.
 * @param {boolean} [showEmpty=false] Show empty-results hint when user submitted query.
 * @param {HTMLInputElement|null} [inputEl=null] Associated search input for `aria-expanded`.
 * @returns {void}
 */
export function renderCitySuggestions(container, cities, showEmpty = false, inputEl = null) {
  const fragment = document.createDocumentFragment();
  for (let i = 0; i < cities.length; i += 1) {
    const city = cities[i];
    const subtitle = [city.admin1, city.country].filter(Boolean).join(', ');
    fragment.appendChild(createSafeElement('li', { attrs: { role: 'none' } }, [
      createSafeElement('button', {
        id: `city-option-${i}`,
        className: 'suggestion-btn',
        attrs: { type: 'button', role: 'option', 'aria-selected': 'false' },
        dataset: { suggestionIndex: String(i) },
      }, [
        createSafeElement('span', { className: 'suggestion-name', text: city.name }),
        createSafeElement('span', { className: 'suggestion-meta', text: subtitle }),
      ]),
    ]));
  }
  if (cities.length === 0 && showEmpty) {
    fragment.appendChild(createSafeElement('li', {
      className: 'suggestion-empty',
      attrs: { role: 'none' },
      text: 'No matching cities found. Try another spelling or select a preset city.',
    }));
  }
  const isHidden = cities.length === 0 && !showEmpty;
  if (container) {
    container.hidden = isHidden;
    container.replaceChildren(fragment);
  }
  if (inputEl) {
    inputEl.setAttribute('aria-expanded', isHidden ? 'false' : 'true');
    inputEl.removeAttribute('aria-activedescendant');
  }
}

/**
 * Renders live atmospheric telemetry KPIs, inversion banner, and safe window card.
 * @param {object} refs Cached telemetry DOM elements.
 * @param {import('./config.js').AtmosphericAnalysis} analysis Verified atmospheric analysis object.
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
  const invClass = cur.inversionLocked ? 'status-banner is-locked' : 'status-banner is-clear';
  updateStatusBanner(refs.inversionBanner, invClass, ICON_PATHS.wind, cur.inversionStatusLabel, cur.categoryAdvice);
  const winPrefix = win.isWindowSafe ? 'Best Safe Ventilation Window' : 'Least-Stagnant Window (Filter On)';
  const winTitle = `${winPrefix}: ${win.startLabel} – ${win.endLabel}`;
  updateStatusBanner(refs.safeWindowCard, 'status-banner is-window', ICON_PATHS.clock, winTitle, `${win.reason} Avg VC ${win.avgVc} m²/s · Avg AQI ${win.avgUsAqi}.`);
}

/**
 * Computes maximum AQI value across the hourly series for bar height scaling.
 * @param {Array<object>} hours Enriched hourly points.
 * @returns {number} Scale peak (`>= 150`).
 */
function findPeakTimelineAqi(hours) {
  let maxAqi = 150;
  for (const h of hours) {
    if (h.usAqi > maxAqi) {
      maxAqi = h.usAqi;
    }
  }
  return maxAqi;
}

/**
 * Renders the accessible 24-hour CSS bar timeline for AQI and dispersion windows.
 * @param {HTMLElement|null} timelineEl Timeline container.
 * @param {HTMLElement|null} summaryEl Accessible summary caption element.
 * @param {import('./config.js').AtmosphericAnalysis} analysis Verified atmospheric analysis.
 * @returns {void}
 */
export function renderHourlyTimeline(timelineEl, summaryEl, analysis) {
  const fragment = document.createDocumentFragment();
  const hours = analysis.hourly || [];
  if (hours.length === 0) {
    fragment.appendChild(createSafeElement('p', { className: 'timeline-empty', text: 'Hourly dispersion forecast unavailable for this station.' }));
    commitFragment(timelineEl, fragment);
    if (summaryEl) {
      summaryEl.textContent = 'Hourly forecast unavailable.';
    }
    return;
  }
  const maxAqi = findPeakTimelineAqi(hours);
  const { startIndex, endIndex, startLabel, endLabel } = analysis.bestWindow;
  for (let i = 0; i < hours.length; i += 1) {
    const h = hours[i];
    const bar = createSafeElement('div', { className: `hour-bar-fill tone-${h.categoryKey}` });
    bar.style.transform = `scaleY(${Math.max(0.12, Math.min(1, h.usAqi / maxAqi)).toFixed(3)})`;
    fragment.appendChild(createSafeElement('div', {
      className: i === startIndex || i === endIndex ? 'hour-slot is-best-window' : 'hour-slot',
      attrs: { tabindex: '0', 'aria-label': `${h.label}: US AQI ${h.usAqi}, PM2.5 ${h.pm25} µg/m³, VC ${h.ventilationCoeff} m²/s` },
    }, [
      createSafeElement('span', { className: 'hour-aqi mono', text: String(h.usAqi) }),
      createSafeElement('div', { className: 'hour-bar-track' }, [bar]),
      createSafeElement('span', { className: 'hour-label mono', text: h.label.slice(0, 2) }),
    ]));
  }
  commitFragment(timelineEl, fragment);
  if (summaryEl) {
    summaryEl.textContent = `Highlighted green slots mark the peak 2h dispersion block (${startLabel}–${endLabel}).`;
  }
}

/**
 * Renders checkable lifestyle impact simulator choices using O(1) parent delegation.
 * @param {HTMLElement|null} container Choices container element.
 * @param {Set<string>} selectedSet Active simulator choice IDs.
 * @returns {void}
 */
export function renderSimulatorChoices(container, selectedSet) {
  const fragment = document.createDocumentFragment();
  for (const choice of SIMULATOR_CHOICES) {
    const checked = selectedSet.has(choice.id);
    const inputId = `choice-${choice.id}`;
    const checkbox = createSafeElement('input', {
      className: 'choice-checkbox',
      id: inputId,
      attrs: { type: 'checkbox', checked },
      dataset: { choiceId: choice.id },
    });
    fragment.appendChild(createSafeElement('label', {
      className: checked ? 'choice-card is-checked' : 'choice-card',
      attrs: { for: inputId },
    }, [
      checkbox,
      createSafeElement('div', { className: 'choice-body' }, [
        createSafeElement('div', { className: 'choice-head' }, [
          createSafeElement('strong', { text: choice.title }),
          createSafeElement('span', { className: 'tier-pill', text: choice.tier === 'free' ? 'Free ₹0' : 'Low-Cost DIY' }),
        ]),
        createSafeElement('p', { text: choice.summary }),
      ]),
    ]));
  }
  commitFragment(container, fragment);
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
    buildKpiCard('Est. Indoor PM2.5', `${impact.indoorPm25Before} -> ${impact.indoorPm25After} µg/m³`, `-${impact.indoorReductionPct}% indoor burden`, 'tone-impact'),
    buildKpiCard('Daily Lung Dose Saved', `${impact.dailyLungExposureSavedUg} µg/day`, `${impact.cigaretteEquivalentsAvoided} cig-eq avoided (22 µg/m³ = 1 cig)`, 'tone-impact'),
    buildKpiCard('Weekly Emissions Prevented', `${impact.weeklyCo2SavedKg} kg CO2`, `${impact.weeklyPm25SavedMg} mg tailpipe/cooking PM2.5 prevented`, 'tone-impact'),
  );
  commitFragment(bannerEl, bannerFrag);
  const notesFrag = document.createDocumentFragment();
  for (const note of impact.directHealthExplanation) {
    notesFrag.appendChild(createSafeElement('li', { text: note }));
  }
  commitFragment(notesEl, notesFrag);
}
