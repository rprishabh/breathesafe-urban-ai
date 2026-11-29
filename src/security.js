const BLOCKED_JSON_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const BLOCKED_ATTR_NAMES = new Set(['innerhtml', 'outerhtml', 'style', 'srcdoc', 'formaction']);
const BLOCKED_TAG_NAMES = new Set([
  'script',
  'iframe',
  'object',
  'embed',
  'style',
  'base',
  'meta',
  'link',
]);
const URL_ATTR_NAMES = new Set(['href', 'src', 'xlink:href']);
const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F-\u009F]/g;
const SAFE_TAG_REGEX = /^[a-z][a-z0-9-]*$/;
const SAFE_PROTOCOL_SET = new Set(['https:', 'http:']);
const API_KEY_REGEX = /^[A-Za-z0-9_-]{20,100}$/;
const SVG_NS = 'http://www.w3.org/2000/svg';

const HTML_ESCAPE_MAP = Object.freeze({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
  '/': '&#x2F;',
});

/**
 * Escapes HTML special characters for safe plain-text serialization.
 * @param {*} value Input value to escape.
 * @returns {string} Escaped string.
 */
export function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"'/]/g, (ch) => HTML_ESCAPE_MAP[ch] || ch);
}

/**
 * Strips ASCII C0/C1 control characters and normalizes user text input.
 * @param {*} value Raw user input.
 * @param {number} [maxLength=500] Maximum permitted character length.
 * @returns {string} Sanitized plain string.
 */
export function sanitizeInput(value, maxLength = 500) {
  if (value === null || value === undefined) {
    return '';
  }
  const normalized = String(value)
    .replace(/[\r\n\t]+/g, ' ')
    .replace(CONTROL_CHAR_REGEX, '')
    .trim();
  const limit = Number.isFinite(maxLength) && maxLength > 0 ? Math.floor(maxLength) : 500;
  return normalized.slice(0, limit);
}

/**
 * Recursively clones plain JSON objects while removing prototype-pollution keys.
 * @param {*} node Parsed JSON node.
 * @returns {*} Sanitized clone.
 */
function stripDangerousKeys(node) {
  if (node === null || typeof node !== 'object') {
    return node;
  }
  if (Array.isArray(node)) {
    return node.map((item) => stripDangerousKeys(item));
  }
  const clean = {};
  for (const key of Object.keys(node)) {
    if (!BLOCKED_JSON_KEYS.has(key)) {
      clean[key] = stripDangerousKeys(node[key]);
    }
  }
  return clean;
}

/**
 * Safely parses JSON and blocks prototype pollution vectors (`__proto__`, `constructor`, `prototype`).
 * @param {*} rawText Raw JSON text.
 * @param {*} [fallback=null] Value returned when parsing fails.
 * @returns {*} Parsed object or fallback.
 */
export function safeJSONParse(rawText, fallback = null) {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    return fallback;
  }
  try {
    const parsed = JSON.parse(rawText, (key, val) =>
      BLOCKED_JSON_KEYS.has(key) ? undefined : val,
    );
    return stripDangerousKeys(parsed);
  } catch {
    return fallback;
  }
}

/**
 * Validates that a URL uses an explicit HTTP(S) protocol without credential or protocol-relative bypasses.
 * @param {*} rawUrl Candidate URL.
 * @returns {boolean} True when protocol is http: or https: and URL is well-formed.
 */
