import { SMOG_THRESHOLDS } from './config.js';
import {
  BUDGET_TIERS,
  COMMUTE_MODES,
  COOKING_SOURCES,
  HOME_AIR_DEFENSES,
  SUPPORTED_LANGUAGES,
  VULNERABILITY_GROUPS,
} from './constants.js';
import { safeJSONParse, sanitizeInput } from './security.js';

/**
 * Resolves readable labels for checked household vulnerability keys.
 * @param {Array<string>} rawVulns Checked vulnerability identifiers.
 * @returns {Array<string>} Human-readable vulnerability labels.
 */
function resolveVulnerabilityLabels(rawVulns) {
  const labels = [];
  for (const key of Array.isArray(rawVulns) ? rawVulns : []) {
    if (VULNERABILITY_GROUPS[key]) {
      labels.push(VULNERABILITY_GROUPS[key].label);
    }
  }
  return labels.length > 0 ? labels : ['General Urban Family'];
}

/**
 * Extracts verified atmospheric context fields for Gemini grounding.
 * @param {object} cur Current telemetry readings.
 * @param {object} win Best 2-hour dispersion window.
 * @returns {object} Compact atmospheric telemetry payload.
 */
function buildAtmosphereContext(cur, win) {
  const start = win.startLabel || SMOG_THRESHOLDS.fallbackWindowStart;
  const end = win.endLabel || SMOG_THRESHOLDS.fallbackWindowEnd;
  return {
    usAqi: cur.usAqi,
    indiaNaqi: cur.indiaNaqi,
    category: cur.categoryLabel,
    pm25UgM3: cur.pm25,
    pm10UgM3: cur.pm10,
    no2UgM3: cur.no2,
    pblHeightM: cur.pblHeightM,
    windSpeedMs: cur.windSpeedMs,
    ventilationCoeffM2s: cur.ventilationCoeff,
    inversionLocked: Boolean(cur.inversionLocked),
    bestSafeWindow: `${start}-${end}`,
    bestWindowSafe: Boolean(win.isWindowSafe),
  };
}

/**
 * Extracts verified household profile labels for Gemini grounding.
 * @param {object} prof Household lifestyle profile.
 * @returns {object} Household summary object.
 */
function buildHouseholdContext(prof) {
  return {
    vulnerableMembers: resolveVulnerabilityLabels(prof.vulnerabilities),
    commuteMode: (COMMUTE_MODES[prof.commuteMode] || COMMUTE_MODES.solo_car).label,
    dailyKm: Number(prof.dailyKm) || 12,
    cookingSource: (COOKING_SOURCES[prof.cookingSource] || COOKING_SOURCES.lpg_exhaust).label,
    homeDefense: (HOME_AIR_DEFENSES[prof.homeDefense] || HOME_AIR_DEFENSES.none).label,
  };
}

/**
 * Builds verified numerical JSON context computed deterministically prior to Gemini invocation.
 * @param {import('./config.js').AtmosphericAnalysis} airAnalysis Atmospheric analysis object.
 * @param {import('./config.js').ImpactMetrics} impact Impact simulation results.
 * @param {import('./config.js').HouseholdProfile} profile Household profile.
 * @returns {object} Compact verified payload for LLM grounding.
 */
export function buildVerifiedContext(airAnalysis, impact, profile) {
  const cur = /** @type {Partial<import('./config.js').CurrentTelemetry>} */ (
    airAnalysis?.current || {}
  );
  const win = /** @type {Partial<import('./config.js').VentilationWindow>} */ (
    airAnalysis?.bestWindow || {}
  );
  const city = /** @type {Partial<import('./config.js').CityLocation>} */ (airAnalysis?.city || {});
  const prof = /** @type {Partial<import('./config.js').HouseholdProfile>} */ (profile || {});
  const imp = /** @type {Partial<import('./config.js').ImpactMetrics>} */ (impact || {});
  return {
    location: `${city.name || 'Urban Area'}, ${city.country || ''}`.trim(),
    language: (SUPPORTED_LANGUAGES[prof.language] || SUPPORTED_LANGUAGES.en).label,
    budgetTier: (BUDGET_TIERS[prof.budgetTier] || BUDGET_TIERS.all).label,
    atmosphere: buildAtmosphereContext(cur, win),
    household: buildHouseholdContext(prof),
    verifiedImpact: {
      indoorPm25BeforeUgM3: imp.indoorPm25Before,
      indoorPm25AfterUgM3: imp.indoorPm25After,
      indoorReductionPct: imp.indoorReductionPct,
      dailyLungExposureSavedUg: imp.dailyLungExposureSavedUg,
      cigaretteEquivalentsAvoided: imp.cigaretteEquivalentsAvoided,
      weeklyCo2SavedKg: imp.weeklyCo2SavedKg,
      weeklyPm25SavedMg: imp.weeklyPm25SavedMg,
    },
  };
}

