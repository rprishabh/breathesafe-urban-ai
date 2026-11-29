import { API_CONFIG, WEATHER_DEFAULTS } from './config.js';
import { OPEN_METEO_ENDPOINTS } from './constants.js';
import { safeJSONParse, sanitizeInput } from './security.js';
import {
  buildCurrentSnapshot,
  buildHourlySeries,
  estimateFallbackPbl,
  normalizeGeocodingResults,
  validateCoordinates,
  validateOpenMeteoUrl,
} from './weather-normalize.js';

export { estimateFallbackPbl, validateCoordinates, validateOpenMeteoUrl };

/** @type {Map<string, { value: *, expiresAt: number }>} */
const apiCache = new Map();

/**
 * Reads an unexpired entry from the bounded memoization cache.
 * @param {string} key Cache lookup key.
 * @returns {*} Cached value or null when absent or expired.
 */
function readCache(key) {
  const entry = apiCache.get(key);
  if (!entry) {
    return null;
  }
  if (Date.now() > entry.expiresAt) {
    apiCache.delete(key);
    return null;
  }
  return entry.value;
}

/**
 * Stores a value in the bounded Map cache (evicting oldest key beyond capacity).
 * @param {string} key Cache lookup key.
 * @param {*} value Value to cache.
 * @returns {void}
 */
function writeCache(key, value) {
  apiCache.delete(key);
  if (apiCache.size >= API_CONFIG.maxCacheEntries) {
    apiCache.delete(apiCache.keys().next().value);
  }
  apiCache.set(key, { value, expiresAt: Date.now() + API_CONFIG.cacheTtlMs });
}

/**
 * Clears the internal Open-Meteo response cache (used in automated tests).
 * @returns {void}
 */
export function clearWeatherCache() {
  apiCache.clear();
}

/**
 * Fetches JSON from an allowlisted Open-Meteo endpoint with timeout and abort propagation.
 * @param {string} url Candidate HTTPS Open-Meteo URL.
 * @param {Function} [fetchImpl=fetch] Fetch implementation.
 * @param {AbortSignal} [externalSignal] Optional caller abort signal.
 * @returns {Promise<object>} Parsed response object.
 */
async function fetchSafeJson(url, fetchImpl = fetch, externalSignal = undefined) {
  const verifiedUrl = validateOpenMeteoUrl(url);
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  externalSignal?.addEventListener('abort', onAbort, { once: true });
  const timerId = setTimeout(() => controller.abort(), API_CONFIG.weatherTimeoutMs);
  try {
    const response = await fetchImpl(verifiedUrl, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      redirect: 'error',
      signal: controller.signal,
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
    externalSignal?.removeEventListener('abort', onAbort);
  }
}

/**
 * Searches Open-Meteo geocoding for matching urban locations.
 * @param {string} rawQuery User search query.
 * @param {Function} [fetchImpl=fetch] Fetch implementation.
 * @param {{signal?: AbortSignal}} [opts={}] Optional abort options.
 * @returns {Promise<Array<import('./config.js').CityLocation>>} Normalized city suggestions.
 */
export async function searchCities(rawQuery, fetchImpl = fetch, opts = {}) {
  const query = sanitizeInput(rawQuery, 80);
  if (query.length < 2) {
    return [];
  }
  const cacheKey = `geo:${query.toLowerCase()}`;
  const cached = readCache(cacheKey);
  if (cached) {
    return cached;
  }
  const url = `${OPEN_METEO_ENDPOINTS.geocoding}?name=${encodeURIComponent(query)}&count=${WEATHER_DEFAULTS.geocodingLimit}&language=en&format=json`;
  const data = await fetchSafeJson(url, fetchImpl, opts.signal);
  const cities = normalizeGeocodingResults(data.results);
  writeCache(cacheKey, cities);
  return cities;
}

/**
 * Fetches meteorological forecast including `boundary_layer_height` with graceful fallback.
 * @param {number} lat Validated latitude.
 * @param {number} lon Validated longitude.
 * @param {Function} fetchImpl Fetch implementation.
 * @param {AbortSignal} [signal] Optional caller abort signal.
 * @returns {Promise<{data: object, pblSupported: boolean}>} Weather payload and BLH flag.
 */
async function fetchWeatherWithBlhFallback(lat, lon, fetchImpl, signal = undefined) {
  const baseParams = `latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,wind_speed_10m&wind_speed_unit=ms&forecast_days=2&timezone=auto`;
  try {
    const url = `${OPEN_METEO_ENDPOINTS.forecast}?${baseParams}&hourly=temperature_2m,relative_humidity_2m,wind_speed_10m,boundary_layer_height`;
    const data = await fetchSafeJson(url, fetchImpl, signal);
    const blhArr = data?.hourly?.boundary_layer_height;
    return {
      data,
      pblSupported: Array.isArray(blhArr) && blhArr.some((v) => typeof v === 'number'),
    };
  } catch (err) {
    if (err?.name === 'AbortError' && signal?.aborted) {
      throw err;
    }
    const url = `${OPEN_METEO_ENDPOINTS.forecast}?${baseParams}&hourly=temperature_2m,relative_humidity_2m,wind_speed_10m`;
    const data = await fetchSafeJson(url, fetchImpl, signal);
    return { data, pblSupported: false };
  }
}

/**
 * Fetches live Open-Meteo air quality and boundary-layer forecast for a city.
 * @param {import('./config.js').CityLocation} city Target location record.
 * @param {Function} [fetchImpl=fetch] Fetch implementation.
 * @param {{signal?: AbortSignal, forceRefresh?: boolean}} [opts={}] Request options.
 * @returns {Promise<object>} Normalized live air and meteorological snapshot.
 */
export async function fetchCityAirSnapshot(city, fetchImpl = fetch, opts = {}) {
  const { lat, lon } = validateCoordinates(city?.latitude, city?.longitude);
  const cacheKey = `air:${lat.toFixed(3)},${lon.toFixed(3)}`;
  if (!opts.forceRefresh) {
    const cached = readCache(cacheKey);
    if (cached) {
      return cached;
    }
  }
  const aqUrl = `${OPEN_METEO_ENDPOINTS.airQuality}?latitude=${lat}&longitude=${lon}&current=us_aqi,pm2_5,pm10,nitrogen_dioxide,ozone,carbon_monoxide&hourly=us_aqi,pm2_5,pm10,nitrogen_dioxide,ozone,carbon_monoxide&forecast_days=2&timezone=auto`;
  const [airData, weatherRes] = await Promise.all([
    fetchSafeJson(aqUrl, fetchImpl, opts.signal),
    fetchWeatherWithBlhFallback(lat, lon, fetchImpl, opts.signal),
  ]);
  const hourly = buildHourlySeries(
    airData?.hourly || { time: [] },
    weatherRes,
    airData?.current?.time,
  );
  const snapshot = {
    city: {
      name: sanitizeInput(city?.name || 'Selected City', 60),
      country: sanitizeInput(city?.country || '', 50),
      admin1: sanitizeInput(city?.admin1 || '', 50),
      latitude: lat,
      longitude: lon,
    },
    fetchedAt: new Date().toISOString(),
    pblSource: weatherRes.pblSupported ? 'open-meteo-blh' : 'diurnal-fallback',
    current: buildCurrentSnapshot(
      airData?.current || {},
      weatherRes.data?.current || {},
      hourly[0],
    ),
    hourly,
  };
  writeCache(cacheKey, snapshot);
  return snapshot;
}
