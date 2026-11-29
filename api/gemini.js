import { GEMINI_API_BASE, GEMINI_MODEL_PRIORITY } from '../src/constants.js';
import { safeJSONParse, sanitizeInput } from '../src/security.js';

const MAX_PAYLOAD_BYTES = 20480;
const UPSTREAM_TIMEOUT_MS = 25000;
const ALLOWED_MODELS = new Set(GEMINI_MODEL_PRIORITY);
const FATAL_STATUSES = new Set([400, 401, 403]);
const ALLOWED_GEMINI_HOST = 'generativelanguage.googleapis.com';

/**
 * Sets mandatory hardening headers on every proxy response.
 * @param {object} res HTTP/Vercel response object.
 * @returns {void}
 */
function applySecurityHeaders(res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
}

/**
 * Sends a standardized JSON error or success response.
 * @param {object} res Response object.
 * @param {number} status HTTP status code.
 * @param {object} payload JSON body object.
 * @returns {void}
 */
function sendJson(res, status, payload) {
  applySecurityHeaders(res);
  res.statusCode = status;
  if (typeof res.json === 'function') {
    res.json(payload);
    return;
  }
  res.end(JSON.stringify(payload));
}

/**
 * Redacts potential API key strings before returning upstream errors to clients.
 * @param {*} message Raw error message.
 * @returns {string} Safe sanitized message.
 */
function redactErrorText(message) {
  return sanitizeInput(String(message || '').replace(/AIza[A-Za-z0-9_-]{10,}/g, '[redacted]'), 200);
}

/**
 * Validates HTTP method and Content-Type header before reading payload.
 * @param {object} req HTTP request object.
 * @returns {{ok: boolean, status?: number, error?: string}} Validation outcome.
 */
export function validateProxyHeaders(req) {
  const method = String(req?.method || '').toUpperCase();
  if (method !== 'POST') {
    return { ok: false, status: 405, error: 'Method Not Allowed. Use POST.' };
  }
  const headers = req?.headers || {};
  const contentType = String(headers['content-type'] || headers['Content-Type'] || '').toLowerCase();
  if (!contentType.includes('application/json')) {
    return { ok: false, status: 415, error: 'Unsupported Media Type. Expected application/json.' };
  }
  const contentLength = Number(headers['content-length'] || 0);
  if (Number.isFinite(contentLength) && contentLength >= MAX_PAYLOAD_BYTES) {
    return { ok: false, status: 413, error: 'Payload Too Large. Request must be under 20 KB.' };
  }
  return { ok: true };
}

/**
 * Parses and validates pre-buffered `req.body` against the 20 KB size limit.
 * @param {string|object} rawBody Pre-parsed or string request body.
 * @returns {{ok: boolean, data?: object, status?: number, error?: string}} Validation outcome.
 */
function validatePrebufferedBody(rawBody) {
  const rawStr = typeof rawBody === 'string' ? rawBody : JSON.stringify(rawBody);
  if (Buffer.byteLength(rawStr, 'utf8') >= MAX_PAYLOAD_BYTES) {
    return { ok: false, status: 413, error: 'Payload Too Large. Request must be under 20 KB.' };
  }
  const parsed = safeJSONParse(rawStr, null);
  return parsed && !Array.isArray(parsed) ? { ok: true, data: parsed } : { ok: false, status: 400, error: 'Malformed JSON object body.' };
}

/**
 * Reads and size-bounds the request body (< 20 KB) without trusting raw globals.
 * @param {object} req HTTP request object.
 * @returns {Promise<{ok: boolean, data?: object, status?: number, error?: string}>} Parsed body or error.
 */
async function readBoundedBody(req) {
  if (req.body !== undefined) {
    return validatePrebufferedBody(req.body);
  }
  const chunks = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    totalBytes += buf.length;
    if (totalBytes >= MAX_PAYLOAD_BYTES) {
      return { ok: false, status: 413, error: 'Payload Too Large. Request must be under 20 KB.' };
    }
    chunks.push(buf);
  }
  const parsed = safeJSONParse(Buffer.concat(chunks).toString('utf8'), null);
  return parsed && !Array.isArray(parsed) ? { ok: true, data: parsed } : { ok: false, status: 400, error: 'Malformed JSON object body.' };
}

/**
 * Resolves ordered model fallback array, honoring optional allowlisted preferredModel.
 * @param {string} [preferred] Optional requested model name.
 * @returns {string[]} Allowlisted priority sequence.
 */
function resolveModelOrder(preferred) {
  if (typeof preferred === 'string' && ALLOWED_MODELS.has(preferred)) {
    return [preferred, ...GEMINI_MODEL_PRIORITY.filter((m) => m !== preferred)];
  }
  return [...GEMINI_MODEL_PRIORITY];
}

/**
 * Resolves bounded generationConfig parameters, keeping interactive Coach calls fast.
 * @param {object} body Parsed client request body.
 * @returns {{temperature: number, maxOutputTokens: number, responseMimeType: string}} Safe config.
 */
function resolveGenerationConfig(body) {
  const isCoach = body?.mode === 'coach';
  const responseMimeType = body?.generationConfig?.responseMimeType === 'application/json' ? 'application/json' : 'text/plain';
  const rawMax = Number(body?.generationConfig?.maxOutputTokens);
  const maxOutputTokens = Number.isFinite(rawMax) && rawMax >= 64 && rawMax <= 1400 ? Math.round(rawMax) : (isCoach ? 280 : 1400);
  const rawTemp = Number(body?.generationConfig?.temperature);
  const temperature = Number.isFinite(rawTemp) && rawTemp >= 0 && rawTemp <= 1 ? rawTemp : (isCoach ? 0.3 : 0.35);
  return { temperature, maxOutputTokens, responseMimeType };
}