/**
 * Sanitizes an array of structured AI records uniformly using field limits.
 * @param {Array<object>} rows Raw AI JSON objects.
 * @param {number} maxItems Maximum items to retain.
 * @param {Object<string, [string, number]>} spec Field limits `{ key: [fallback, maxLen] }`.
 * @returns {Array<object>} Sanitized objects.
 */
export function sanitizeStructuredRows(rows, maxItems, spec) {
  const list = Array.isArray(rows) ? rows : [];
  const limit = Math.min(list.length, maxItems);
  const out = [];
  for (let i = 0; i < limit; i += 1) {
    const row = list[i] || {};
    const clean = {};
    for (const [key, [fallback, len]] of Object.entries(spec)) {
      clean[key] = sanitizeInput(row[key] || fallback, len);
    }
    out.push(clean);
  }
  return out;
}

/**
 * Builds deterministic daily timeline phases grounded in verified PBL and window metrics.
 * @param {object} cur Current atmospheric telemetry.
 * @param {object} win Best 2-hour dispersion window.
 * @param {import('./config.js').ImpactMetrics} impact Deterministic impact simulation result.
 * @returns {Array<object>} Four structured routine phases.
 */
function buildDeterministicTimeline(cur, win, impact) {
  const winLabel = `${win.startLabel || SMOG_THRESHOLDS.fallbackWindowStart}–${win.endLabel || SMOG_THRESHOLDS.fallbackWindowEnd}`;
  const morningAction = cur.inversionLocked
    ? 'Keep windows sealed and postpone outdoor exertion.'
    : 'Check local haze levels before opening windows.';
  const middayAction = win.isWindowSafe
    ? 'Cross-ventilate home briefly during peak mixing.'
    : 'Limit airing to 10 min with filtration active.';
  return [
    {
      phase: 'Morning Inversion Lock',
      window: '06:00–10:00',
      action: morningAction,
      why: `PBL is ${cur.pblHeightM}m; VC ${cur.ventilationCoeff} m²/s.`,
    },
    {
      phase: 'Midday Safe Window',
      window: winLabel,
      action: middayAction,
      why: win.reason || 'Best 2h dispersion window.',
    },
    {
      phase: 'Afternoon Commute',
      window: '16:00–19:00',
      action: 'Use 5m green-buffered side streets and transit/carpool options.',
      why: `Saves ${impact.weeklyCo2SavedKg} kg CO2/week.`,
    },
    {
      phase: 'Evening Smog Defense',
      window: '19:30–23:00',
      action: 'Wet-mop floors, stop incense/dhoop, run kitchen exhaust.',
      why: `Lowers indoor PM2.5 ${impact.indoorPm25Before} -> ${impact.indoorPm25After} µg/m³.`,
    },
  ];
}

/**
 * Generates an honest deterministic fallback advisory when Gemini is unavailable.
 * @param {import('./config.js').AtmosphericAnalysis} airAnalysis Verified atmospheric analysis.
 * @param {import('./config.js').ImpactMetrics} impact Verified impact simulation.
 * @param {import('./config.js').HouseholdProfile} profile Household profile.
 * @param {string} [statusNote=''] Optional reason live Gemini did not execute.
 * @returns {object} Structured fallback advisory object.
 */
