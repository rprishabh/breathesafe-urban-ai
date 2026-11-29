import { API_CONFIG } from '../src/config.js';
import { GEMINI_API_BASE, GEMINI_MODEL_PRIORITY } from '../src/constants.js';
import {
  createRateLimiter,
  extractClientIp,
  parseJsonObject,
  redactErrorText,
  sendJson,
  SERVER_SYSTEM_PROMPTS,
  validateRequestOrigin,
} from '../src/proxy-policy.js';
import { safeJSONParse, sanitizeInput } from '../src/security.js';

const ALLOWED_MODELS = new Set(GEMINI_MODEL_PRIORITY);
const FATAL_STATUSES = new Set(API_CONFIG.fatalHttpStatuses);
const MAX_TURNS = 6;
const MAX_TURN_TEXT_LEN = 8000;
const TIMEOUT_SEC = Math.round(API_CONFIG.aiTimeoutMs / 1000);
const defaultRateLimiter = createRateLimiter();

/**
 * Validates HTTP method, Content-Type, and Content-Length before reading payload.
 * @param {object} req Incoming HTTP request object.
 * @returns {{ok: boolean, status?: number, error?: string}} Header validation outcome.
 */
export function validateProxyHeaders(req) {
  if (String(req?.method || '').toUpperCase() !== 'POST') {
    return { ok: false, status: 405, error: 'Method Not Allowed. Use POST.' };
  }
  const headers = req?.headers || {};
  const contentType = String(
    headers['content-type'] || headers['Content-Type'] || '',
  ).toLowerCase();
  if (!contentType.includes('application/json')) {
    return { ok: false, status: 415, error: 'Unsupported Media Type. Expected application/json.' };
  }
  const contentLength = Number(headers['content-length'] || 0);
  if (Number.isFinite(contentLength) && contentLength >= API_CONFIG.maxPayloadBytes) {
    return { ok: false, status: 413, error: 'Payload Too Large. Request must be under 20 KB.' };
  }
  return { ok: true };
}

/**
 * Reads and size-bounds an HTTP request body (< 20 KB) safely.
 * @param {object} req Incoming HTTP request object or stream.
 * @returns {Promise<{ok: boolean, data?: object, status?: number, error?: string}>} Parsed body or error.
 */
async function readBoundedBody(req) {
  if (req.body !== undefined) {
    let rawStr;
    try {
      rawStr = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
    } catch {
      return { ok: false, status: 400, error: 'Malformed JSON object body.' };
    }
    if (!rawStr || Buffer.byteLength(rawStr, 'utf8') >= API_CONFIG.maxPayloadBytes) {
      return { ok: false, status: 413, error: 'Payload Too Large. Request must be under 20 KB.' };
    }
    return parseJsonObject(rawStr);
  }
  const chunks = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    totalBytes += buf.length;
    if (totalBytes >= API_CONFIG.maxPayloadBytes) {
      return { ok: false, status: 413, error: 'Payload Too Large. Request must be under 20 KB.' };
    }
    chunks.push(buf);
  }
  return parseJsonObject(Buffer.concat(chunks).toString('utf8'));
}

/**
 * Resolves ordered model fallback array, honoring optional allowlisted preferredModel.
 * @param {string} [preferred] Optional requested model identifier.
 * @returns {Array<string>} Ordered allowlisted model IDs.
 */
function resolveModelOrder(preferred) {
  if (typeof preferred === 'string' && ALLOWED_MODELS.has(preferred)) {
    return [preferred, ...GEMINI_MODEL_PRIORITY.filter((m) => m !== preferred)];
  }
  return [...GEMINI_MODEL_PRIORITY];
}

/**
 * Resolves validated generationConfig parameters keyed strictly by proxy mode.
 * @param {object} body Parsed request payload.
 * @param {boolean} isCoach True when mode is interactive Coach Q&A.
 * @returns {{temperature: number, maxOutputTokens: number, responseMimeType: string}} Safe config.
 */