export function isSafeUrl(rawUrl) {
  if (typeof rawUrl !== 'string') {
    return false;
  }
  const cleaned = rawUrl.replace(CONTROL_CHAR_REGEX, '').trim();
  if (!cleaned || cleaned.startsWith('//') || cleaned.startsWith('\\\\')) {
    return false;
  }
  try {
    const parsed = new URL(cleaned, 'https://breathesafe.local');
    return SAFE_PROTOCOL_SET.has(parsed.protocol) && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

/**
 * Returns a sanitized URL string if safe, or an empty string if blocked.
 * @param {*} rawUrl Candidate URL.
 * @returns {string} Safe URL or empty string.
 */
export function sanitizeUrl(rawUrl) {
  const cleaned = typeof rawUrl === 'string' ? rawUrl.replace(CONTROL_CHAR_REGEX, '').trim() : '';
  return isSafeUrl(cleaned) ? cleaned : '';
}

/**
 * Validates a Google Gemini API key format without persisting it.
 * @param {*} rawKey Candidate API key.
 * @returns {boolean} True when matching permitted token format.
 */
export function validateApiKey(rawKey) {
  return typeof rawKey === 'string' && API_KEY_REGEX.test(sanitizeInput(rawKey, 120));
}

/**
 * Checks whether an attribute is safe to assign on a constructed DOM node.
 * @param {string} lowerName Lowercase attribute name.
 * @param {*} rawVal Attribute value.
 * @returns {boolean} True when attribute is safe and non-empty.
 */
function canAssignAttribute(lowerName, rawVal) {
  if (lowerName.startsWith('on') || BLOCKED_ATTR_NAMES.has(lowerName)) {
    return false;
  }
  if (URL_ATTR_NAMES.has(lowerName) && !isSafeUrl(String(rawVal))) {
    return false;
  }
  return rawVal !== false && rawVal !== null && rawVal !== undefined;
}

/**
 * Applies safe attributes onto an element, rejecting inline handlers or unsafe URLs.
 * @param {Element} el Target element.
 * @param {Object<string, string|number|boolean>} attrs Attribute dictionary.
 * @returns {void}
 */
function applySafeAttributes(el, attrs) {
  for (const [attr, rawVal] of Object.entries(attrs)) {
    if (canAssignAttribute(attr.toLowerCase(), rawVal)) {
      el.setAttribute(attr, rawVal === true ? '' : String(rawVal));
    }
  }
}

/**
 * Safely assigns dataset attributes while skipping dangerous prototype keys.
 * @param {HTMLElement} el Target element.
 * @param {Object<string, *>} dataset Dataset map.
 * @returns {void}
 */
function applySafeDataset(el, dataset) {
  for (const key of Object.keys(dataset)) {
    if (!BLOCKED_JSON_KEYS.has(key) && dataset[key] !== undefined && dataset[key] !== null) {
      el.dataset[key] = String(dataset[key]);
    }
  }
}

/**
 * Safely appends child Node or text string to a parent element.
 * @param {HTMLElement} parent Parent element.
 * @param {Node|string|null|undefined} child Child value.
 * @returns {void}
 */
function appendChildSafe(parent, child) {
  if (child instanceof Node) {
    parent.appendChild(child);
  } else if (child !== null && child !== undefined) {
    parent.appendChild(document.createTextNode(String(child)));
  }
}

/**
 * Safely creates a DOM element using textContent and Node children (never innerHTML).
 * @param {string} tag HTML tag name.
 * @param {object} [options] Element options (`className`, `id`, `text`, `attrs`, `dataset`).
 * @param {Array<Node|string>} [children] Child nodes or strings.
 * @returns {HTMLElement} Constructed DOM node.
 */
export function createSafeElement(tag, options = {}, children = []) {
  const safeTag = String(tag || 'div').toLowerCase();
  const validTag =
    SAFE_TAG_REGEX.test(safeTag) && !BLOCKED_TAG_NAMES.has(safeTag) ? safeTag : 'div';
  const el = document.createElement(validTag);
  if (options.className) {
    el.className = options.className;
  }
  if (options.id) {
    el.id = options.id;
  }
  if (options.text !== undefined && options.text !== null) {
    el.textContent = String(options.text);
  }
  if (options.attrs) {
    applySafeAttributes(el, options.attrs);
  }
  if (options.dataset) {
    applySafeDataset(el, options.dataset);
  }
  for (const child of children) {
    appendChildSafe(el, child);
  }
  return el;
}

/**
 * Safely constructs an inline SVG icon element via SVG DOM namespace without innerHTML.
 * @param {string} viewBox SVG viewBox attribute.
 * @param {Array<string>} pathData Array of SVG path `d` strings.
 * @param {string} [className='icon'] CSS class name.
 * @returns {SVGSVGElement} Constructed SVG node.
 */
export function createSafeSVG(viewBox, pathData, className = 'icon') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  applySafeAttributes(svg, {
    viewBox,
    class: className,
    'aria-hidden': 'true',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '1.85',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
  });
  for (const d of pathData) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  }
  return svg;
}