export function buildDeterministicFallbackAdvisory(airAnalysis, impact, profile, statusNote = '') {
  const city = airAnalysis?.city?.name || 'your city';
  const cur = /** @type {Partial<import('./config.js').CurrentTelemetry>} */ (
    airAnalysis?.current || {}
  );
  const win = /** @type {Partial<import('./config.js').VentilationWindow>} */ (
    airAnalysis?.bestWindow || {}
  );
  const audience = resolveVulnerabilityLabels(profile?.vulnerabilities).join(', ');
  const hacks = (impact?.budgetFilteredHacks || []).map((item) => ({
    tier: `${item.tier.toUpperCase()} (${item.cost})`,
    title: item.title,
    steps: item.detail,
    impact: 'Deterministic baseline matched to your budget.',
  }));
  const breakdown = (impact?.directHealthExplanation || []).map((line, i) => ({
    habit: `Verified Protection #${i + 1}`,
    directImpact: line,
    familyBenefit: `Protects ${audience} at ${cur.pm25} µg/m³ ambient PM2.5.`,
  }));
  const winRange = `${win.startLabel || SMOG_THRESHOLDS.fallbackWindowStart}-${win.endLabel || SMOG_THRESHOLDS.fallbackWindowEnd}`;
  return {
    isLiveAi: false,
    modelUsed: 'deterministic-baseline',
    statusNote:
      statusNote ||
      'Add an optional Gemini API key in header (or configure Vercel proxy) for live GenAI personalization.',
    headline: `${city}: US AQI ${cur.usAqi} (${cur.categoryLabel}) — Protect ${audience}`,
    routineTimeline: buildDeterministicTimeline(cur, win, impact),
    indoorHacks: hacks,
    sustainableImpactBreakdown: breakdown,
    whatsappSummary: `BreatheSafe Update — ${city}\nLive AQI: ${cur.usAqi} (India NAQI ${cur.indiaNaqi}) | PM2.5: ${cur.pm25} ug/m3\nStatus: ${cur.inversionStatusLabel}\nBest Window: ${winRange}\nImpact: Indoor PM2.5 ${impact.indoorPm25Before} -> ${impact.indoorPm25After} ug/m3 (${impact.cigaretteEquivalentsAvoided} cig-eq/day avoided).`,
  };
}

/**
 * Strips leading/trailing markdown code fences around JSON payloads returned by models.
 * @param {string} rawText Raw response text.
 * @returns {string} Unwrapped JSON candidate text.
 */
function stripMarkdownFences(rawText) {
  return String(rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

/**
 * Sanitizes multi-line bulletin text while preserving explicit `\n` line breaks.
 * @param {*} rawText Candidate text value.
 * @param {number} [maxLength=900] Maximum retained character count.
 * @returns {string} Sanitized multi-line text.
 */
export function sanitizeMultiline(rawText, maxLength = 900) {
  if (rawText === null || rawText === undefined) {
    return '';
  }
  const normalized = String(rawText)
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return normalized.slice(0, maxLength);
}

/**
 * Parses and sanitizes raw Gemini JSON advisory output, falling back on malformed JSON.
 * @param {string} rawText Raw Gemini reply text.
 * @param {string} modelUsed Model identifier that answered.
 * @param {object} fallback Deterministic fallback advisory.
 * @returns {object} Safe structured advisory payload.
 */
export function parseLiveAdvisoryResponse(rawText, modelUsed, fallback) {
  const cleanedJson = stripMarkdownFences(rawText);
  const parsed = cleanedJson ? safeJSONParse(cleanedJson, null) : null;
  if (!parsed || !Array.isArray(parsed.routineTimeline) || parsed.routineTimeline.length === 0) {
    return null;
  }
  return {
    isLiveAi: true,
    modelUsed,
    statusNote: `Synthesized live by ${modelUsed} using verified Open-Meteo & deterministic engine metrics.`,
    headline: sanitizeInput(parsed.headline || fallback.headline, 180),
    routineTimeline: sanitizeStructuredRows(parsed.routineTimeline, 4, {
      phase: ['Routine', 60],
      window: ['', 40],
      action: ['', 260],
      why: ['', 240],
    }),
    indoorHacks: sanitizeStructuredRows(parsed.indoorHacks, 6, {
      tier: ['Recommended', 40],
      title: ['Air Hack', 90],
      steps: ['', 260],
      impact: ['', 180],
    }),
    sustainableImpactBreakdown: sanitizeStructuredRows(parsed.sustainableImpactBreakdown, 6, {
      habit: ['Habit', 80],
      directImpact: ['', 220],
      familyBenefit: ['', 220],
    }),
    whatsappSummary:
      sanitizeMultiline(parsed.whatsappSummary || '', 900) || fallback.whatsappSummary,
  };
}
