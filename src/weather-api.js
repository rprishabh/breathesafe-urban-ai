import { INVERSION_THRESHOLDS, OPEN_METEO_ENDPOINTS } from './constants.js';
import { safeJSONParse, sanitizeInput } from './security.js';

const MAX_CACHE_ENTRIES = 50;
const CACHE_TTL_MS = 10 * 60 * 1000;
const FETCH_TIMEOUT_MS = 10000;
const ALLOWED_OPEN_METEO_HOSTS = new Set([
  'geocoding-api.open-meteo.com',
  'air-quality-api.open-meteo.com',
  'api.open-meteo.com',
]);

/** @type {Map<string, { value: *, expiresAt: number }>} */
const apiCache = new Map();

/**
 * Validates that an outbound weather/air request targets an allowlisted HTTPS Open-Meteo host.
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
 * Validates and clamps geographic coordinates to Earth bounds (`[-90, 90]`, `[-180, 180]`).
 * @param {*} rawLat Candidate latitude.
 * @param {*} rawLon Candidate longitude.
 * @returns {{lat: number, lon: number}} Validated rounded coordinates.
 */
export function validateCoordinates(rawLat, rawLon) {
  const lat = Number(rawLat);
  const lon = Number(rawLon);
  const validLat = Number.isFinite(lat) && lat >= -90 && lat <= 90;
  const validLon = Number.isFinite(lon) && lon >= -180 && lon <= 180;
  if (!validLat || !validLon) {
    throw new Error('Coordinates must be within [-90, 90] latitude and [-180, 180] longitude.');
  }
  return { lat: Number(lat.toFixed(4)), lon: Number(lon.toFixed(4)) };
}

/**
 * Returns a finite numeric value or a safe default.
 * @param {*} raw Candidate number.
 * @param {number} fallback Default value.
 * @returns {number} Finite number.
 */
