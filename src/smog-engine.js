import { SMOG_THRESHOLDS } from './config.js';
import {
  AQI_CATEGORIES,
  INDIA_NAQI_PM25_BREAKPOINTS,
  INVERSION_THRESHOLDS,
  US_AQI_PM25_BREAKPOINTS,
} from './constants.js';

/**
 * Returns a finite non-negative rounded number cleanly.
 * @param {*} raw Candidate numeric input.
 * @param {number} [decimals=1] Decimal places (`0` or `1`).
 * @returns {number} Clamped rounded value.
 */
function nonNeg(raw, decimals = 1) {
  const n = Math.max(0, Number(raw) || 0);
  return decimals === 0 ? Math.round(n) : Math.round(n * 10) / 10;
}

/**
 * Computes linear-interpolated AQI from pollutant concentration and breakpoint bands.
 * @param {number} concentration Pollutant concentration (`µg/m³`).
 * @param {ReadonlyArray<object>} breakpoints Ordered AQI breakpoint bands.
 * @returns {number} Integer AQI score clamped to `0..500`.
 */
export function computeBreakpointAqi(concentration, breakpoints) {
  const value = Math.max(0, Number(concentration) || 0);
  if (value === 0) {
    return 0;
  }
  for (const band of breakpoints) {
    if (value <= band.cHigh) {
      const clamped = Math.max(band.cLow, value);
      return Math.round(
        ((clamped - band.cLow) / (band.cHigh - band.cLow)) * (band.iHigh - band.iLow) + band.iLow,
      );
    }
  }
  return SMOG_THRESHOLDS.maxAqi;
}

/**
 * Computes US EPA PM2.5 AQI deterministically.
 * @param {number} pm25 Fine particulate concentration (`µg/m³`).
 * @returns {number} US EPA AQI (`0..500`).
 */
export function calculateUsAqiFromPm25(pm25) {
  return computeBreakpointAqi(pm25, US_AQI_PM25_BREAKPOINTS);
}

/**
 * Computes India CPCB National AQI (NAQI) from PM2.5 concentration.
 * @param {number} pm25 Fine particulate concentration (`µg/m³`).
 * @returns {number} India CPCB NAQI (`0..500`).
 */
export function calculateIndiaNaqiFromPm25(pm25) {
  return computeBreakpointAqi(pm25, INDIA_NAQI_PM25_BREAKPOINTS);
}

/**
 * Resolves the AQI severity category metadata for a numeric AQI score.
 * @param {number} aqi Numeric US AQI score.
 * @returns {{max: number, key: string, label: string, advice: string}} Category record.
 */
export function getAqiCategory(aqi) {
  const score = Math.max(0, Number(aqi) || 0);
  for (const cat of AQI_CATEGORIES) {
    if (score <= cat.max) {
      return cat;
    }
  }
  return AQI_CATEGORIES[AQI_CATEGORIES.length - 1];
}

/**
 * Computes Atmospheric Ventilation Coefficient (`VC = PBL_height_m * wind_speed_m_s`).
 * @param {number} pblHeightM Planetary Boundary Layer height in meters.
 * @param {number} windSpeedMs Horizontal 10m wind speed in m/s.
 * @returns {number} Ventilation coefficient in `m²/s`.
 */
export function computeVentilationCoefficient(pblHeightM, windSpeedMs) {
  const safePbl = Math.max(0, Number(pblHeightM) || 0);
  const safeWind = Math.max(0, Number(windSpeedMs) || 0);
  return Math.round(safePbl * safeWind);
}

/**
 * Detects Winter Temperature Inversion Lock when PBL < 400m or VC < 6000 m²/s.
 * @param {number} pblHeightM Planetary Boundary Layer height in meters.
 * @param {number} ventilationCoeff Atmospheric ventilation coefficient (`m²/s`).
 * @returns {boolean} True if winter inversion trap is active.
 */
export function isInversionLocked(pblHeightM, ventilationCoeff) {
  return (
    pblHeightM < INVERSION_THRESHOLDS.minPblMeters ||
    ventilationCoeff < INVERSION_THRESHOLDS.minVentilationCoeff
  );
}

