import {
  BUDGET_TIERS, COMMUTE_MODES, COOKING_SOURCES, GEMINI_API_BASE,
  GEMINI_MODEL_PRIORITY, HOME_AIR_DEFENSES, SUPPORTED_LANGUAGES, VULNERABILITY_GROUPS,
} from './constants.js';
import { safeJSONParse, sanitizeInput, validateApiKey } from './security.js';

const AI_TIMEOUT_MS = 25000;
const FATAL_STATUSES = new Set([400, 401, 403]);

/** Private in-memory session key closure; never persisted to browser storage or cookies. */
let sessionApiKey = '';

/**
 * Sets or clears the optional in-memory BYOK Gemini API key.
 * @param {string} rawKey Candidate Gemini API key (empty string clears key).
 * @returns {{ok: boolean, active: boolean, message: string}} Status summary.
 */
export function setSessionApiKey(rawKey) {
  const cleaned = sanitizeInput(rawKey, 120);
  if (!cleaned) {
    sessionApiKey = '';
    return { ok: true, active: false, message: 'In-memory session key cleared; using server proxy if available.' };
  }
  if (!validateApiKey(cleaned)) {
    return { ok: false, active: sessionApiKey.length > 0, message: 'Invalid Gemini key format (20-100 alphanumeric, _ or - chars).' };
  }
  sessionApiKey = cleaned;
  return { ok: true, active: true, message: 'BYOK key active in memory for this tab session only.' };
}

/**
 * Clears the private in-memory Gemini API key.
 * @returns {void}
 */
export function clearSessionApiKey() {
  sessionApiKey = '';
}

/**
 * Reports whether an in-memory BYOK Gemini API key is currently set.
 * @returns {boolean} True if key is present in module closure.
 */
export function hasSessionApiKey() {
  return sessionApiKey.length > 0;
}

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
 * Builds verified numerical JSON context computed deterministically prior to Gemini invocation.
 * @param {object} airAnalysis Atmospheric analysis object.
 * @param {object} impact Impact simulation results.
 * @param {object} profile Household profile.
 * @returns {object} Compact verified payload for LLM grounding.
 */
export function buildVerifiedContext(airAnalysis, impact, profile) {
  const cur = airAnalysis?.current || {};
  const win = airAnalysis?.bestWindow || {};
  const city = airAnalysis?.city || {};
  const prof = profile || {};
  const imp = impact || {};
  return {
    location: `${city.name || 'Urban Area'}, ${city.country || ''}`.trim(),
    language: (SUPPORTED_LANGUAGES[prof.language] || SUPPORTED_LANGUAGES.en).label,
    budgetTier: (BUDGET_TIERS[prof.budgetTier] || BUDGET_TIERS.all).label,
    atmosphere: {
      usAqi: cur.usAqi, indiaNaqi: cur.indiaNaqi, category: cur.categoryLabel, pm25UgM3: cur.pm25,
      pm10UgM3: cur.pm10, no2UgM3: cur.no2, pblHeightM: cur.pblHeightM, windSpeedMs: cur.windSpeedMs,
      ventilationCoeffM2s: cur.ventilationCoeff, inversionLocked: Boolean(cur.inversionLocked),
      bestSafeWindow: `${win.startLabel || '13:00'}-${win.endLabel || '15:00'}`,
      bestWindowSafe: Boolean(win.isWindowSafe),
    },
    household: {
      vulnerableMembers: resolveVulnerabilityLabels(prof.vulnerabilities),
      commuteMode: (COMMUTE_MODES[prof.commuteMode] || COMMUTE_MODES.solo_car).label,
      dailyKm: Number(prof.dailyKm) || 12,
      cookingSource: (COOKING_SOURCES[prof.cookingSource] || COOKING_SOURCES.lpg_exhaust).label,
      homeDefense: (HOME_AIR_DEFENSES[prof.homeDefense] || HOME_AIR_DEFENSES.none).label,
    },
    verifiedImpact: {
      indoorPm25BeforeUgM3: imp.indoorPm25Before, indoorPm25AfterUgM3: imp.indoorPm25After,
      indoorReductionPct: imp.indoorReductionPct, dailyLungExposureSavedUg: imp.dailyLungExposureSavedUg,
      cigaretteEquivalentsAvoided: imp.cigaretteEquivalentsAvoided,
      weeklyCo2SavedKg: imp.weeklyCo2SavedKg, weeklyPm25SavedMg: imp.weeklyPm25SavedMg,
    },
  };
}

