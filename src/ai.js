import {
  buildDeterministicFallbackAdvisory,
  buildVerifiedContext,
  parseLiveAdvisoryResponse,
} from './ai-grounding.js';
import { API_CONFIG, SMOG_THRESHOLDS } from './config.js';
import { GEMINI_API_BASE, GEMINI_MODEL_PRIORITY } from './constants.js';
import { SERVER_SYSTEM_PROMPTS } from './proxy-policy.js';
import { safeJSONParse, sanitizeInput, validateApiKey } from './security.js';

export { buildDeterministicFallbackAdvisory, buildVerifiedContext };

const FATAL_STATUSES = new Set(API_CONFIG.fatalHttpStatuses);
const TIMEOUT_SEC = Math.round(API_CONFIG.aiTimeoutMs / 1000);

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
    return {
      ok: true,
      active: false,
      message: 'In-memory session key cleared; using server proxy if available.',
    };
  }
  if (!validateApiKey(cleaned)) {
    return {
      ok: false,
      active: sessionApiKey.length > 0,
      message: 'Invalid Gemini key format (20-100 alphanumeric, _ or - chars).',
    };
  }
  sessionApiKey = cleaned;
  return {
    ok: true,
    active: true,
    message: 'BYOK key active in memory for this tab session only.',
  };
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
 * Executes a single HTTP JSON POST with AbortController timeout and safe text parsing.
 * @param {string} url Target URL.
 * @param {object} headers Request headers.
 * @param {object} body Request JSON payload.
 * @param {Function} fetchImpl Fetch implementation.
 * @param {AbortSignal} [externalSignal] Optional caller cancellation signal.
 * @returns {Promise<{ok: boolean, status: number, text: string, model?: string, error?: string}>} Response outcome.
 */
async function postJsonWithTimeout(url, headers, body, fetchImpl, externalSignal) {
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  externalSignal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), API_CONFIG.aiTimeoutMs);
  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      redirect: 'error',
      signal: controller.signal,
    });
    const json = safeJSONParse(await res.text(), {});
    return {
      ok: res.ok,
      status: res.status,
      text: extractReplyText(json),
      model: json.model,
      error: json?.error?.message || json?.error,
    };
  } catch (err) {
    const errMsg =
      err?.name === 'AbortError'
        ? `Gemini request timed out after ${TIMEOUT_SEC}s.`
        : 'Gemini endpoint unreachable.';
    return { ok: false, status: 502, text: '', error: errMsg };
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onAbort);
  }
}

/**
 * Executes a Gemini request either directly via in-memory BYOK key or `/api/gemini` proxy.
 * @param {object} requestBody Gemini `generateContent` payload.
 * @param {Function} [fetchImpl=fetch] Fetch implementation.
 * @param {{mode?: string, signal?: AbortSignal}} [opts={}] Optional proxy mode and abort signal.
 * @returns {Promise<{ok: boolean, text?: string, model?: string, error?: string}>} Result.
 */
async function executeGeminiRequest(requestBody, fetchImpl = fetch, opts = {}) {
  const { mode, signal } = opts;
  if (!sessionApiKey) {
    const proxyBody = {
      contents: requestBody.contents,
      generationConfig: requestBody.generationConfig,
      mode: mode === 'advisory' ? 'advisory' : 'coach',
    };
    const proxyRes = await postJsonWithTimeout('/api/gemini', {}, proxyBody, fetchImpl, signal);
    if (proxyRes.ok && proxyRes.text) {
      return { ok: true, model: proxyRes.model || GEMINI_MODEL_PRIORITY[0], text: proxyRes.text };
    }
    return {
      ok: false,
      error: sanitizeInput(proxyRes.error || `Proxy HTTP ${proxyRes.status}`, 200),
    };
  }
  const byokBody = {
    systemInstruction: {
      parts: [{ text: SERVER_SYSTEM_PROMPTS[mode === 'advisory' ? 'advisory' : 'coach'] }],
    },
    ...requestBody,
  };
  let lastError = 'Gemini request failed.';
  for (const model of GEMINI_MODEL_PRIORITY) {
    if (signal?.aborted) {
      return { ok: false, error: 'Gemini request cancelled.' };
    }
    const url = `${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`;
    const res = await postJsonWithTimeout(
      url,
      { 'x-goog-api-key': sessionApiKey },
      byokBody,
      fetchImpl,
      signal,
    );
    if (res.ok && res.text) {
      return { ok: true, model, text: res.text };
    }
    lastError = sanitizeInput(res.error || `Gemini HTTP ${res.status}`, 200);
    if (FATAL_STATUSES.has(res.status)) {
      return { ok: false, error: lastError };
    }
  }
  return { ok: false, error: lastError };
}

