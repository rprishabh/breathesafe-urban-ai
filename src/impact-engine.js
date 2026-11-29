import {
  BUDGET_TIERS, COMMUTE_MODES, COOKING_SOURCES, HOME_AIR_DEFENSES,
  INDOOR_HACKS_CATALOG, SCIENTIFIC_BASELINES, SIMULATOR_CHOICES, VULNERABILITY_GROUPS,
} from './constants.js';

const MAX_IMPACT_CACHE = 50;
const BASE_RESUSPENSION_PM25 = 8;
const TIER_ALLOWANCES = Object.freeze({
  free: new Set(['free']),
  diy: new Set(['free', 'diy']),
  all: new Set(['free', 'diy', 'upgrade']),
});

/** @type {Map<string, object>} */
const impactCache = new Map();

/**
 * Clears memoized impact calculation cache (used in tests).
 * @returns {void}
 */
export function clearImpactCache() {
  impactCache.clear();
}

/**
 * Rounds a number to specified decimal places.
 * @param {number} value Input number.
 * @param {number} [decimals=1] Precision (`1` or `2`).
 * @returns {number} Rounded number.
 */
function roundDec(value, decimals = 1) {
  const factor = decimals === 2 ? 100 : 10;
  return Math.round(value * factor) / factor;
}

/**
 * Normalizes a household profile object with deterministic defaults.
 * @param {object} [rawProfile] Partial household profile.
 * @returns {object} Complete safe profile object.
 */
function normalizeProfile(rawProfile) {
  return {
    vulnerabilities: Array.isArray(rawProfile?.vulnerabilities) ? rawProfile.vulnerabilities : [],
    commuteMode: rawProfile?.commuteMode || 'solo_car',
    dailyKm: Number(rawProfile?.dailyKm) || 12,
    cookingSource: rawProfile?.cookingSource || 'lpg_exhaust',
    homeDefense: rawProfile?.homeDefense || 'none',
    budgetTier: rawProfile?.budgetTier || 'all',
  };
}

/**
 * Builds a deterministic cache key for impact calculations.
 * @param {object} airAnalysis Atmospheric analysis state.
 * @param {object} profile Normalized household profile.
 * @param {Set<string>} choiceSet Selected simulator choice IDs.
 * @returns {string} Cache key string.
 */
function buildImpactCacheKey(airAnalysis, profile, choiceSet) {
  const cur = airAnalysis?.current || {};
  return [
    Math.round((Number(cur.pm25) || 0) * 10),
    cur.inversionLocked ? 1 : 0,
    profile.commuteMode,
    profile.dailyKm,
    profile.cookingSource,
    profile.homeDefense,
    [...profile.vulnerabilities].sort().join(','),
    [...choiceSet].sort().join(','),
  ].join('|');
}

/**
 * Computes indoor PM2.5 before and after selected household interventions.
 * @param {number} outdoorPm25 Outdoor ambient PM2.5 (µg/m³).
 * @param {boolean} inversionLocked Whether winter inversion lock is active.
 * @param {object} profile Normalized household profile.
 * @param {Set<string>} choiceSet Selected simulator choice IDs.
 * @returns {{before: number, after: number}} Indoor PM2.5 metrics.
 */