/**
 * Extracts text content from either proxy or direct Gemini response payloads.
 * @param {object} json Parsed response JSON.
 * @returns {string} Extracted text string.
 */
function extractReplyText(json) {
  const root = json.candidate ? json.candidate : json;
  const candidate = Array.isArray(root?.candidates) ? root.candidates[0] : null;
  const part = Array.isArray(candidate?.content?.parts) ? candidate.content.parts[0] : null;
  return typeof part?.text === 'string' ? part.text.trim() : '';
}

/**
 * Executes a single fetch with AbortController timeout and safe text parsing.
 * @param {string} url Target URL.
 * @param {object} headers Request headers.
 * @param {object} body Request JSON body.
 * @param {Function} fetchImpl Fetch implementation.
 * @param {AbortSignal} [externalSignal] Optional caller abort signal.
 * @returns {Promise<{ok: boolean, status: number, text: string, model?: string, error?: string}>} HTTP result.
 */
async function postJsonWithTimeout(url, headers, body, fetchImpl, externalSignal) {
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  externalSignal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);
  try {
    const res = await fetchImpl(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body), redirect: 'error', signal: controller.signal,
    });
    const json = safeJSONParse(await res.text(), {});
    return { ok: res.ok, status: res.status, text: extractReplyText(json), model: json.model, error: json?.error?.message || json?.error };
  } catch (err) {
    return { ok: false, status: 502, text: '', error: err?.name === 'AbortError' ? 'Gemini request timed out.' : 'Gemini endpoint unreachable.' };
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onAbort);
  }
}

/**
 * Executes a Gemini request either directly via in-memory BYOK key or `/api/gemini` proxy.
 * @param {object} requestBody Gemini `generateContent` body.
 * @param {Function} [fetchImpl=fetch] Fetch implementation.
 * @param {{mode?: string, signal?: AbortSignal}} [opts] Optional proxy mode and abort signal.
 * @returns {Promise<{ok: boolean, text?: string, model?: string, error?: string}>} Result.
 */
async function executeGeminiRequest(requestBody, fetchImpl = fetch, opts = {}) {
  const { mode, signal } = opts;
  if (!sessionApiKey) {
    const proxyBody = mode ? { ...requestBody, mode } : requestBody;
    const proxyRes = await postJsonWithTimeout('/api/gemini', {}, proxyBody, fetchImpl, signal);
    if (proxyRes.ok && proxyRes.text) { return { ok: true, model: proxyRes.model || GEMINI_MODEL_PRIORITY[0], text: proxyRes.text }; }
    return { ok: false, error: sanitizeInput(proxyRes.error || `Proxy HTTP ${proxyRes.status}`, 200) };
  }
  let lastError = 'Gemini request failed.';
  for (const model of GEMINI_MODEL_PRIORITY) {
    if (signal?.aborted) { return { ok: false, error: 'Gemini request cancelled.' }; }
    const res = await postJsonWithTimeout(`${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`, { 'x-goog-api-key': sessionApiKey }, requestBody, fetchImpl, signal);
    if (res.ok && res.text) { return { ok: true, model, text: res.text }; }
    lastError = sanitizeInput(res.error || `Gemini HTTP ${res.status}`, 200);
    if (FATAL_STATUSES.has(res.status)) { return { ok: false, error: lastError }; }
  }
  return { ok: false, error: lastError };
}

/**
 * Sanitizes an array of structured AI records uniformly using field limits.
 * @param {Array<object>} rows Raw AI JSON objects.
 * @param {number} maxItems Maximum items to retain.
 * @param {Object<string, [string, number]>} spec Field mapping `{ targetKey: [fallback, maxLen] }`.
 * @returns {Array<object>} Sanitized items.
 */