/**
 * Sanitizes and shapes the client payload into a safe Gemini generateContent body.
 * @param {object} body Parsed request payload.
 * @returns {{ok: boolean, upstreamBody?: object, models?: string[], error?: string}} Validated upstream body.
 */
export function buildGeminiUpstreamBody(body) {
  if (!body || !Array.isArray(body.contents) || body.contents.length === 0 || body.contents.length > 6) {
    return { ok: false, error: 'Invalid contents array.' };
  }
  const sanitizedContents = [];
  for (const turn of body.contents) {
    const text = sanitizeInput(turn?.parts?.[0]?.text || '', 8000);
    if (!text) {
      return { ok: false, error: 'Empty prompt part is not allowed.' };
    }
    sanitizedContents.push({ role: turn?.role === 'model' ? 'model' : 'user', parts: [{ text }] });
  }
  const upstreamBody = { contents: sanitizedContents, generationConfig: resolveGenerationConfig(body) };
  const sysText = sanitizeInput(body?.systemInstruction?.parts?.[0]?.text || '', 2400);
  if (sysText) {
    upstreamBody.systemInstruction = { parts: [{ text: sysText }] };
  }
  return { ok: true, upstreamBody, models: resolveModelOrder(body.preferredModel) };
}

/**
 * Constructs and verifies the target Google Gemini HTTPS endpoint URL.
 * @param {string} model Allowlisted Gemini model identifier.
 * @returns {string} Verified endpoint URL.
 */
function buildVerifiedGeminiUrl(model) {
  const target = new URL(`${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`);
  if (target.protocol !== 'https:' || target.hostname !== ALLOWED_GEMINI_HOST) {
    throw new Error('Blocked unapproved AI endpoint host.');
  }
  return target.toString();
}

/**
 * Issues a single timed Gemini REST call for one allowlisted model.
 * @param {string} model Model identifier.
 * @param {string} apiKey Gemini API key.
 * @param {object} upstreamBody Request body.
 * @param {Function} fetchImpl Fetch implementation.
 * @returns {Promise<{ok: boolean, status: number, model: string, data?: object, error?: string}>} Attempt result.
 */
async function callSingleGeminiModel(model, apiKey, upstreamBody, fetchImpl) {
  const controller = new AbortController();
  const timerId = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const response = await fetchImpl(buildVerifiedGeminiUrl(model), {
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
    return { ok: false, status: response.status, model, error: redactErrorText(parsed?.error?.message || `Upstream error ${response.status}`) };
  } catch (err) {
    const isAbort = err?.name === 'AbortError';
    return { ok: false, status: isAbort ? 504 : 502, model, error: isAbort ? 'Gemini timed out after 25s.' : 'Upstream fetch failed.' };
  } finally {
    clearTimeout(timerId);
  }
}

/**
 * Calls Google Gemini REST API across allowlisted active fallback models.
 * @param {string} apiKey Server-side Gemini API key.
 * @param {object} upstreamBody Validated Gemini generateContent request body.
 * @param {Array<string>} models Ordered model priority list.
 * @param {Function} [fetchImpl=fetch] Fetch implementation.
 * @returns {Promise<{ok: boolean, status: number, model?: string, data?: object, error?: string}>} Result.
 */
async function callGeminiCascade(apiKey, upstreamBody, models, fetchImpl = fetch) {
  let lastResult = { ok: false, status: 502, error: 'Gemini upstream unavailable.' };
  for (const model of models) {
    if (!ALLOWED_MODELS.has(model)) { continue; }
    lastResult = await callSingleGeminiModel(model, apiKey, upstreamBody, fetchImpl);
    if (lastResult.ok || FATAL_STATUSES.has(lastResult.status)) { return lastResult; }
  }
  return lastResult;
}

/**
 * Creates a configurable Vercel serverless handler for `/api/gemini`.
 * @param {object} [deps] Optional dependency overrides for unit testing.
 * @returns {Function} Request handler `(req, res) => Promise<void>`.
 */
export function createGeminiHandler(deps = {}) {
  const fetchImpl = deps.fetchImpl || fetch;
  const resolveKey = typeof deps.getApiKey === 'function' ? deps.getApiKey : () => process.env.GEMINI_API_KEY;
  return async function handler(req, res) {
    const headerCheck = validateProxyHeaders(req);
    if (!headerCheck.ok) {
      if (headerCheck.status === 405 && typeof res.setHeader === 'function') { res.setHeader('Allow', 'POST'); }
      sendJson(res, headerCheck.status, { error: headerCheck.error });
      return;
    }
    const apiKey = resolveKey();
    if (!apiKey) {
      sendJson(res, 503, { error: 'Server GEMINI_API_KEY is not configured. Use temporary in-memory BYOK key in header.' });
      return;
    }
    const bodyResult = await readBoundedBody(req);
    if (!bodyResult.ok) {
      sendJson(res, bodyResult.status, { error: bodyResult.error });
      return;
    }
    const shaped = buildGeminiUpstreamBody(bodyResult.data);
    if (!shaped.ok) {
      sendJson(res, 400, { error: shaped.error });
      return;
    }
    const result = await callGeminiCascade(apiKey, shaped.upstreamBody, shaped.models, fetchImpl);
    sendJson(res, result.ok ? 200 : result.status, result.ok ? { model: result.model, candidate: result.data } : { error: result.error });
  };
}

export default createGeminiHandler();
