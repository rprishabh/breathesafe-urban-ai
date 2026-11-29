import {
  AQI_CATEGORIES, INDIA_NAQI_PM25_BREAKPOINTS, INVERSION_THRESHOLDS, US_AQI_PM25_BREAKPOINTS,
} from './constants.js';

/**
 * Returns non-negative rounded value cleanly.
 * @param {*} raw Input value.
 * @param {number} [decimals=1] Decimal precision (`0` or `1`).
 * @returns {number} Clamped rounded number.
 */
function nonNeg(raw, decimals = 1) {
  const n = Math.max(0, Number(raw) || 0);
  return decimals === 0 ? Math.round(n) : Math.round(n * 10) / 10;
}

/**
 * Computes linear-interpolated AQI from concentration and breakpoint table.
 * @param {number} concentration Pollutant concentration (µg/m³).
 * @param {readonly Array<object>} breakpoints Breakpoint rows.
 * @returns {number} Computed integer AQI clamped to 0..500.
 */
export function computeBreakpointAqi(concentration, breakpoints) {
  const value = Math.max(0, Number(concentration) || 0);
  if (value === 0) {
    return 0;
  }
  for (const band of breakpoints) {
    if (value <= band.cHigh) {
      const clamped = Math.max(band.cLow, value);
      return Math.round(((clamped - band.cLow) / (band.cHigh - band.cLow)) * (band.iHigh - band.iLow) + band.iLow);
    }
  }
  return 500;
}

/**
 * Computes US EPA PM2.5 AQI deterministically.
 * @param {number} pm25 Fine particulate concentration (µg/m³).
 * @returns {number} US AQI (0-500).
 */
export function calculateUsAqiFromPm25(pm25) {
  return computeBreakpointAqi(pm25, US_AQI_PM25_BREAKPOINTS);
}

/**
 * Computes India CPCB National AQI (NAQI) from PM2.5 concentration.
 * @param {number} pm25 Fine particulate concentration (µg/m³).
 * @returns {number} India NAQI (0-500).
 */
export function calculateIndiaNaqiFromPm25(pm25) {
  return computeBreakpointAqi(pm25, INDIA_NAQI_PM25_BREAKPOINTS);
}

/**
 * Resolves the AQI severity category metadata for a numeric AQI value.
 * @param {number} aqi Numeric AQI score.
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
 * Computes Atmospheric Ventilation Coefficient (VC = PBL_height_m * wind_speed_m_s).
 * @param {number} pblHeightM Planetary Boundary Layer height in meters.
 * @param {number} windSpeedMs Horizontal 10m wind speed in m/s.
 * @returns {number} Ventilation coefficient in m²/s.
 */
export function computeVentilationCoefficient(pblHeightM, windSpeedMs) {
  return Math.round(Math.max(0, Number(pblHeightM) || 0) * Math.max(0, Number(windSpeedMs) || 0));
}

/**
 * Detects Winter Temperature Inversion Lock when PBL < 400m or VC < 6000 m²/s.
 * @param {number} pblHeightM Planetary Boundary Layer height in meters.
 * @param {number} ventilationCoeff Ventilation coefficient in m²/s.
 * @returns {boolean} True if inversion lock is active.
 */
export function isInversionLocked(pblHeightM, ventilationCoeff) {
  return pblHeightM < INVERSION_THRESHOLDS.minPblMeters || ventilationCoeff < INVERSION_THRESHOLDS.minVentilationCoeff;
}

/**
 * Classifies hourly dispersion records with VC, inversion flag, and AQI category.
 * @param {Array<object>} hourly Raw hourly weather and AQI records.
 * @returns {Array<object>} Enriched hourly dispersion series.
 */