function sanitizeStructuredRows(rows, maxItems, spec) {
  const list = Array.isArray(rows) ? rows : [];
  const out = [];
  for (let i = 0; i < Math.min(list.length, maxItems); i += 1) {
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
 * Builds deterministic daily timeline steps grounded in verified PBL and window metrics.
 * @param {object} cur Current atmospheric telemetry.
 * @param {object} win Best 2-hour dispersion window.
 * @param {object} impact Deterministic impact simulation result.
 * @returns {Array<object>} Four routine phases.
 */
function buildDeterministicTimeline(cur, win, impact) {
  const winLabel = `${win.startLabel || '13:00'}–${win.endLabel || '15:00'}`;
  return [
    { phase: 'Morning Inversion Lock', window: '06:00–10:00', action: cur.inversionLocked ? 'Keep windows sealed and postpone outdoor exertion.' : 'Check haze before opening windows.', why: `PBL is ${cur.pblHeightM}m; VC ${cur.ventilationCoeff} m²/s.` },
    { phase: 'Midday Safe Window', window: winLabel, action: win.isWindowSafe ? 'Cross-ventilate home briefly during peak mixing.' : 'Limit airing to 10 min with filtration active.', why: win.reason || 'Best 2h dispersion window.' },
    { phase: 'Afternoon Commute', window: '16:00–19:00', action: 'Use 5m green-buffered side streets and transit/carpool options.', why: `Saves ${impact.weeklyCo2SavedKg} kg CO2/week.` },
    { phase: 'Evening Smog Defense', window: '19:30–23:00', action: 'Wet-mop floors, stop incense/dhoop, run kitchen exhaust.', why: `Lowers indoor PM2.5 ${impact.indoorPm25Before} -> ${impact.indoorPm25After} µg/m³.` },
  ];
}

/**
 * Generates an honest deterministic fallback advisory when Gemini is unconfigured or offline.
 * @param {object} airAnalysis Verified atmospheric analysis.
 * @param {object} impact Verified impact simulation.
 * @param {object} profile Household profile.
 * @param {string} [statusNote] Reason live Gemini did not execute.
 * @returns {object} Structured advisory object.
 */
export function buildDeterministicFallbackAdvisory(airAnalysis, impact, profile, statusNote = '') {
  const city = airAnalysis?.city?.name || 'your city';
  const cur = airAnalysis?.current || {};
  const win = airAnalysis?.bestWindow || {};
  const audience = resolveVulnerabilityLabels(profile?.vulnerabilities).join(', ');
  const hacks = (impact?.budgetFilteredHacks || []).map((item) => ({
    tier: `${item.tier.toUpperCase()} (${item.cost})`, title: item.title, steps: item.detail, impact: 'Deterministic baseline matched to your budget.',
  }));
  const breakdown = (impact?.directHealthExplanation || []).map((line, i) => ({
    habit: `Verified Protection #${i + 1}`, directImpact: line, familyBenefit: `Protects ${audience} at ${cur.pm25} µg/m³ ambient PM2.5.`,
  }));
  return {
    isLiveAi: false, modelUsed: 'deterministic-baseline',
    statusNote: statusNote || 'Add a Gemini API key in header (or configure GEMINI_API_KEY on Vercel) for live GenAI personalization.',
    headline: `${city}: US AQI ${cur.usAqi} (${cur.categoryLabel}) — Protect ${audience}`,
    routineTimeline: buildDeterministicTimeline(cur, win, impact),
    indoorHacks: hacks,
    sustainableImpactBreakdown: breakdown,
    whatsappSummary: `BreatheSafe Update — ${city}\nLive AQI: ${cur.usAqi} (India NAQI ${cur.indiaNaqi}) | PM2.5: ${cur.pm25} ug/m3\nStatus: ${cur.inversionStatusLabel}\nBest Window: ${win.startLabel || '13:00'}-${win.endLabel || '15:00'}\nImpact: Indoor PM2.5 ${impact.indoorPm25Before} -> ${impact.indoorPm25After} ug/m3 (${impact.cigaretteEquivalentsAvoided} cig-eq/day avoided).`,
  };
}

/**
 * Generates live structured GenAI advisory grounded strictly in verified atmospheric/impact JSON.
 * @param {object} airAnalysis Verified atmospheric analysis.
 * @param {object} impact Verified impact calculations.
 * @param {object} profile Household profile.
 * @param {Function} [fetchImpl=fetch] Fetch implementation.
 * @returns {Promise<object>} Normalized live AI or deterministic fallback advisory.
 */
export async function generateLiveAdvisory(airAnalysis, impact, profile, fetchImpl = fetch) {
  const verified = buildVerifiedContext(airAnalysis, impact, profile);
  const requestBody = {
    systemInstruction: { parts: [{ text: 'You are BreatheSafe Urban AI. Use ONLY exact numbers from verified_data JSON; never invent calculations. Reply in the requested language as strict JSON with keys: headline, routineTimeline (4 objects: phase, window, action, why), indoorHacks (tier, title, steps, impact matching budgetTier), sustainableImpactBreakdown (habit, directImpact, familyBenefit), whatsappSummary (plain text).' }] },
    contents: [{ role: 'user', parts: [{ text: `verified_data: ${JSON.stringify(verified)}` }] }],
    generationConfig: { temperature: 0.3, maxOutputTokens: 1400, responseMimeType: 'application/json' },
  };
  const res = await executeGeminiRequest(requestBody, fetchImpl);
  const parsed = res.ok && res.text ? safeJSONParse(res.text, null) : null;
  if (!parsed || !Array.isArray(parsed.routineTimeline) || parsed.routineTimeline.length === 0) {
    return buildDeterministicFallbackAdvisory(airAnalysis, impact, profile, res.error || 'Gemini returned non-JSON; showing deterministic baseline.');
  }
  const fallback = buildDeterministicFallbackAdvisory(airAnalysis, impact, profile);
  return {
    isLiveAi: true, modelUsed: res.model,
    statusNote: `Synthesized live by ${res.model} using verified Open-Meteo & deterministic engine metrics.`,
    headline: sanitizeInput(parsed.headline || fallback.headline, 180),
    routineTimeline: sanitizeStructuredRows(parsed.routineTimeline, 4, { phase: ['Routine', 60], window: ['', 40], action: ['', 260], why: ['', 240] }),
    indoorHacks: sanitizeStructuredRows(parsed.indoorHacks, 6, { tier: ['Recommended', 40], title: ['Air Hack', 90], steps: ['', 260], impact: ['', 180] }),
    sustainableImpactBreakdown: sanitizeStructuredRows(parsed.sustainableImpactBreakdown, 6, { habit: ['Habit', 80], directImpact: ['', 220], familyBenefit: ['', 220] }),
    whatsappSummary: sanitizeInput(parsed.whatsappSummary || '', 900) || fallback.whatsappSummary,
  };
}

/**
 * Answers a family's follow-up question via live Gemini grounded in current AQI + PBL state.
 * @param {string} rawQuestion User question.
 * @param {object} airAnalysis Verified atmospheric analysis.
 * @param {object} impact Verified impact calculations.
 * @param {object} profile Household profile.
 * @param {Function} [fetchImpl=fetch] Fetch implementation.
 * @param {AbortSignal} [signal] Optional request abort signal.
 * @returns {Promise<{answer: string, isLiveAi: boolean, modelUsed: string}>} Grounded answer.
 */
export async function askBreatheSafeCoach(rawQuestion, airAnalysis, impact, profile, fetchImpl = fetch, signal = undefined) {
  const question = sanitizeInput(rawQuestion, 320);
  if (!question) { return { answer: 'Enter a specific question about outdoor timing, commute, or indoor air defense.', isLiveAi: false, modelUsed: 'validation' }; }
  const verified = buildVerifiedContext(airAnalysis, impact, profile);
  const requestBody = {
    systemInstruction: { parts: [{ text: 'You are BreatheSafe Coach. Answer concisely in 2-4 sentences using ONLY verified_data numbers in the requested language, prioritizing vulnerable family members.' }] },
    contents: [{ role: 'user', parts: [{ text: `verified_data: ${JSON.stringify(verified)}\nquestion: ${question}` }] }],
    generationConfig: { temperature: 0.3, maxOutputTokens: 280, responseMimeType: 'text/plain' },
  };
  const res = await executeGeminiRequest(requestBody, fetchImpl, { mode: 'coach', signal });
  if (res.ok && res.text) {
    return { answer: sanitizeInput(res.text, 1200), isLiveAi: true, modelUsed: res.model };
  }
  const cur = airAnalysis?.current || {};
  const win = airAnalysis?.bestWindow || {};
  return {
    isLiveAi: false, modelUsed: 'deterministic-baseline',
    answer: `Live Gemini unavailable (${res.error}). Verified reading for ${verified.location}: US AQI ${cur.usAqi} (PM2.5 ${cur.pm25} µg/m³), ${cur.inversionStatusLabel}. Prefer ${win.startLabel || '13:00'}-${win.endLabel || '15:00'} for brief mixing.`,
  };
}
