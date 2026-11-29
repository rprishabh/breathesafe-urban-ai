import { deepFreeze } from './constants.js';

/**
 * @typedef {object} CityLocation
 * @property {string} [id] Unique city identifier.
 * @property {string} name Display city name.
 * @property {string} [country] Country name.
 * @property {string} [admin1] State or province name.
 * @property {number} [latitude] Geographic latitude in degrees (`[-90, 90]`).
 * @property {number} [longitude] Geographic longitude in degrees (`[-180, 180]`).
 */

/**
 * @typedef {object} CurrentTelemetry
 * @property {string} [time] ISO timestamp string.
 * @property {number} [usAqi] US EPA AQI score (`0..500`).
 * @property {number} [indiaNaqi] India CPCB NAQI score (`0..500`).
 * @property {number} pm25 Ambient PM2.5 (`µg/m³`).
 * @property {number} [pm10] Ambient PM10 (`µg/m³`).
 * @property {number} [no2] Ambient NO2 (`µg/m³`).
 * @property {number} [o3] Ambient O3 (`µg/m³`).
 * @property {number} [co] Ambient CO (`µg/m³`).
 * @property {number} [tempC] Air temperature (`°C`).
 * @property {number} [humidityPct] Relative humidity (`%`).
 * @property {number} [pblHeightM] Planetary Boundary Layer height (m).
 * @property {number} [windSpeedMs] Wind speed at 10m (m/s).
 * @property {number} [windSpeedKmh] Wind speed at 10m (km/h).
 * @property {number} [ventilationCoeff] Atmospheric ventilation coefficient (`m²/s`).
 * @property {boolean} inversionLocked Whether winter inversion trap is active.
 * @property {string} [inversionStatusLabel] Inversion diagnosis label.
 * @property {string} [categoryKey] CSS tone slug (`good`..`hazardous`).
 * @property {string} [categoryLabel] Human-readable AQI band label.
 * @property {string} [categoryAdvice] Deterministic category action summary.
 */

/**
 * @typedef {object} VentilationWindow
 * @property {number} [startIndex] Inclusive start hour index.
 * @property {number} [endIndex] Inclusive end hour index.
 * @property {string} startLabel Start hour `HH:MM`.
 * @property {string} endLabel End hour `HH:MM`.
 * @property {number} [avgVc] Mean ventilation coefficient (`m²/s`).
 * @property {number} [avgPm25] Mean PM2.5 (`µg/m³`).
 * @property {number} [avgUsAqi] Mean US AQI score.
 * @property {boolean} isWindowSafe Whether cross-ventilation is advisable.
 * @property {string} [reason] Verified physical justification.
 */

/**
 * @typedef {object} AtmosphericAnalysis
 * @property {CityLocation} [city] Target location record.
 * @property {string} [fetchedAt] ISO timestamp of snapshot generation.
 * @property {string} [pblSource] BLH provenance (`open-meteo-blh` or `diurnal-fallback`).
 * @property {CurrentTelemetry} current Current atmospheric readings.
 * @property {VentilationWindow} [bestWindow] Optimal 2-hour mixing window.
 * @property {Array<object>} [hourly] Enriched 24-hour dispersion timeline.
 */

/**
 * @typedef {object} HouseholdProfile
 * @property {Array<string>} vulnerabilities Checked vulnerable household group IDs.
 * @property {string} commuteMode Commute mode ID.
 * @property {number} dailyKm Daily round-trip commute distance (km).
 * @property {string} cookingSource Cooking fuel/ventilation ID.
 * @property {string} homeDefense Active indoor air defense ID.
 * @property {string} budgetTier Selected budget tier (`free`, `diy`, `all`).
 * @property {string} [language] Advisory language code.
 */

/**
 * @typedef {object} ImpactMetrics
 * @property {number} indoorPm25Before Baseline indoor PM2.5 (`µg/m³`).
 * @property {number} indoorPm25After Post-choice indoor PM2.5 (`µg/m³`).
 * @property {number} indoorReductionPct Percentage indoor burden reduction.
 * @property {number} dailyLungExposureSavedUg Daily lung PM2.5 reduction (`µg`).
 * @property {number} cigaretteEquivalentsAvoided Daily cigarette-equivalents avoided.
 * @property {number} weeklyCo2SavedKg Weekly CO2 prevented (kg).
 * @property {number} weeklyPm25SavedMg Weekly tailpipe/cooking PM2.5 prevented (mg).
 * @property {Array<object>} availableChoices Simulator toggle options.
 * @property {Array<object>} budgetFilteredHacks Matching indoor air hacks.
 * @property {Array<string>} directHealthExplanation Grounded household health bullets.
 */

/**
 * @typedef {object} RoomCadrInput
 * @property {number} areaSqm Floor area in square meters (`6..120`).
 * @property {number} [ceilingM=2.8] Ceiling height in meters (`2.2..5.0`).
 * @property {number} [purifierCadr=0] Purifier clean air delivery rate in `m³/h` (`0..1200`).
 * @property {number} [targetAch=5] Target air changes per hour (`1..10`).
 */