function resolveGenerationConfig(body, isCoach) {
  const defaultTokens = isCoach ? API_CONFIG.coachMaxTokens : API_CONFIG.advisoryMaxTokens;
  const defaultTemp = isCoach ? API_CONFIG.coachTemp : API_CONFIG.advisoryTemp;
  const mime = isCoach ? 'text/plain' : 'application/json';
  const rawMax = Number(body?.generationConfig?.maxOutputTokens);
  const validMax =
    Number.isFinite(rawMax) &&
    rawMax >= API_CONFIG.minTokensBound &&
    rawMax <= API_CONFIG.advisoryMaxTokens;
  const rawTemp = Number(body?.generationConfig?.temperature);
  const validTemp = Number.isFinite(rawTemp) && rawTemp >= 0 && rawTemp <= 1;
  return {
    temperature: validTemp ? rawTemp : defaultTemp,
    maxOutputTokens: validMax ? Math.round(rawMax) : defaultTokens,
    responseMimeType: mime,
  };
}

/**
 * Sanitizes incoming Gemini conversation turns cleanly.
 * @param {Array<object>} contents Raw contents turn list.
 * @returns {{ok: boolean, sanitizedContents?: Array<object>, error?: string}} Validated turns.
 */
function sanitizeContentTurns(contents) {
  if (!Array.isArray(contents) || contents.length === 0 || contents.length > MAX_TURNS) {
    return { ok: false, error: 'Invalid contents array.' };
  }
  const sanitizedContents = [];
  for (const turn of contents) {
    const text = sanitizeInput(turn?.parts?.[0]?.text || '', MAX_TURN_TEXT_LEN);
    if (!text) {
      return { ok: false, error: 'Empty prompt part is not allowed.' };
    }
    sanitizedContents.push({ role: turn?.role === 'model' ? 'model' : 'user', parts: [{ text }] });
  }
  return { ok: true, sanitizedContents };
}

/**
 * Shapes client payload into a Gemini request using strictly server-owned prompts.
 * @param {object} body Parsed request payload.
 * @returns {{ok: boolean, upstreamBody?: object, models?: Array<string>, error?: string}} Shaped payload.
 */
export function buildGeminiUpstreamBody(body) {
  const turns = sanitizeContentTurns(body?.contents);
  if (!turns.ok) {
    return turns;
  }
  const mode = body?.mode === 'advisory' ? 'advisory' : 'coach';
  const upstreamBody = {
    systemInstruction: { parts: [{ text: SERVER_SYSTEM_PROMPTS[mode] }] },
    contents: turns.sanitizedContents,
    generationConfig: resolveGenerationConfig(body, mode === 'coach'),
  };
  return { ok: true, upstreamBody, models: resolveModelOrder(body.preferredModel) };
}

/**
 * Issues a single timed Gemini REST call for one allowlisted HTTPS model endpoint.
 * @param {string} model Model identifier.
 * @param {string} apiKey Server-side Gemini API key.
 * @param {object} upstreamBody Request body.
 * @param {Function} fetchImpl Fetch implementation.
 * @returns {Promise<{ok: boolean, status: number, model: string, data?: object, error?: string}>} Attempt outcome.
 */
async function callSingleGeminiModel(model, apiKey, upstreamBody, fetchImpl) {
  const target = new URL(`${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`);
  if (target.protocol !== 'https:' || target.hostname !== API_CONFIG.geminiHost) {
    throw new Error('Blocked unapproved AI endpoint host.');
  }
  const controller = new AbortController();
  const timerId = setTimeout(() => controller.abort(), API_CONFIG.aiTimeoutMs);
  try {
    const response = await fetchImpl(target.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify(upstreamBody),
      redirect: 'error',
      signal: controller.signal,
    });
    const parsed = safeJSONParse(await response.text(), {});
    if (response.ok) {
      return { ok: true, status: 200, model, data: parsed };
    }
    const errMsg = parsed?.error?.message || `Upstream error ${response.status}`;
    return { ok: false, status: response.status, model, error: redactErrorText(errMsg) };
  } catch (err) {
    const isAbort = err?.name === 'AbortError';
    const msg = isAbort ? `Gemini timed out after ${TIMEOUT_SEC}s.` : 'Upstream fetch failed.';
    return { ok: false, status: isAbort ? 504 : 502, model, error: msg };
  } finally {
    clearTimeout(timerId);
  }
}

