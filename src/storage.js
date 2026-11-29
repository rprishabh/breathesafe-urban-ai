import { safeJSONParse, sanitizeInput } from './security.js';

const FORBIDDEN_EXPORT_KEYS = new Set(['apiKey', 'geminiApiKey', 'key', 'token', 'secret']);

/**
 * Private in-memory session snapshot store (never uses persistent browser storage for keys/secrets).
 * @type {object|null}
 */
let currentSnapshot = null;

/**
 * Strips any accidental sensitive key fields before saving or exporting snapshots.
 * @param {*} node Input object or array.
 * @returns {*} Sanitized snapshot copy.
 */
function stripSensitiveFields(node) {
  if (node === null || typeof node !== 'object') {
    return node;
  }
  if (Array.isArray(node)) {
    const arr = [];
    for (const item of node) {
      arr.push(stripSensitiveFields(item));
    }
    return arr;
  }
  const clean = {};
  for (const [k, v] of Object.entries(node)) {
    if (!FORBIDDEN_EXPORT_KEYS.has(k)) {
      clean[k] = stripSensitiveFields(v);
    }
  }
  return clean;
}

/**
 * Saves the latest atmospheric + impact + advisory snapshot in session memory.
 * @param {object} payload Session state snapshot.
 * @returns {object} Stored sanitized snapshot.
 */
export function saveSessionSnapshot(payload) {
  const serialized = JSON.stringify(stripSensitiveFields(payload));
  currentSnapshot = safeJSONParse(serialized, null);
  return currentSnapshot;
}

/**
 * Reads the current in-memory session snapshot.
 * @returns {object|null} Latest stored snapshot or null.
 */
export function getSessionSnapshot() {
  return currentSnapshot;
}

/**
 * Clears the in-memory session snapshot.
 * @returns {void}
 */
export function clearSessionSnapshot() {
  currentSnapshot = null;
}

/**
 * Exports the current session snapshot as formatted safe JSON text for download.
 * @param {object} [snapshotOverride=null] Optional explicit snapshot to serialize.
 * @returns {string} Pretty-printed JSON string.
 */
export function exportSessionJson(snapshotOverride = null) {
  const source = snapshotOverride ||
    currentSnapshot || { note: 'No session snapshot recorded yet.' };
  const cleaned = stripSensitiveFields({
    exportedAt: new Date().toISOString(),
    application: 'BreatheSafe Urban AI',
    data: source,
  });
  return JSON.stringify(cleaned, null, 2);
}

/**
 * Triggers a client-side JSON file download cleanly using Blob URL revocation.
 * @param {string} filename Suggested filename.
 * @param {string} jsonText Formatted JSON content.
 * @returns {boolean} True if triggered in a browser environment.
 */
export function triggerJsonDownload(filename, jsonText) {
  if (typeof document === 'undefined' || typeof URL?.createObjectURL !== 'function') {
    return false;
  }
  const safeName =
    sanitizeInput(filename, 80).replace(/[^A-Za-z0-9._-]/g, '-') || 'breathesafe-report.json';
  const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = safeName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
  return true;
}