function numOr(raw, fallback) {
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Reads an unexpired entry from the bounded memoization cache.
 * @param {string} key Cache key.
 * @returns {*} Cached value or null.
 */
function readCache(key) {
  const entry = apiCache.get(key);
  if (!entry) { return null; }
  if (Date.now() > entry.expiresAt) { apiCache.delete(key); return null; }
  return entry.value;
}

/**
 * Stores a value in the bounded Map cache (max 50 entries).
 * @param {string} key Cache key.
 * @param {*} value Value to cache.
 * @returns {void}
 */
function writeCache(key, value) {
  apiCache.delete(key);
  if (apiCache.size >= MAX_CACHE_ENTRIES) { apiCache.delete(apiCache.keys().next().value); }
  apiCache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
}

/**
 * Clears the internal API cache (primarily used in automated tests).
 * @returns {void}
 */
export function clearWeatherCache() {
  apiCache.clear();
}

/**
 * Fetches JSON from an allowlisted Open-Meteo endpoint with timeout and redirect protection.
 * @param {string} url Request URL.
 * @param {Function} [fetchImpl=fetch] Fetch implementation.
 * @returns {Promise<object>} Parsed response object.
 */
async function fetchSafeJson(url, fetchImpl = fetch) {
  const verifiedUrl = validateOpenMeteoUrl(url);
  const controller = new AbortController();
  const timerId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetchImpl(verifiedUrl, {
      method: 'GET', headers: { Accept: 'application/json' }, redirect: 'error', signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} from Open-Meteo`);
    }
    const parsed = safeJSONParse(await response.text(), null);
    if (!parsed || typeof parsed !== 'object') {
      throw new Error('Invalid JSON response from Open-Meteo');
    }
    return parsed;
  } finally {
    clearTimeout(timerId);
  }
}

/**
 * Estimates winter boundary layer height (meters) when Open-Meteo BLH is absent.
 * @param {string} isoTime ISO timestamp string.
 * @param {number} windSpeedMs Wind speed in m/s.
 * @param {number} humidityPct Relative humidity percentage.
 * @returns {number} Estimated PBL height in meters.
 */
export function estimateFallbackPbl(isoTime, windSpeedMs, humidityPct) {
  const parsedDate = new Date(isoTime);
  const hour = Number.isNaN(parsedDate.getTime()) ? 12 : parsedDate.getHours();
  let diurnalBase = 260;
  if (hour >= 11 && hour <= 16) { diurnalBase = 760; } else if (hour >= 8 && hour <= 19) { diurnalBase = 460; }
  const windBonus = Math.min(480, Math.max(0, numOr(windSpeedMs, 1.5)) * 75);
  const humidityPenalty = numOr(humidityPct, 65) > 80 ? 85 : 0;
  return Math.max(150, Math.round(diurnalBase + windBonus - humidityPenalty));
}

/**
 * Searches Open-Meteo geocoding for matching urban locations.
 * @param {string} rawQuery User search query.
 * @param {Function} [fetchImpl=fetch] Fetch implementation.
 * @returns {Promise<Array<object>>} Normalized city suggestions.
 */
export async function searchCities(rawQuery, fetchImpl = fetch) {
  const query = sanitizeInput(rawQuery, 80);
  if (query.length < 2) { return []; }
  const cacheKey = `geo:${query.toLowerCase()}`;
  const cached = readCache(cacheKey);
  if (cached) { return cached; }
  const url = `${OPEN_METEO_ENDPOINTS.geocoding}?name=${encodeURIComponent(query)}&count=6&language=en&format=json`;
  const data = await fetchSafeJson(url, fetchImpl);
  const cities = [];
  for (const item of Array.isArray(data.results) ? data.results : []) {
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
  writeCache(cacheKey, cities);
  return cities;
}

/**
 * Fetches meteorological data including boundary_layer_height with graceful fallback.
 * @param {number} lat Validated latitude.
 * @param {number} lon Validated longitude.
 * @param {Function} fetchImpl Fetch implementation.
 * @returns {Promise<{data: object, pblSupported: boolean}>} Weather payload and BLH flag.
 */
async function fetchWeatherWithBlhFallback(lat, lon, fetchImpl) {
  const baseParams = `latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,wind_speed_10m&wind_speed_unit=ms&forecast_days=2&timezone=auto`;
  try {
    const data = await fetchSafeJson(`${OPEN_METEO_ENDPOINTS.forecast}?${baseParams}&hourly=temperature_2m,relative_humidity_2m,wind_speed_10m,boundary_layer_height`, fetchImpl);
    const blhArr = data?.hourly?.boundary_layer_height;
    return { data, pblSupported: Array.isArray(blhArr) && blhArr.some((v) => typeof v === 'number') };
  } catch {
    const data = await fetchSafeJson(`${OPEN_METEO_ENDPOINTS.forecast}?${baseParams}&hourly=temperature_2m,relative_humidity_2m,wind_speed_10m`, fetchImpl);
    return { data, pblSupported: false };
  }
}

/**
 * Finds the hourly array index matching the current reported timestamp prefix.
 * @param {Array<string>} times Hourly ISO timestamps.
 * @param {string} currentIso Current timestamp string.
 * @returns {number} Matching start index.
 */
function findStartHourIndex(times, currentIso) {
  const prefix = String(currentIso || '').slice(0, 13);
  for (let i = 0; i < times.length; i += 1) {
    if (String(times[i]).startsWith(prefix)) { return i; }
  }
  return 0;
}

/**
 * Maps a single hourly index from Open-Meteo payloads into a normalized record.
 * @param {number} i Hourly index.
 * @param {object} aqHourly Air quality hourly columns.
 * @param {object} wxHourly Weather hourly columns.
 * @param {boolean} pblSupported Whether measured BLH is available.
 * @returns {object} Normalized hourly reading.
 */
function mapHourRecord(i, aqHourly, wxHourly, pblSupported) {
  const iso = String(aqHourly.time[i] || '');
  const windSpeedMs = numOr(wxHourly.wind_speed_10m?.[i], 1.8);
  const humidityPct = numOr(wxHourly.relative_humidity_2m?.[i], 65);
  const rawBlh = wxHourly.boundary_layer_height?.[i];
  const hasBlh = pblSupported && typeof rawBlh === 'number';
  const pblHeightM = hasBlh ? Math.max(50, Math.round(rawBlh)) : estimateFallbackPbl(iso, windSpeedMs, humidityPct);
  return {
    time: iso, label: iso.slice(11, 16) || `${String(i % 24).padStart(2, '0')}:00`,
    usAqi: numOr(aqHourly.us_aqi?.[i], 0), pm25: numOr(aqHourly.pm2_5?.[i], 0),
    pm10: numOr(aqHourly.pm10?.[i], 0), no2: numOr(aqHourly.nitrogen_dioxide?.[i], 0),
    o3: numOr(aqHourly.ozone?.[i], 0), co: numOr(aqHourly.carbon_monoxide?.[i], 0),
    tempC: numOr(wxHourly.temperature_2m?.[i], 18), humidityPct, windSpeedMs, pblHeightM,
    pblSource: hasBlh ? 'measured' : 'modeled-fallback',
  };
}

/**
 * Builds normalized current conditions record from API response and first forecast hour.
 * @param {object} aqCurrent Air quality current object.
 * @param {object} wxCurrent Weather current object.
 * @param {object} firstHour First hourly normalized entry.
 * @returns {object} Current telemetry block.
 */
function buildCurrentSnapshot(aqCurrent, wxCurrent, firstHour) {
  const base = firstHour || {};
  return {
    time: String(aqCurrent.time || base.time || ''),
    usAqi: numOr(aqCurrent.us_aqi, numOr(base.usAqi, 0)),
    pm25: numOr(aqCurrent.pm2_5, numOr(base.pm25, 0)),
    pm10: numOr(aqCurrent.pm10, numOr(base.pm10, 0)),
    no2: numOr(aqCurrent.nitrogen_dioxide, numOr(base.no2, 0)),
    o3: numOr(aqCurrent.ozone, numOr(base.o3, 0)),
    co: numOr(aqCurrent.carbon_monoxide, numOr(base.co, 0)),
    tempC: numOr(wxCurrent.temperature_2m, numOr(base.tempC, 18)),
    humidityPct: numOr(wxCurrent.relative_humidity_2m, numOr(base.humidityPct, 65)),
    windSpeedMs: numOr(wxCurrent.wind_speed_10m, numOr(base.windSpeedMs, 1.8)),
    pblHeightM: numOr(base.pblHeightM, INVERSION_THRESHOLDS.defaultFallbackPblMeters),
  };
}

/**
 * Fetches live Open-Meteo air quality and boundary-layer forecast for a city.
 * @param {object} city City coordinates object `{ name, country, latitude, longitude }`.
 * @param {Function} [fetchImpl=fetch] Fetch implementation.
 * @returns {Promise<object>} Normalized live air + meteorological snapshot.
 */
export async function fetchCityAirSnapshot(city, fetchImpl = fetch) {
  const { lat, lon } = validateCoordinates(city?.latitude, city?.longitude);
  const cacheKey = `air:${lat.toFixed(3)},${lon.toFixed(3)}`;
  const cached = readCache(cacheKey);
  if (cached) { return cached; }
  const aqUrl = `${OPEN_METEO_ENDPOINTS.airQuality}?latitude=${lat}&longitude=${lon}&current=us_aqi,pm2_5,pm10,nitrogen_dioxide,ozone,carbon_monoxide&hourly=us_aqi,pm2_5,pm10,nitrogen_dioxide,ozone,carbon_monoxide&forecast_days=2&timezone=auto`;
  const [airData, weatherRes] = await Promise.all([fetchSafeJson(aqUrl, fetchImpl), fetchWeatherWithBlhFallback(lat, lon, fetchImpl)]);
  const aqHourly = airData?.hourly || { time: [] };
  const times = Array.isArray(aqHourly.time) ? aqHourly.time : [];
  const start = findStartHourIndex(times, airData?.current?.time);
  const end = Math.min(times.length, start + 24);
  const hourly = [];
  for (let i = start; i < end; i += 1) {
    hourly.push(mapHourRecord(i, aqHourly, weatherRes.data?.hourly || {}, weatherRes.pblSupported));
  }
  const snapshot = {
    city: { name: sanitizeInput(city?.name || 'Selected City', 60), country: sanitizeInput(city?.country || '', 50), admin1: sanitizeInput(city?.admin1 || '', 50), latitude: lat, longitude: lon },
    fetchedAt: new Date().toISOString(),
    pblSource: weatherRes.pblSupported ? 'open-meteo-blh' : 'diurnal-fallback',
    current: buildCurrentSnapshot(airData?.current || {}, weatherRes.data?.current || {}, hourly[0]),
    hourly,
  };
  writeCache(cacheKey, snapshot);
  return snapshot;
}