export function enrichHourlyDispersion(hourly) {
  const enriched = [];
  for (const item of Array.isArray(hourly) ? hourly : []) {
    const pm25 = nonNeg(item.pm25);
    const usAqi = item.usAqi > 0 ? Math.round(item.usAqi) : calculateUsAqiFromPm25(pm25);
    const pblHeightM = Math.max(50, Math.round(Number(item.pblHeightM) || INVERSION_THRESHOLDS.defaultFallbackPblMeters));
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
 * @returns {number} Dispersion score (higher is better).
 */
function scoreTwoHourBlock(first, second) {
  const avgVc = (first.ventilationCoeff + second.ventilationCoeff) / 2;
  const avgPm25 = (first.pm25 + second.pm25) / 2;
  const penalty = (first.inversionLocked ? 1500 : 0) + (second.inversionLocked ? 1500 : 0);
  return avgVc - avgPm25 * 22 - penalty;
}

/**
 * Formats the chosen best 2-hour ventilation block metadata.
 * @param {Array<object>} hours Enriched hourly series.
 * @param {number} bestStart Start index of optimal 2-hour block.
 * @returns {object} Window summary object.
 */
function formatWindowBlock(hours, bestStart) {
  const first = hours[bestStart];
  const second = hours[bestStart + 1] || first;
  const avgVc = Math.round((first.ventilationCoeff + second.ventilationCoeff) / 2);
  const avgPm25 = nonNeg((first.pm25 + second.pm25) / 2);
  const avgUsAqi = Math.round((first.usAqi + second.usAqi) / 2);
  const isCleanPm25 = avgPm25 <= 25;
  const isWindowSafe = (!first.inversionLocked && !second.inversionLocked && avgUsAqi <= 180) || (isCleanPm25 && avgUsAqi <= 100);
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
 * Finds the highest-dispersion contiguous 2-hour safe ventilation window in the next 24h.
 * @param {Array<object>} enrichedHourly Enriched hourly dispersion array.
 * @returns {object} Best 2-hour window descriptor.
 */
export function findBestVentilationWindow(enrichedHourly) {
  if (!Array.isArray(enrichedHourly) || enrichedHourly.length === 0) {
    return {
      startIndex: 0, endIndex: 0, startLabel: '13:00', endLabel: '15:00',
      avgVc: 0, avgPm25: 0, avgUsAqi: 0, isWindowSafe: false,
      reason: 'Insufficient hourly atmospheric data; verify local conditions before opening windows.',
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
 * Produces complete atmospheric smog and inversion analysis from an Open-Meteo snapshot.
 * @param {object} snapshot Raw normalized snapshot from `weather-api.js`.
 * @returns {object} Verified atmospheric analysis JSON.
 */
export function analyzeAtmosphericState(snapshot) {
  const hourly = enrichHourlyDispersion(snapshot?.hourly || []);
  const cur = snapshot?.current || {};
  const pm25 = nonNeg(cur.pm25);
  const usAqi = cur.usAqi > 0 ? Math.round(cur.usAqi) : calculateUsAqiFromPm25(pm25);
  const pblHeightM = Math.max(50, Math.round(Number(cur.pblHeightM) || hourly[0]?.pblHeightM || INVERSION_THRESHOLDS.defaultFallbackPblMeters));
  const windSpeedMs = nonNeg(cur.windSpeedMs);
  const ventilationCoeff = computeVentilationCoefficient(pblHeightM, windSpeedMs);
  const inversionLocked = isInversionLocked(pblHeightM, ventilationCoeff);
  const category = getAqiCategory(usAqi);

  return {
    city: snapshot?.city || { name: 'Unknown', country: '' },
    fetchedAt: snapshot?.fetchedAt || new Date().toISOString(),
    pblSource: snapshot?.pblSource || 'diurnal-fallback',
    current: {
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
      inversionStatusLabel: inversionLocked ? 'Inversion Lock Active (Poor Dispersion)' : 'Active Atmospheric Mixing',
      categoryKey: category.key,
      categoryLabel: category.label,
      categoryAdvice: category.advice,
    },
    bestWindow: findBestVentilationWindow(hourly),
    hourly,
  };
}