/**
 * Calls Google Gemini REST API across allowlisted active fallback models.
 * @param {string} apiKey Server-side Gemini API key.
 * @param {object} upstreamBody Validated Gemini request body.
 * @param {Array<string>} models Ordered model priority list.
 * @param {Function} fetchImpl Fetch implementation.
 * @returns {Promise<{ok: boolean, status: number, model?: string, data?: object, error?: string}>} Result.
 */
async function callGeminiCascade(apiKey, upstreamBody, models, fetchImpl) {
  /** @type {{ok: boolean, status: number, model?: string, data?: object, error?: string}} */
  let lastResult = { ok: false, status: 502, error: 'Gemini upstream unavailable.' };
  for (const model of models) {
    if (!ALLOWED_MODELS.has(model)) {
      continue;
    }
    lastResult = await callSingleGeminiModel(model, apiKey, upstreamBody, fetchImpl);
    if (lastResult.ok || FATAL_STATUSES.has(lastResult.status)) {
      return lastResult;
    }
  }
  return lastResult;
}

/** Reads body, validates schema/prompts, and dispatches Gemini cascade response. */
async function dispatchGeminiUpstream(req, res, apiKey, cors, ctx) {
  const bodyResult = await readBoundedBody(req);
  if (!bodyResult.ok) {
    return sendJson(res, bodyResult.status, { error: bodyResult.error }, cors);
  }
  const shaped = buildGeminiUpstreamBody(bodyResult.data);
  if (!shaped.ok) {
    return sendJson(res, 400, { error: shaped.error }, cors);
  }
  const result = await callGeminiCascade(apiKey, shaped.upstreamBody, shaped.models, ctx.fetchImpl);
  return sendJson(
    res,
    result.ok ? 200 : result.status,
    result.ok ? { model: result.model, candidate: result.data } : { error: result.error },
    cors,
  );
}

/**
 * Executes origin checks, rate limiting, header checks, and upstream Gemini cascade.
 * @param {object} req Incoming request.
 * @param {object} res Outgoing response.
 * @param {{fetchImpl: Function, resolveKey: Function, rateLimiter: object}} ctx Handler dependencies.
 * @returns {Promise<void>} Resolves once response is sent.
 */
async function handleGeminiRequest(req, res, ctx) {
  const originCheck = validateRequestOrigin(req);
  if (!originCheck.ok) {
    return sendJson(res, originCheck.status, { error: originCheck.error });
  }
  const cors = originCheck.corsOrigin || '';
  const headerCheck = validateProxyHeaders(req);
  if (!headerCheck.ok) {
    if (headerCheck.status === 405) {
      res.setHeader('Allow', 'POST');
    }
    return sendJson(res, headerCheck.status, { error: headerCheck.error }, cors);
  }
  const limit = ctx.rateLimiter.check(extractClientIp(req));
  res.setHeader('X-RateLimit-Remaining', String(limit.remaining));
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    return sendJson(res, 429, { error: 'Rate limit exceeded. Try again in 60s.' }, cors);
  }
  const apiKey = String(ctx.resolveKey() || '').trim();
  if (!apiKey) {
    return sendJson(
      res,
      503,
      { error: 'Server GEMINI_API_KEY is not configured. Use optional BYOK key in header.' },
      cors,
    );
  }
  return dispatchGeminiUpstream(req, res, apiKey, cors, ctx);
}

/**
 * Creates a configurable Vercel serverless handler for `/api/gemini`.
 * @param {object} [deps={}] Optional dependency overrides for unit testing.
 * @returns {Function} Request handler `(req, res) => Promise<void>`.
 */
export function createGeminiHandler(deps = {}) {
  const ctx = {
    fetchImpl: deps.fetchImpl || fetch,
    resolveKey:
      typeof deps.getApiKey === 'function' ? deps.getApiKey : () => process.env.GEMINI_API_KEY,
    rateLimiter: deps.rateLimiter || defaultRateLimiter,
  };
  return (req, res) => handleGeminiRequest(req, res, ctx);
}

export default createGeminiHandler();
