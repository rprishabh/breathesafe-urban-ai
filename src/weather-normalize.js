import { API_CONFIG, SMOG_THRESHOLDS, WEATHER_DEFAULTS } from './config.js';
import { INVERSION_THRESHOLDS } from './constants.js';
import { sanitizeInput } from './security.js';

const ALLOWED_OPEN_METEO_HOSTS = new Set(API_CONFIG.allowedOpenMeteoHosts);

/**
 * Returns a finite numeric value or a safe fallback default (rejecting null, undefined, and empty strings).
 * @param {*} raw Candidate numeric value.
 * @param {number} fallback Default value when input is absent or non-finite.
 * @returns {number} Finite number.
 */
function numOr(raw, fallback) {
  if (raw === null || raw === undefined || raw === '') {
    return fallback;
  }
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Validates that an outbound weather or air request targets an allowlisted HTTPS host.
 * @param {string} rawUrl Candidate request URL.
 * @returns {string} Verified HTTPS URL string.
 */
export function validateOpenMeteoUrl(rawUrl) {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:' || !ALLOWED_OPEN_METEO_HOSTS.has(parsed.hostname)) {
    throw new Error('Blocked request to unapproved weather host.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Credentials are not allowed in Open-Meteo URLs.');
  }
  return parsed.toString();
}

/**
 * Converts a coordinate candidate strictly, rejecting null, undefined, boolean, or blank strings.
 * @param {*} raw Candidate coordinate value.
 * @returns {number} Parsed number or NaN if invalid.
 */
function parseStrictCoord(raw) {
  if (raw === null || raw === undefined || typeof raw === 'boolean') {
    return Number.NaN;
  }
  if (typeof raw === 'string' && raw.trim() === '') {
    return Number.NaN;
  }
  return Number(raw);
}

/**
 * Validates and clamps geographic coordinates to Earth bounds (`[-90, 90]`, `[-180, 180]`).
 * @param {*} rawLat Candidate latitude.
 * @param {*} rawLon Candidate longitude.
 * @returns {{lat: number, lon: number}} Validated rounded coordinates.
 */
export function validateCoordinates(rawLat, rawLon) {
  const lat = parseStrictCoord(rawLat);
  const lon = parseStrictCoord(rawLon);
  const validLat = Number.isFinite(lat) && lat >= -90 && lat <= 90;
  const validLon = Number.isFinite(lon) && lon >= -180 && lon <= 180;
  if (!validLat || !validLon) {
    throw new Error('Coordinates must be within [-90, 90] latitude and [-180, 180] longitude.');
  }
  return { lat: Number(lat.toFixed(4)), lon: Number(lon.toFixed(4)) };
}

/**
 * Estimates winter boundary layer height (m) when Open-Meteo BLH is omitted.
 * @param {string} isoTime ISO timestamp string.
 * @param {number} windSpeedMs Wind speed in m/s.
 * @param {number} humidityPct Relative humidity percentage.
 * @returns {number} Estimated PBL height in meters.
 */
export function estimateFallbackPbl(isoTime, windSpeedMs, humidityPct) {
  const parsedDate = new Date(isoTime);
  const hour = Number.isNaN(parsedDate.getTime()) ? 12 : parsedDate.getHours();
  let diurnalBase = WEATHER_DEFAULTS.diurnalNightPbl;
  if (hour >= 11 && hour <= 16) {
    diurnalBase = WEATHER_DEFAULTS.diurnalMiddayPbl;
  } else if (hour >= 8 && hour <= 19) {
    diurnalBase = WEATHER_DEFAULTS.diurnalTransitionPbl;
  }
  const safeWind = Math.max(0, numOr(windSpeedMs, WEATHER_DEFAULTS.defaultWindMs));
  const windBonus = Math.min(
    WEATHER_DEFAULTS.windPblMaxBonus,
    safeWind * WEATHER_DEFAULTS.windPblMultiplier,
  );
  const humidity = numOr(humidityPct, WEATHER_DEFAULTS.defaultHumidityPct);
  const humidityPenalty =
    humidity > WEATHER_DEFAULTS.humidityThreshold ? WEATHER_DEFAULTS.humidityPenalty : 0;
  return Math.max(
    WEATHER_DEFAULTS.minPblFloor,
    Math.round(diurnalBase + windBonus - humidityPenalty),
  );
}

/**
 * Maps Open-Meteo geocoding results array into sanitized city suggestions.
 * @param {Array<object>} results Raw Open-Meteo geocoding records.
 * @returns {Array<import('./config.js').CityLocation>} Validated city suggestions.
 */
export function normalizeGeocodingResults(results) {
  const cities = [];
  for (const item of Array.isArray(results) ? results : []) {
    if (typeof item.latitude === 'number' && typeof item.longitude === 'number') {
      cities.push({
        id: `${item.id || item.name}-${item.latitude.toFixed(2)}`,
        name: sanitizeInput(item.name, 60),
        country: sanitizeInput(item.country || '', 50),
        admin1: sanitizeInput(item.admin1 || '', 50),
        latitude: item.latitude,
        longitude: item.longitude,
      });
    }
  }
  return cities;
}