function computeIndoorLevels(outdoorPm25, inversionLocked, profile, choiceSet) {
  const defense = HOME_AIR_DEFENSES[profile.homeDefense] || HOME_AIR_DEFENSES.none;
  const cooking = COOKING_SOURCES[profile.cookingSource] || COOKING_SOURCES.lpg_exhaust;
  const before = Math.max(1, roundDec(outdoorPm25 * defense.infiltrationRatio + cooking.indoorPmDelta + BASE_RESUSPENSION_PM25));

  const windowGain = choiceSet.has('safe_window_ventilation') ? (inversionLocked ? 0.38 : 0.28) : 0;
  const ingressFactor = defense.infiltrationRatio * (1 - windowGain);
  let cookingDelta = choiceSet.has('kitchen_exhaust_induction') ? cooking.indoorPmDelta * 0.18 : cooking.indoorPmDelta;
  let resuspension = BASE_RESUSPENSION_PM25;
  if (choiceSet.has('wet_mop_no_incense')) {
    resuspension *= 0.35;
    cookingDelta *= profile.cookingSource === 'solid_incense' ? 0.62 : 1;
  }
  let totalAfter = outdoorPm25 * ingressFactor + cookingDelta + resuspension;
  if (choiceSet.has('corsi_hepa_filtration')) {
    const isFilteredHome = profile.homeDefense === 'hepa' || profile.homeDefense === 'corsi_rosenthal';
    totalAfter *= 1 - (isFilteredHome ? 0.25 : 0.68);
  }
  return { before, after: Math.max(1.5, Math.min(before, roundDec(totalAfter))) };
}

/**
 * Computes daily commute PM2.5 inhaled and weekly emissions prevented.
 * @param {number} outdoorPm25 Outdoor ambient PM2.5 (µg/m³).
 * @param {object} profile Normalized household profile.
 * @param {Set<string>} choiceSet Selected simulator choice IDs.
 * @returns {object} Commute dose and weekly emissions saved.
 */
function computeCommuteAndEmissions(outdoorPm25, profile, choiceSet) {
  const mode = COMMUTE_MODES[profile.commuteMode] || COMMUTE_MODES.solo_car;
  const metro = COMMUTE_MODES.metro_bus;
  const dailyKm = Math.min(60, Math.max(2, profile.dailyKm));
  const commuteVolM3 = Math.min(2.5, Math.max(0.4, dailyKm * 0.06));
  const commuteBeforeConc = outdoorPm25 * mode.exposureFactor;

  const swapTransit = choiceSet.has('metro_carpool_commute') && mode.exposureFactor > metro.exposureFactor;
  let commuteAfterConc = swapTransit ? commuteBeforeConc * 0.57 + outdoorPm25 * metro.exposureFactor * 0.43 : commuteBeforeConc;
  if (choiceSet.has('green_buffered_route')) {
    commuteAfterConc *= SCIENTIFIC_BASELINES.greenBufferExposureFactor;
  }

  let weeklyCo2SavedKg = 0;
  let weeklyPm25SavedMg = 0;
  if (choiceSet.has('metro_carpool_commute') && mode.co2KgPerKm > metro.co2KgPerKm) {
    weeklyCo2SavedKg += (mode.co2KgPerKm - metro.co2KgPerKm) * dailyKm * 3;
    weeklyPm25SavedMg += (mode.pm25MgPerKm - metro.pm25MgPerKm) * dailyKm * 3;
  }
  if (choiceSet.has('kitchen_exhaust_induction') && profile.cookingSource !== 'induction') {
    weeklyCo2SavedKg += 2.1;
    weeklyPm25SavedMg += 450;
  }
  return {
    commuteBeforeUg: commuteBeforeConc * commuteVolM3,
    commuteAfterUg: commuteAfterConc * commuteVolM3,
    commuteVolM3,
    weeklyCo2SavedKg: roundDec(Math.max(0, weeklyCo2SavedKg), 2),
    weeklyPm25SavedMg: Math.round(Math.max(0, weeklyPm25SavedMg)),
  };
}

/**
 * Generates household-specific direct health explanations grounded in checked groups.
 * @param {object} profile Normalized household profile.
 * @param {object} indoor Indoor before/after PM2.5 metrics.
 * @param {number} cigAvoided Cigarette equivalents avoided.
 * @param {Set<string>} choiceSet Selected choice IDs.
 * @returns {Array<string>} Grounded health impact statements.
 */
