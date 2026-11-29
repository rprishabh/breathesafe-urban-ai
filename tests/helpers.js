export const VALID_TEST_KEY = 'ValidSessionGeminiKey_1234567890';

export const SAMPLE_ANALYSIS = {
  city: { name: 'Delhi', country: 'India', latitude: 28.6139, longitude: 77.209 },
  fetchedAt: '2026-12-10T08:00:00Z',
  pblSource: 'open-meteo-blh',
  current: {
    time: '2026-12-10T08:00',
    usAqi: 240,
    indiaNaqi: 360,
    categoryKey: 'very-unhealthy',
    categoryLabel: 'Very Unhealthy',
    categoryAdvice: 'Stay indoors and seal windows.',
    pm25: 185,
    pm10: 270,
    no2: 60,
    o3: 32,
    co: 1100,
    tempC: 14.2,
    humidityPct: 78,
    pblHeightM: 290,
    windSpeedMs: 1.4,
    windSpeedKmh: 5.0,
    ventilationCoeff: 406,
    inversionLocked: true,
    inversionStatusLabel: 'Inversion Lock Active',
  },
  bestWindow: { startLabel: '13:00', endLabel: '15:00', isWindowSafe: false },
  hourly: [],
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

/** Creates lightweight classList helper backed by a Set. */
function makeClassList() {
  const set = new Set();
  return {
    add: (...c) => c.forEach((x) => set.add(x)),
    remove: (...c) => c.forEach((x) => set.delete(x)),
    toggle: (c, f) => (f ? set.add(c) : set.delete(c)),
    contains: (c) => set.has(c),
  };
}

/** Recursively finds descendant FakeElements matching a given attribute value. */
function collectByAttr(root, attr, expected, out = []) {
  for (const child of root.children || []) {
    if (child.getAttribute?.(attr) === expected) {
      out.push(child);
    }
    collectByAttr(child, attr, expected, out);
  }
  return out;
}

/**
 * Creates a lightweight DOM mock to verify DOM security and builders in Node.
 * @returns {{document: object, NodeClass: Function, FakeElement: Function, setActiveElement: Function}} Mock DOM bindings.
 */
export function createMockDocument() {
  let activeEl = null;
  class FakeNode {}
  class FakeFragment extends FakeNode {
    constructor() {
      super();
      this.children = [];
    }
    append(...nodes) {
      this.children.push(...nodes);
    }
    appendChild(child) {
      this.children.push(child);
      return child;
    }
  }
  class FakeElement extends FakeNode {
    constructor(tagName) {
      super();
      this.tagName = tagName;
      this.attributes = {};
      this.dataset = {};
      this.style = {};
      this.children = [];
      this.listeners = {};
      this.classList = makeClassList();
      this.className = '';
      this.id = '';
      this.textContent = '';
      this.value = '';
      this.checked = false;
      this.disabled = false;
      this.hidden = false;
    }
    setAttribute(k, v) {
      this.attributes[k] = String(v);
    }
    getAttribute(k) {
      return Object.hasOwn(this.attributes, k) ? this.attributes[k] : null;
    }
    removeAttribute(k) {
      delete this.attributes[k];
    }
    hasAttribute(k) {
      return Object.hasOwn(this.attributes, k);
    }
    appendChild(child) {
      this.children.push(child);
      return child;
    }
    append(...nodes) {
      this.children.push(...nodes);
    }
    replaceChildren(...nodes) {
      this.children = [];
      nodes.forEach((n) =>
        n instanceof FakeFragment ? this.children.push(...n.children) : this.children.push(n),
      );
    }
    addEventListener(type, fn) {
      (this.listeners[type] ||= []).push(fn);
    }
    dispatchEvent(evt) {
      (this.listeners[evt.type] || []).forEach((fn) => fn(evt));
    }
    focus() {
      activeEl = this;
    }
    contains(target) {
      return this === target || this.children.some((c) => c.contains?.(target));
    }
    querySelectorAll(sel) {
      const m = /^\[role="([^"]+)"\]$/.exec(sel);
      return m ? collectByAttr(this, 'role', m[1]) : [];
    }
    closest() {
      return null;
    }
  }
  const document = {
    title: 'BreatheSafe Test',
    readyState: 'complete',
    documentElement: new FakeElement('html'),
    get activeElement() {
      return activeEl;
    },
    createElement: (tag) => new FakeElement(tag),
    createElementNS: (_ns, tag) => new FakeElement(tag),
    createTextNode: (txt) => new FakeElement(`#text:${txt}`),
    createDocumentFragment: () => new FakeFragment(),
    getElementById: () => null,
    addEventListener: () => {},
  };
  return {
    NodeClass: FakeNode,
    FakeElement,
    setActiveElement: (el) => {
      activeEl = el;
    },
    document,
  };
}

/** Wraps an AI candidate string inside a mock Gemini HTTP response object. */
export function mockGeminiJsonReply(payload) {
  return {
    ok: true,
    status: 200,
    async text() {
      return JSON.stringify({
        candidates: [
          {
            content: {
              parts: [{ text: typeof payload === 'string' ? payload : JSON.stringify(payload) }],
            },
          },
        ],
      });
    },
  };
}

/**
 * Creates a standard `AbortError` instance simulating timed-out fetch calls.
 * @returns {Error} AbortError instance.
 */
export function createAbortError() {
  return Object.assign(new Error('Aborted'), { name: 'AbortError' });
}

/**
 * Creates a manually resolvable deferred async city search function for race tests.
 * @returns {{searchFn: Function, resolveWith: Function}} Deferred search handle.
 */
export function createDeferredSearch() {
  let resolve;
  const searchFn = () =>
    new Promise((r) => {
      resolve = r;
    });
  return { searchFn, resolveWith: (rows) => resolve(rows) };
}

/**
 * Executes a callback with temporary lightweight global DOM mocks, restoring originals afterward.
 * @param {Function} fn Callback executed with `{ document, NodeClass }`.
 * @returns {void}
 */
export function withMockDom(fn) {
  const prevDoc = globalThis.document;
  const prevNode = globalThis.Node;
  const mock = createMockDocument();
  globalThis.document = /** @type {*} */ (mock.document);
  globalThis.Node = /** @type {*} */ (mock.NodeClass);
  try {
    fn(mock);
  } finally {
    globalThis.document = prevDoc;
    globalThis.Node = prevNode;
  }
}