/**
 * Finds the hourly array index matching the current reported timestamp hour prefix.
 * @param {Array<string>} times Hourly ISO timestamps.
 * @param {string} currentIso Current timestamp string.
 * @returns {number} Matching start hour index.
 */
function findStartHourIndex(times, currentIso) {
  const prefix = String(currentIso || '').slice(0, 13);
  for (let i = 0; i < times.length; i += 1) {
    if (String(times[i]).startsWith(prefix)) {
      return i;
    }
  }
  return 0;
}

/**
 * Maps one Open-Meteo hourly slice into a normalized atmospheric reading.
 * @param {number} i Hourly column index.
 * @param {object} aqHourly Air quality hourly columns.
 * @param {object} wxHourly Weather hourly columns.
 * @param {boolean} pblSupported Whether measured BLH is present.
 * @returns {object} Normalized hourly entry.
 */
function mapHourRecord(i, aqHourly, wxHourly, pblSupported) {
  const iso = String(aqHourly.time[i] || '');
  const windSpeedMs = numOr(wxHourly.wind_speed_10m?.[i], WEATHER_DEFAULTS.defaultWindMs);
  const humidityPct = numOr(
    wxHourly.relative_humidity_2m?.[i],
    WEATHER_DEFAULTS.defaultHumidityPct,
  );
  const rawBlh = wxHourly.boundary_layer_height?.[i];
  const hasBlh = pblSupported && typeof rawBlh === 'number';
  const pblHeightM = hasBlh
    ? Math.max(SMOG_THRESHOLDS.minPblMeters, Math.round(rawBlh))
    : estimateFallbackPbl(iso, windSpeedMs, humidityPct);
  return {
    time: iso,
    label: iso.slice(11, 16) || `${String(i % 24).padStart(2, '0')}:00`,
    usAqi: numOr(aqHourly.us_aqi?.[i], 0),
    pm25: numOr(aqHourly.pm2_5?.[i], 0),
    pm10: numOr(aqHourly.pm10?.[i], 0),
    no2: numOr(aqHourly.nitrogen_dioxide?.[i], 0),
    o3: numOr(aqHourly.ozone?.[i], 0),
    co: numOr(aqHourly.carbon_monoxide?.[i], 0),
    tempC: numOr(wxHourly.temperature_2m?.[i], WEATHER_DEFAULTS.defaultTempC),
    humidityPct,
    windSpeedMs,
    pblHeightM,
    pblSource: hasBlh ? 'measured' : 'modeled-fallback',
  };
}

/**
 * Builds the 24-hour normalized series aligned to station current time.
 * @param {object} aqHourly Air quality hourly columns.
 * @param {object} weatherRes Weather payload and BLH support flag.
 * @param {string} currentIso Current reported ISO timestamp.
 * @returns {Array<object>} Normalized 24-hour forecast entries.
 */
export function buildHourlySeries(aqHourly, weatherRes, currentIso) {
  const times = Array.isArray(aqHourly?.time) ? aqHourly.time : [];
  const start = findStartHourIndex(times, currentIso);
  const end = Math.min(times.length, start + WEATHER_DEFAULTS.forecastHours);
  const hourly = [];
  for (let i = start; i < end; i += 1) {
    hourly.push(mapHourRecord(i, aqHourly, weatherRes.data?.hourly || {}, weatherRes.pblSupported));
  }
  return hourly;
}

/**
 * Builds normalized current conditions block with hourly fallback values.
 * @param {object} aqCurrent Air quality current object.
 * @param {object} wxCurrent Weather current object.
 * @param {object} [firstHour={}] First hourly normalized record.
 * @returns {object} Normalized current readings block.
 */
export function buildCurrentSnapshot(aqCurrent, wxCurrent, firstHour = {}) {
  return {
    time: String(aqCurrent.time || firstHour.time || ''),
    usAqi: numOr(aqCurrent.us_aqi, numOr(firstHour.usAqi, 0)),
    pm25: numOr(aqCurrent.pm2_5, numOr(firstHour.pm25, 0)),
    pm10: numOr(aqCurrent.pm10, numOr(firstHour.pm10, 0)),
    no2: numOr(aqCurrent.nitrogen_dioxide, numOr(firstHour.no2, 0)),
    o3: numOr(aqCurrent.ozone, numOr(firstHour.o3, 0)),
    co: numOr(aqCurrent.carbon_monoxide, numOr(firstHour.co, 0)),
    tempC: numOr(wxCurrent.temperature_2m, numOr(firstHour.tempC, WEATHER_DEFAULTS.defaultTempC)),
    humidityPct: numOr(
      wxCurrent.relative_humidity_2m,
      numOr(firstHour.humidityPct, WEATHER_DEFAULTS.defaultHumidityPct),
    ),
    windSpeedMs: numOr(
      wxCurrent.wind_speed_10m,
      numOr(firstHour.windSpeedMs, WEATHER_DEFAULTS.defaultWindMs),
    ),
    pblHeightM: numOr(firstHour.pblHeightM, INVERSION_THRESHOLDS.defaultFallbackPblMeters),
  };
}