/**
 * Enriches hourly raw records with VC, inversion lock status, and severity categories.
 * @param {Array<object>} hourly Normalized hourly weather and AQI records.
 * @returns {Array<object>} Enriched hourly dispersion series.
 */
export function enrichHourlyDispersion(hourly) {
  const enriched = [];
  for (const item of Array.isArray(hourly) ? hourly : []) {
    const pm25 = nonNeg(item.pm25);
    const usAqi =
      item.usAqi > 0
        ? Math.min(SMOG_THRESHOLDS.maxAqi, Math.round(item.usAqi))
        : calculateUsAqiFromPm25(pm25);
    const pblHeightM = Math.max(
      SMOG_THRESHOLDS.minPblMeters,
      Math.round(Number(item.pblHeightM) || INVERSION_THRESHOLDS.defaultFallbackPblMeters),
    );
    const windSpeedMs = nonNeg(item.windSpeedMs);
    const ventilationCoeff = computeVentilationCoefficient(pblHeightM, windSpeedMs);
    const category = getAqiCategory(usAqi);
    enriched.push({
      ...item,
      pm25,
      usAqi,
      indiaNaqi: calculateIndiaNaqiFromPm25(pm25),
      pblHeightM,
      windSpeedMs,
      ventilationCoeff,
      inversionLocked: isInversionLocked(pblHeightM, ventilationCoeff),
      categoryKey: category.key,
      categoryLabel: category.label,
    });
  }
  return enriched;
}

/**
 * Scores a contiguous 2-hour block for safe ventilation dispersion quality.
 * @param {object} first First hour record.
 * @param {object} second Second hour record.
 * @returns {number} Dispersion quality score (higher is better).
 */
function scoreTwoHourBlock(first, second) {
  const avgVc = (first.ventilationCoeff + second.ventilationCoeff) / 2;
  const avgPm25 = (first.pm25 + second.pm25) / 2;
  const lockedPenalty = SMOG_THRESHOLDS.inversionScorePenalty;
  const penalty =
    (first.inversionLocked ? lockedPenalty : 0) + (second.inversionLocked ? lockedPenalty : 0);
  return avgVc - avgPm25 * SMOG_THRESHOLDS.pmWindowWeight - penalty;
}

/**
 * Formats the selected 2-hour ventilation block metadata cleanly.
 * @param {Array<object>} hours Enriched hourly series.
 * @param {number} bestStart Start index of optimal 2-hour block.
 * @returns {import('./config.js').VentilationWindow} Window descriptor.
 */
function formatWindowBlock(hours, bestStart) {
  const first = hours[bestStart];
  const second = hours[bestStart + 1] || first;
  const avgVc = Math.round((first.ventilationCoeff + second.ventilationCoeff) / 2);
  const avgPm25 = nonNeg((first.pm25 + second.pm25) / 2);
  const avgUsAqi = Math.round((first.usAqi + second.usAqi) / 2);
  const isCleanPm25 = avgPm25 <= SMOG_THRESHOLDS.cleanWindowPm25Max;
  const unblocked =
    !first.inversionLocked &&
    !second.inversionLocked &&
    avgUsAqi <= SMOG_THRESHOLDS.safeWindowAqiMax;
  const isWindowSafe = unblocked || (isCleanPm25 && avgUsAqi <= SMOG_THRESHOLDS.cleanWindowAqiMax);

  let reason = `Peak boundary-layer mixing (${avgVc} m²/s) lowers smog stagnation.`;
  if (isCleanPm25) {
    reason = `Low particulate load (${avgPm25} µg/m³ PM2.5): clean ambient air — safe for full natural cross-ventilation.`;
  } else if (!isWindowSafe) {
    reason = `Best relative mixing window (${avgVc} m²/s), though ambient PM2.5 remains elevated (${avgPm25} µg/m³); limit opening to 10-15 min with filtration active.`;
  }

  return {
    startIndex: bestStart,
    endIndex: Math.min(hours.length - 1, bestStart + 1),
    startLabel: first.label,
    endLabel: second.label,
    avgVc,
    avgPm25,
    avgUsAqi,
    isWindowSafe,
    reason,
  };
}

