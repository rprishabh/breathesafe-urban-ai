import { API_CONFIG } from './config.js';
import { safeJSONParse, sanitizeInput } from './security.js';

const PROD_ORIGIN = 'https://breathesafeurbanai.vercel.app';
const PREVIEW_ORIGIN_REGEX = /^https:\/\/breathesafe-urban-ai[a-z0-9-]*\.vercel\.app$/;
const LOCAL_ORIGIN_REGEX = /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/;

export const SERVER_SYSTEM_PROMPTS = Object.freeze({
  advisory:
    'You are BreatheSafe Urban AI. Use ONLY exact numbers from verified_data JSON; never invent calculations. Reply in the requested language as strict JSON with keys: headline, routineTimeline (4 objects: phase, window, action, why), indoorHacks (tier, title, steps, impact matching budgetTier), sustainableImpactBreakdown (habit, directImpact, familyBenefit), whatsappSummary (plain text).',
  coach:
    'You are BreatheSafe Coach. Answer concisely in 2-4 sentences using ONLY verified_data numbers in the requested language, prioritizing vulnerable family members. Note: estimates only, not medical advice.',
});

/**
 * Checks whether an Origin header matches production, Vercel preview, or localhost origins.
 * @param {string} origin Candidate Origin string.
 * @returns {boolean} True when origin is explicitly allowlisted.
 */
export function isAllowedOrigin(origin) {
  return (
    origin === PROD_ORIGIN || PREVIEW_ORIGIN_REGEX.test(origin) || LOCAL_ORIGIN_REGEX.test(origin)
  );
}

/**
 * Validates Origin and Sec-Fetch-Site headers against strict proxy access rules.
 * @param {object} req Incoming HTTP request object.
 * @returns {{ok: boolean, status?: number, error?: string, corsOrigin?: string}} Origin check outcome.
 */
export function validateRequestOrigin(req) {
  const headers = req?.headers || {};
  const origin = String(headers.origin || headers.Origin || '').trim();
  const fetchSite = String(headers['sec-fetch-site'] || headers['Sec-Fetch-Site'] || '')
    .trim()
    .toLowerCase();

  if (fetchSite === 'cross-site' && !origin) {
    return { ok: false, status: 403, error: 'Cross-site request blocked by proxy policy.' };
  }
  if (!origin) {
    return { ok: true };
  }
  if (!isAllowedOrigin(origin)) {
    return { ok: false, status: 403, error: 'Origin is not permitted to access this proxy.' };
  }
  if (fetchSite === 'cross-site') {
    return { ok: false, status: 403, error: 'Cross-site browser request blocked by proxy policy.' };
  }
  return { ok: true, corsOrigin: origin };
}

/**
 * Extracts normalized client IP identifier cleanly for per-IP rate limiting.
 * @param {object} req Incoming HTTP request object.
 * @returns {string} Client IP key string.
 */
export function extractClientIp(req) {
  const headers = req?.headers || {};
  const forwarded = String(headers['x-forwarded-for'] || headers['X-Forwarded-For'] || '')
    .split(',')[0]
    .trim();
  const realIp = String(headers['x-real-ip'] || headers['X-Real-IP'] || '').trim();
  const raw = forwarded || realIp || String(req?.socket?.remoteAddress || 'unknown');
  return sanitizeInput(raw, 64) || 'unknown';
}

/**
 * Creates a bounded per-IP sliding-window rate limiter (`20` requests / `60s` default).
 * @param {object} [opts={}] Limiter overrides `{ windowMs, maxRequests, maxKeys, nowFn }`.
 * @returns {{check: Function, reset: Function}} Limiter controller.
 */
export function createRateLimiter(opts = {}) {
  const windowMs = opts.windowMs || API_CONFIG.rateLimitWindowMs;
  const maxRequests = opts.maxRequests || API_CONFIG.rateLimitMaxRequests;
  const maxKeys = opts.maxKeys || API_CONFIG.rateLimitMaxKeys;
  const nowFn = typeof opts.nowFn === 'function' ? opts.nowFn : () => Date.now();
  const store = new Map();

  const check = (ip) => {
    const now = nowFn();
    const cutoff = now - windowMs;
    const prev = store.get(ip) || [];
    const recent = [];
    for (const ts of prev) {
      if (ts > cutoff) {
        recent.push(ts);
      }
    }
    if (recent.length >= maxRequests) {
      store.set(ip, recent);
      return { allowed: false, remaining: 0, retryAfterSec: Math.ceil(windowMs / 1000) };
    }
    recent.push(now);
    store.delete(ip);
    if (store.size >= maxKeys) {
      store.delete(store.keys().next().value);
    }
    store.set(ip, recent);
    return { allowed: true, remaining: maxRequests - recent.length, retryAfterSec: 0 };
  };

  return { check, reset: () => store.clear() };
}

/**
 * Sets mandatory security, caching, and optional CORS headers on proxy responses.
 * @param {object} res HTTP or Vercel response object.
 * @param {string} [corsOrigin] Verified Origin header value when allowed.
 * @returns {void}
 */
export function applySecurityHeaders(res, corsOrigin = '') {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Vary', 'Origin');
  if (corsOrigin) {
    res.setHeader('Access-Control-Allow-Origin', corsOrigin);
  }
}

/**
 * Sends a standardized JSON response with security and CORS headers.
 * @param {object} res HTTP or Vercel response object.
 * @param {number} status HTTP status code.
 * @param {object} payload Serializable JSON body.
 * @param {string} [corsOrigin] Verified Origin header value.
 * @returns {void}
 */
export function sendJson(res, status, payload, corsOrigin = '') {
  applySecurityHeaders(res, corsOrigin);
  res.statusCode = status;
  if (typeof res.json === 'function') {
    res.json(payload);
    return;
  }
  res.end(JSON.stringify(payload));
}

/**
 * Redacts potential API keys or bearer tokens before returning upstream errors.
 * @param {*} message Raw error message.
 * @returns {string} Redacted safe string.
 */
export function redactErrorText(message) {
  const scrubbed = String(message || '')
    .replace(/AIza[A-Za-z0-9_-]{10,}/g, '[redacted]')
    .replace(/Bearer\s+[^\s]+/gi, 'Bearer [redacted]')
    .replace(/([?&]key=)[^&\s]+/gi, '$1[redacted]');
  return sanitizeInput(scrubbed, 200);
}

/**
 * Safely parses raw JSON text into a non-array plain object.
 * @param {string} rawText UTF-8 JSON payload string.
 * @returns {{ok: boolean, data?: object, status?: number, error?: string}} Parse outcome.
 */
export function parseJsonObject(rawText) {
  const parsed = safeJSONParse(rawText, null);
  if (!parsed || Array.isArray(parsed)) {
    return { ok: false, status: 400, error: 'Malformed JSON object body.' };
  }
  return { ok: true, data: parsed };
}