/**
 * @typedef {object} RoomCadrMetrics
 * @property {number} areaSqm Validated room floor area (`m²`).
 * @property {number} ceilingM Validated ceiling height (`m`).
 * @property {number} purifierCadr Validated purifier CADR (`m³/h`).
 * @property {number} targetAch Target winter-smog air changes per hour.
 * @property {number} volumeM3 Computed room air volume (`m³`).
 * @property {number} targetCadrM3h Required CADR to reach target ACH (`m³/h`).
 * @property {number} effectiveAch Achieved air changes per hour.
 * @property {number} cadrDeficitM3h Additional CADR needed (`0` when target met).
 * @property {number|null} cleanTime90Min Minutes for 90% particulate decay, or `null` when CADR is `0`.
 * @property {boolean} needsCorsiBox True when purifier CADR falls below winter target.
 */

/**
 * @typedef {object} DaoProposal
 * @property {string} id Unique proposal identifier.
 * @property {string} title Sanitized neighborhood proposal title.
 * @property {string} category Clean-air category label.
 * @property {number} votesFor Support count.
 * @property {number} votesAgainst Opposition count.
 * @property {number} quorumTarget Votes required for quorum status.
 * @property {number} participants Joined neighborhood pledges.
 * @property {number} weeklyCo2Kg Weekly collective CO2 saved (kg).
 * @property {number} weeklyPm25Mg Weekly collective PM2.5 averted (mg).
 * @property {string} status `'Quorum Reached'` or `'Active'`.
 * @property {Array<{id: string, author: string, text: string}>} discussions Resident comments.
 */

export const API_CONFIG = deepFreeze({
  geminiHost: 'generativelanguage.googleapis.com',
  allowedOpenMeteoHosts: [
    'geocoding-api.open-meteo.com',
    'air-quality-api.open-meteo.com',
    'api.open-meteo.com',
  ],
  aiTimeoutMs: 9000,
  weatherTimeoutMs: 10000,
  maxPayloadBytes: 20480,
  maxCacheEntries: 50,
  cacheTtlMs: 600000,
  rateLimitWindowMs: 60000,
  rateLimitMaxRequests: 20,
  rateLimitMaxKeys: 5000,
  fatalHttpStatuses: [400, 401, 403],
  advisoryMaxTokens: 1400,
  advisoryTemp: 0.35,
  coachMaxTokens: 280,
  coachTemp: 0.3,
  minTokensBound: 64,
});

export const SMOG_THRESHOLDS = deepFreeze({
  minPblMeters: 50,
  maxAqi: 500,
  cleanWindowPm25Max: 25,
  safeWindowAqiMax: 180,
  cleanWindowAqiMax: 100,
  inversionScorePenalty: 1500,
  pmWindowWeight: 22,
  fallbackWindowStart: '13:00',
  fallbackWindowEnd: '15:00',
});

export const WEATHER_DEFAULTS = deepFreeze({
  defaultWindMs: 1.8,
  defaultHumidityPct: 65,
  defaultTempC: 18,
  forecastHours: 24,
  diurnalNightPbl: 260,
  diurnalMiddayPbl: 760,
  diurnalTransitionPbl: 460,
  windPblMultiplier: 75,
  windPblMaxBonus: 480,
  humidityThreshold: 80,
  humidityPenalty: 85,
  minPblFloor: 150,
  geocodingLimit: 6,
});

export const IMPACT_CONFIG = deepFreeze({
  maxCacheEntries: 50,
  baseResuspensionPm25: 8,
  minDailyKm: 2,
  maxDailyKm: 60,
  minCommuteVolM3: 0.4,
  maxCommuteVolM3: 2.5,
  commuteVolPerKm: 0.06,
  indoorPmFloor: 1.5,
  windowGainLocked: 0.38,
  windowGainUnlocked: 0.28,
  wetMopResuspensionFactor: 0.35,
  solidIncenseFactor: 0.62,
  inductionPmFactor: 0.18,
  existingFilterBonus: 0.25,
  newFilterReduction: 0.68,
  metroBlendExisting: 0.57,
  metroBlendSwap: 0.43,
  swappedDaysPerWeek: 3,
  cookingSwapCo2Kg: 2.1,
  cookingSwapPm25Mg: 450,
});

export const UI_LABELS = deepFreeze({
  askCoachDefault: 'Ask Coach',
  askCoachBusy: 'Thinking…',
  generatePlanDefault: 'Generate Personalized Plan',
  generatePlanBusy: 'Synthesizing Plan…',
  readAloudDefault: 'Read Advisory Aloud',
  readAloudBusy: 'Stop Reading',
  noCityMatch: 'No matching cities found.',
});