/**
 * Generates live structured GenAI advisory grounded strictly in verified atmospheric/impact JSON.
 * @param {import('./config.js').AtmosphericAnalysis} airAnalysis Verified atmospheric analysis.
 * @param {import('./config.js').ImpactMetrics} impact Verified impact calculations.
 * @param {import('./config.js').HouseholdProfile} profile Household profile.
 * @param {Function} [fetchImpl=fetch] Fetch implementation.
 * @returns {Promise<object>} Normalized live AI or deterministic fallback advisory.
 */
export async function generateLiveAdvisory(airAnalysis, impact, profile, fetchImpl = fetch) {
  const verified = buildVerifiedContext(airAnalysis, impact, profile);
  const requestBody = {
    contents: [{ role: 'user', parts: [{ text: `verified_data: ${JSON.stringify(verified)}` }] }],
    generationConfig: {
      temperature: API_CONFIG.advisoryTemp,
      maxOutputTokens: API_CONFIG.advisoryMaxTokens,
      responseMimeType: 'application/json',
    },
  };
  const res = await executeGeminiRequest(requestBody, fetchImpl, { mode: 'advisory' });
  const fallback = buildDeterministicFallbackAdvisory(airAnalysis, impact, profile);
  if (!res.ok) {
    return buildDeterministicFallbackAdvisory(airAnalysis, impact, profile, res.error);
  }
  const structured = parseLiveAdvisoryResponse(res.text, res.model, fallback);
  return (
    structured ||
    buildDeterministicFallbackAdvisory(
      airAnalysis,
      impact,
      profile,
      'Gemini returned non-JSON; showing deterministic baseline.',
    )
  );
}

/**
 * Answers a family's follow-up question via live Gemini grounded in current AQI + PBL state.
 * @param {string} rawQuestion User question.
 * @param {import('./config.js').AtmosphericAnalysis} airAnalysis Verified atmospheric analysis.
 * @param {import('./config.js').ImpactMetrics} impact Verified impact calculations.
 * @param {import('./config.js').HouseholdProfile} profile Household profile.
 * @param {Function} [fetchImpl=fetch] Fetch implementation.
 * @param {AbortSignal} [signal] Optional request abort signal.
 * @returns {Promise<{answer: string, isLiveAi: boolean, modelUsed: string}>} Grounded answer.
 */
export async function askBreatheSafeCoach(
  rawQuestion,
  airAnalysis,
  impact,
  profile,
  fetchImpl = fetch,
  signal = undefined,
) {
  const question = sanitizeInput(rawQuestion, 320);
  if (!question) {
    return {
      answer: 'Enter a specific question about outdoor timing, commute, or indoor air defense.',
      isLiveAi: false,
      modelUsed: 'validation',
    };
  }
  const verified = buildVerifiedContext(airAnalysis, impact, profile);
  const requestBody = {
    contents: [
      {
        role: 'user',
        parts: [{ text: `verified_data: ${JSON.stringify(verified)}\nquestion: ${question}` }],
      },
    ],
    generationConfig: {
      temperature: API_CONFIG.coachTemp,
      maxOutputTokens: API_CONFIG.coachMaxTokens,
      responseMimeType: 'text/plain',
    },
  };
  const res = await executeGeminiRequest(requestBody, fetchImpl, { mode: 'coach', signal });
  if (res.ok && res.text) {
    return { answer: sanitizeInput(res.text, 1200), isLiveAi: true, modelUsed: res.model };
  }
  const cur = /** @type {Partial<import('./config.js').CurrentTelemetry>} */ (
    airAnalysis?.current || {}
  );
  const win = /** @type {Partial<import('./config.js').VentilationWindow>} */ (
    airAnalysis?.bestWindow || {}
  );
  const start = win.startLabel || SMOG_THRESHOLDS.fallbackWindowStart;
  const end = win.endLabel || SMOG_THRESHOLDS.fallbackWindowEnd;
  return {
    isLiveAi: false,
    modelUsed: 'deterministic-baseline',
    answer: `Live Gemini unavailable (${res.error}). Verified reading for ${verified.location}: US AQI ${cur.usAqi} (PM2.5 ${cur.pm25} µg/m³), ${cur.inversionStatusLabel}. Prefer ${start}-${end} for brief mixing.`,
  };
}