function buildHealthExplanations(profile, indoor, cigAvoided, choiceSet) {
  const dropPct = indoor.before > 0 ? Math.round(((indoor.before - indoor.after) / indoor.before) * 100) : 0;
  const notes = [
    `Indoor PM2.5 drops from ${indoor.before} to ${indoor.after} µg/m³ (-${dropPct}%), sparing ${cigAvoided} cigarette-equivalents/day per resident (22 µg/m³ = 1 cig/day).`,
  ];
  for (const key of profile.vulnerabilities) {
    if (VULNERABILITY_GROUPS[key]) {
      notes.push(`${VULNERABILITY_GROUPS[key].label}: ${VULNERABILITY_GROUPS[key].note}`);
    }
  }
  if (choiceSet.has('green_buffered_route')) {
    notes.push('Green-buffered route (>=5m from arterial traffic) lowers roadside ultrafine particle inhalation by up to 3x and corridor CO2 by 35%.');
  }
  return notes;
}

/**
 * Filters indoor air quality hacks by the user's selected budget tier.
 * @param {string} budgetTier Selected budget tier (`free`, `diy`, `all`).
 * @returns {Array<object>} Filtered hacks list.
 */
export function filterHacksByBudget(budgetTier) {
  const key = BUDGET_TIERS[budgetTier] ? budgetTier : 'all';
  const allowed = TIER_ALLOWANCES[key];
  const results = [];
  for (const hack of INDOOR_HACKS_CATALOG) {
    if (allowed.has(hack.tier)) {
      results.push(hack);
    }
  }
  return results;
}

/**
 * Computes deterministic indoor PM2.5, lung dose, cigarette equivalents, and weekly emission savings.
 * @param {object} airAnalysis Verified atmospheric analysis from `smog-engine.js`.
 * @param {object} profile Household profile.
 * @param {Array<string>|Set<string>} [selectedChoices=[]] Active choice IDs.
 * @returns {object} Deterministic impact breakdown.
 */
export function calculateChoiceImpact(airAnalysis, profile, selectedChoices = []) {
  const choiceSet = selectedChoices instanceof Set ? selectedChoices : new Set(selectedChoices);
  const safeProfile = normalizeProfile(profile);
  const cacheKey = buildImpactCacheKey(airAnalysis, safeProfile, choiceSet);
  const cached = impactCache.get(cacheKey);
  if (cached) {
    return cached;
  }
  const outdoorPm25 = Math.max(0, Number(airAnalysis?.current?.pm25) || 0);
  const indoor = computeIndoorLevels(outdoorPm25, Boolean(airAnalysis?.current?.inversionLocked), safeProfile, choiceSet);
  const commute = computeCommuteAndEmissions(outdoorPm25, safeProfile, choiceSet);
  const indoorVol = SCIENTIFIC_BASELINES.dailyInhalationM3 - commute.commuteVolM3;
  const savedUg = Math.round(Math.max(0, (indoor.before * indoorVol + commute.commuteBeforeUg) - (indoor.after * indoorVol + commute.commuteAfterUg)));
  const cigaretteEquivalentsAvoided = roundDec((savedUg / SCIENTIFIC_BASELINES.dailyInhalationM3) / SCIENTIFIC_BASELINES.cigaretteEquivalentUgM3, 2);

  const result = {
    indoorPm25Before: indoor.before,
    indoorPm25After: indoor.after,
    indoorReductionPct: indoor.before > 0 ? Math.round(((indoor.before - indoor.after) / indoor.before) * 100) : 0,
    dailyLungExposureSavedUg: savedUg,
    cigaretteEquivalentsAvoided,
    weeklyCo2SavedKg: commute.weeklyCo2SavedKg,
    weeklyPm25SavedMg: commute.weeklyPm25SavedMg,
    activeChoiceCount: choiceSet.size,
    availableChoices: SIMULATOR_CHOICES,
    budgetFilteredHacks: filterHacksByBudget(safeProfile.budgetTier),
    directHealthExplanation: buildHealthExplanations(safeProfile, indoor, cigaretteEquivalentsAvoided, choiceSet),
  };
  if (impactCache.size >= MAX_IMPACT_CACHE) {
    impactCache.delete(impactCache.keys().next().value);
  }
  impactCache.set(cacheKey, result);
  return result;
}
