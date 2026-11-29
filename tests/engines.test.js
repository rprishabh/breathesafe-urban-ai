import assert from 'node:assert/strict';

import { WEATHER_DEFAULTS } from '../src/config.js';
import { US_AQI_PM25_BREAKPOINTS } from '../src/constants.js';
import { calculateChoiceImpact, clearImpactCache } from '../src/impact-engine.js';
import { computeBreakpointAqi, enrichHourlyDispersion } from '../src/smog-engine.js';
import { fetchCityAirSnapshot } from '../src/weather-api.js';
import {
  buildCurrentSnapshot,
  buildHourlySeries,
  normalizeGeocodingResults,
  validateCoordinates,
} from '../src/weather-normalize.js';
import { createFallbackWeatherFetch } from './dom-mock.js';
import { SAMPLE_ANALYSIS, SAMPLE_PROFILE } from './helpers.js';

/** Verifies EPA 2024 AQI breakpoints and strict null/blank handling in weather normalization. */
function runNormalizationAndAqiChecks() {
  assert.equal(computeBreakpointAqi(325.4, US_AQI_PM25_BREAKPOINTS), 500);
  assert.equal(computeBreakpointAqi(225.4, US_AQI_PM25_BREAKPOINTS), 300);
  assert.throws(() => validateCoordinates(null, 77), /Coordinates/);
  assert.throws(() => validateCoordinates(28, undefined), /Coordinates/);
  assert.throws(() => validateCoordinates('', 77), /Coordinates/);
  assert.throws(() => validateCoordinates(false, 77), /Coordinates/);
  const cur = buildCurrentSnapshot(
    { time: '2026-12-10T08:00', pm2_5: null, pm10: '', us_aqi: undefined },
    { temperature_2m: null, wind_speed_10m: 3.6, relative_humidity_2m: '' },
    { pblHeightM: 400 },
  );
  assert.equal(cur.pm25, 0);
  assert.equal(cur.tempC, WEATHER_DEFAULTS.defaultTempC);
  assert.equal(cur.humidityPct, WEATHER_DEFAULTS.defaultHumidityPct);
  assert.equal(cur.windSpeedMs, 3.6);
  const hourly = buildHourlySeries(
    { time: ['2026-12-10T08:00'], pm2_5: [null] },
    {
      pblSupported: true,
      data: {
        hourly: { boundary_layer_height: [320], wind_speed_10m: [7.2], relative_humidity_2m: [50] },
      },
    },
    '2026-12-10T08:00',
  );
  assert.equal(hourly[0].pm25, 0);
  assert.equal(enrichHourlyDispersion(hourly)[0].ventilationCoeff, 2304);
  const geos = normalizeGeocodingResults([
    { name: '<b>Delhi</b>', latitude: 28.61, longitude: 77.2, country: 'IN' },
  ]);
  assert.equal(geos[0].name, '<b>Delhi</b>');
}

/** Verifies budgetTier impact memoization isolation and weather forceRefresh cache bypass. */
async function runCacheAndForceRefreshChecks() {
  clearImpactCache();
  const freeImpact = calculateChoiceImpact(
    SAMPLE_ANALYSIS,
    { ...SAMPLE_PROFILE, budgetTier: 'free' },
    ['safe_window_ventilation'],
  );
  const allImpact = calculateChoiceImpact(
    SAMPLE_ANALYSIS,
    { ...SAMPLE_PROFILE, budgetTier: 'all' },
    ['safe_window_ventilation'],
  );
  assert.equal(
    freeImpact.budgetFilteredHacks.every((h) => h.tier === 'free'),
    true,
  );
  assert.ok(allImpact.budgetFilteredHacks.length > freeImpact.budgetFilteredHacks.length);

  let calls = 0;
  const mockFetch = createFallbackWeatherFetch(() => {
    calls += 1;
  });
  const city = { name: 'CacheTest', latitude: 28.6139, longitude: 77.209 };
  await fetchCityAirSnapshot(city, mockFetch, { forceRefresh: true });
  const firstCalls = calls;
  await fetchCityAirSnapshot(city, mockFetch);
  assert.equal(calls, firstCalls);
  await fetchCityAirSnapshot(city, mockFetch, { forceRefresh: true });
  assert.ok(calls > firstCalls);
}

/**
 * Registers deterministic smog, weather normalization, impact caching, and refresh tests.
 * @param {Function} test Async test registration function.
 * @returns {Promise<void>} Resolves once all tests complete.
 */
export async function registerEngineTests(test) {
  await test(
    '38. EPA 2024 hazardous bound (325.4) & strict null coordinate/pollutant guards work',
    runNormalizationAndAqiChecks,
  );
  await test(
    '39. Impact cache isolates budgetTier and forceRefresh bypasses weather cache',
    runCacheAndForceRefreshChecks,
  );
}
