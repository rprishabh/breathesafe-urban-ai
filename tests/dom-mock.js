import { createMockDocument } from './helpers.js';

/**
 * Builds an Open-Meteo fetch stub that rejects `boundary_layer_height` to exercise diurnal fallback.
 * @param {Function} onCall Hook called with request URL on each fetch.
 * @returns {Function} Mock fetch implementation.
 */
export function createFallbackWeatherFetch(onCall) {
  return async (url) => {
    onCall(url);
    if (url.includes('boundary_layer_height')) {
      return {
        ok: false,
        status: 400,
        async text() {
          return '{}';
        },
      };
    }
    if (url.includes('air-quality')) {
      return {
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify({
            current: { time: '2026-12-10T08:00', us_aqi: 250, pm2_5: 190 },
            hourly: {
              time: ['2026-12-10T08:00', '2026-12-10T13:00', '2026-12-10T14:00'],
              us_aqi: [250, 140, 130],
              pm2_5: [190, 52, 48],
            },
          });
        },
      };
    }
    return {
      ok: true,
      status: 200,
      async text() {
        return JSON.stringify({
          current: { temperature_2m: 12, relative_humidity_2m: 82, wind_speed_10m: 1.5 },
          hourly: {
            time: ['2026-12-10T08:00', '2026-12-10T13:00', '2026-12-10T14:00'],
            temperature_2m: [12, 21, 22],
            relative_humidity_2m: [82, 45, 42],
            wind_speed_10m: [1.5, 6.8, 7.2],
          },
        });
      },
    };
  };
}

const ALL_DOM_IDS = [
  'live-announcer',
  'byok-form',
  'byok-key-input',
  'byok-submit-btn',
  'byok-clear-btn',
  'byok-status',
  'city-search-form',
  'city-search-input',
  'city-suggestions',
  'preset-cities',
  'smog-telemetry',
  'refresh-weather-btn',
  'export-report-btn',
  'telemetry-city',
  'telemetry-updated',
  'telemetry-kpis',
  'inversion-banner',
  'safe-window-card',
  'hourly-timeline',
  'timeline-summary',
  'profile-form',
  'daily-km',
  'daily-km-val',
  'commute-mode',
  'cooking-source',
  'home-defense',
  'budget-tier',
  'language-select',
  'simulator-choices',
  'impact-metrics-banner',
  'impact-health-notes',
  'ai-status-badge',
  'ai-status-note',
  'generate-ai-btn',
  'read-aloud-btn',
  'ai-tablist',
  'panel-routine',
  'panel-hacks',
  'panel-impact',
  'panel-whatsapp',
  'coach-form',
  'coach-question',
  'ask-coach-btn',
  'coach-prompts',
  'coach-response',
  'cadr-presets',
  'cadr-form',
  'cadr-area',
  'cadr-area-val',
  'cadr-purifier',
  'cadr-purifier-val',
  'cadr-kpis',
  'cadr-banner',
  'dao-summary-strip',
  'dao-proposals',
  'dao-proposal-form',
  'dao-proposal-title',
  'dao-proposal-category',
  'dao-proposal-status',
];

/** Recursively collects matching child elements by attribute or dataset key. */
function findById(root, id) {
  for (const child of root.children || []) {
    if (child.id === id) {
      return child;
    }
    const nested = findById(child, id);
    if (nested) {
      return nested;
    }
  }
  return null;
}

/** Populates the static widget element dictionary used by `cacheDomRefs`. */
function buildStaticElements(FakeElement) {
  const byId = new Map();
  for (const id of ALL_DOM_IDS) {
    const tag = id.endsWith('-form') ? 'form' : id.endsWith('-btn') ? 'button' : 'div';
    const el = new FakeElement(tag);
    el.id = id;
    byId.set(id, el);
  }
  byId.get('daily-km').value = '12';
  byId.get('commute-mode').value = 'solo_car';
  byId.get('cooking-source').value = 'lpg_exhaust';
  byId.get('home-defense').value = 'wet_seal';
  byId.get('budget-tier').value = 'all';
  byId.get('language-select').value = 'en';
  byId.get('cadr-area').value = '14';
  byId.get('cadr-purifier').value = '0';
  byId.get('dao-proposal-category').value = 'Smoke-Free Air';
  const box = new FakeElement('input');
  box.value = 'children';
  box.checked = true;
  byId.get('profile-form').querySelectorAll = (sel) => (sel.includes('vulnerability') ? [box] : []);
  return byId;
}

/**
 * Executes an async test callback inside a complete mocked browser environment.
 * @param {Function} fn Callback executed with `{ getEl, fetchCalls, document }`.
 * @returns {Promise<void>} Resolves after clean global teardown.
 */
export async function withRichBrowserEnv(fn) {
  const prev = {
    doc: globalThis.document,
    node: globalThis.Node,
    win: globalThis.window,
    fetch: globalThis.fetch,
    url: globalThis.URL,
  };
  const mock = createMockDocument();
  const byId = buildStaticElements(mock.FakeElement);
  const fetchCalls = [];
  mock.document.getElementById = (id) => {
    if (byId.has(id)) {
      return byId.get(id);
    }
    for (const root of byId.values()) {
      const hit = findById(root, id);
      if (hit) {
        return hit;
      }
    }
    return null;
  };
  globalThis.document = /** @type {*} */ (mock.document);
  globalThis.Node = /** @type {*} */ (mock.NodeClass);
  globalThis.window = /** @type {*} */ ({
    location: { search: '', pathname: '/', hash: '' },
    history: { replaceState: () => {} },
  });
  globalThis.fetch = /** @type {*} */ (createFallbackWeatherFetch((url) => fetchCalls.push(url)));
  try {
    await fn({ getEl: (id) => byId.get(id), fetchCalls, document: mock.document, mock });
  } finally {
    globalThis.document = prev.doc;
    globalThis.Node = prev.node;
    globalThis.window = prev.win;
    globalThis.fetch = prev.fetch;
    globalThis.URL = prev.url;
  }
}