/**
 * Finds the highest-dispersion contiguous 2-hour ventilation window over the next 24h.
 * @param {Array<object>} enrichedHourly Enriched hourly dispersion records.
 * @returns {import('./config.js').VentilationWindow} Best 2-hour window descriptor.
 */
export function findBestVentilationWindow(enrichedHourly) {
  if (!Array.isArray(enrichedHourly) || enrichedHourly.length === 0) {
    return {
      startIndex: 0,
      endIndex: 0,
      startLabel: SMOG_THRESHOLDS.fallbackWindowStart,
      endLabel: SMOG_THRESHOLDS.fallbackWindowEnd,
      avgVc: 0,
      avgPm25: 0,
      avgUsAqi: 0,
      isWindowSafe: false,
      reason:
        'Insufficient hourly atmospheric data; verify local conditions before opening windows.',
    };
  }
  let bestScore = -Infinity;
  let bestStart = 0;
  for (let i = 0; i < enrichedHourly.length - 1; i += 1) {
    const score = scoreTwoHourBlock(enrichedHourly[i], enrichedHourly[i + 1]);
    if (score > bestScore) {
      bestScore = score;
      bestStart = i;
    }
  }
  return formatWindowBlock(enrichedHourly, bestStart);
}

/**
 * Normalizes the current telemetry block with deterministic inversion and AQI fields.
 * @param {object} cur Raw current snapshot readings.
 * @param {object|undefined} firstHour First hourly dispersion entry as fallback.
 * @returns {import('./config.js').CurrentTelemetry} Verified current telemetry block.
 */
function buildCurrentTelemetryBlock(cur, firstHour) {
  const pm25 = nonNeg(cur.pm25);
  const usAqi =
    cur.usAqi > 0
      ? Math.min(SMOG_THRESHOLDS.maxAqi, Math.round(cur.usAqi))
      : calculateUsAqiFromPm25(pm25);
  const pblHeightM = Math.max(
    SMOG_THRESHOLDS.minPblMeters,
    Math.round(
      Number(cur.pblHeightM) ||
        firstHour?.pblHeightM ||
        INVERSION_THRESHOLDS.defaultFallbackPblMeters,
    ),
  );
  const windSpeedMs = nonNeg(cur.windSpeedMs);
  const ventilationCoeff = computeVentilationCoefficient(pblHeightM, windSpeedMs);
  const inversionLocked = isInversionLocked(pblHeightM, ventilationCoeff);
  const category = getAqiCategory(usAqi);
  return {
    time: cur.time || '',
    usAqi,
    indiaNaqi: calculateIndiaNaqiFromPm25(pm25),
    pm25,
    pm10: nonNeg(cur.pm10),
    no2: nonNeg(cur.no2),
    o3: nonNeg(cur.o3),
    co: nonNeg(cur.co, 0),
    tempC: Math.round((Number(cur.tempC) || 0) * 10) / 10,
    humidityPct: nonNeg(cur.humidityPct, 0),
    windSpeedMs,
    windSpeedKmh: nonNeg(windSpeedMs * 3.6),
    pblHeightM,
    ventilationCoeff,
    inversionLocked,
    inversionStatusLabel: inversionLocked
      ? 'Inversion Lock Active (Poor Dispersion)'
      : 'Active Atmospheric Mixing',
    categoryKey: category.key,
    categoryLabel: category.label,
    categoryAdvice: category.advice,
  };
}

/**
 * Produces complete atmospheric smog and inversion analysis from an Open-Meteo snapshot.
 * @param {object} snapshot Raw normalized snapshot from `weather-api.js`.
 * @returns {import('./config.js').AtmosphericAnalysis} Verified atmospheric analysis JSON.
 */
export function analyzeAtmosphericState(snapshot) {
  const hourly = enrichHourlyDispersion(snapshot?.hourly || []);
  return {
    city: snapshot?.city || { name: 'Unknown', country: '' },
    fetchedAt: snapshot?.fetchedAt || new Date().toISOString(),
    pblSource: snapshot?.pblSource || 'diurnal-fallback',
    current: buildCurrentTelemetryBlock(snapshot?.current || {}, hourly[0]),
    bestWindow: findBestVentilationWindow(hourly),
    hourly,
  };
}
