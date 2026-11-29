export const VALID_TEST_KEY = 'ValidSessionGeminiKey_1234567890';

export const SAMPLE_ANALYSIS = {
  city: { name: 'Delhi', country: 'India' },
  current: {
    usAqi: 240,
    indiaNaqi: 360,
    categoryLabel: 'Very Unhealthy',
    pm25: 185,
    pm10: 270,
    no2: 60,
    pblHeightM: 290,
    windSpeedMs: 1.4,
    ventilationCoeff: 406,
    inversionLocked: true,
    inversionStatusLabel: 'Inversion Lock Active',
  },
  bestWindow: { startLabel: '13:00', endLabel: '15:00', isWindowSafe: false },
};

export const SAMPLE_PROFILE = {
  vulnerabilities: ['children', 'asthma'],
  commuteMode: 'solo_car',
  dailyKm: 20,
  cookingSource: 'lpg_no_exhaust',
  homeDefense: 'none',
  budgetTier: 'all',
  language: 'en',
};

/**
 * Creates a lightweight HTTP response mock for serverless handler unit tests.
 * @returns {object} Mock response capturing statusCode, headers, and parsed body.
 */
export function mockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) {
      this.headers[k] = v;
    },
    json(p) {
      this.body = p;
    },
    end(raw) {
      this.body = JSON.parse(raw);
    },
  };
}

/**
 * Creates a lightweight DOM mock to verify `createSafeElement` security in Node.
 * @returns {{document: object, NodeClass: Function}} Mock DOM constructor bindings.
 */
export function createMockDocument() {
  class FakeNode {}
  class FakeElement extends FakeNode {
    constructor(tagName) {
      super();
      this.tagName = tagName;
      this.attributes = {};
      this.dataset = {};
      this.children = [];
      this.className = '';
      this.id = '';
      this.textContent = '';
    }
    setAttribute(k, v) {
      this.attributes[k] = String(v);
    }
    appendChild(child) {
      this.children.push(child);
    }
  }
  return {
    NodeClass: FakeNode,
    document: {
      createElement: (tag) => new FakeElement(tag),
      createTextNode: (txt) => new FakeElement(`#text:${txt}`),
    },
  };
}

/**
 * Executes a callback with temporary lightweight global DOM mocks, restoring originals afterward.
 * @param {Function} fn Callback executed with `{ document, NodeClass }`.
 * @returns {void}
 */
export function createAbortError() {
  return Object.assign(new Error('Aborted'), { name: 'AbortError' });
}

export function createDeferredSearch() {
  let resolve;
  const searchFn = () => new Promise((r) => { resolve = r; });
  return { searchFn, resolveWith: (rows) => resolve(rows) };
}

export function withMockDom(fn) {
  const prevDoc = globalThis.document;
  const prevNode = globalThis.Node;
  const mock = createMockDocument();
  globalThis.document = mock.document;
  globalThis.Node = mock.NodeClass;
  try {
    fn(mock);
  } finally {
    globalThis.document = prevDoc;
    globalThis.Node = prevNode;
  }
}

/**
 * Builds an Open-Meteo fetch stub that rejects `boundary_layer_height` to exercise diurnal fallback.
 * @param {Function} onCall Hook called with request URL on each fetch.
 * @returns {Function} Mock fetch implementation.
 */
export function createFallbackWeatherFetch(onCall) {
  return async (url) => {
    onCall(url);
    if (url.includes('boundary_layer_height')) {
      return { ok: false, status: 400, async text() { return '{}'; } };
    }
    if (url.includes('air-quality')) {
      return {
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify({
            current: { time: '2026-12-10T08:00', us_aqi: 250, pm2_5: 190 },
            hourly: { time: ['2026-12-10T08:00', '2026-12-10T13:00', '2026-12-10T14:00'], us_aqi: [250, 140, 130], pm2_5: [190, 52, 48] },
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
          hourly: { time: ['2026-12-10T08:00', '2026-12-10T13:00', '2026-12-10T14:00'], temperature_2m: [12, 21, 22], relative_humidity_2m: [82, 45, 42], wind_speed_10m: [1.5, 6.8, 7.2] },
        });
      },
    };
  };
}
