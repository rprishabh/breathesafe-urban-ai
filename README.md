# BreatheSafe Urban AI

> Deterministic winter smog telemetry, Planetary Boundary Layer (PBL) ventilation physics, and Google Gemini family protection coaching.

**Live App:** <https://breathesafeurbanai.vercel.app/>

---

## Chosen Vertical

**PromptWars Virtual — Challenge 06: Urban Air Quality Assistant**

Urban families — especially children under 12, older adults, expectant mothers, and asthma or respiratory patients — face severe winter inversion trapping in South Asian and metropolitan airsheds where surface AQI spikes even when afternoon mixing temporarily opens safer windows. **BreatheSafe Urban AI** translates live meteorological dispersion physics and household habits into clear, actionable guidance without requiring logins, heavy frameworks, or persistent tracking.

---

## Approach and Logic

- **Separation of Concerns (Deterministic Physics First, GenAI Second):** Every pollutant conversion, 2024 US EPA AQI breakpoint (`0–325.4+ µg/m³`) and India CPCB NAQI score, Planetary Boundary Layer (`PBL`) fallback height, Atmospheric Ventilation Coefficient (`VC = PBL Height × Wind Speed`), winter inversion lock diagnosis (`PBL < 400m` or `VC < 6000 m²/s`), indoor PM2.5 infiltration estimate, cigarette-equivalent burden (`22 µg/m³ = 1 cig/day`), and weekly CO2/PM2.5 reduction is computed deterministically in ES2022 modules **before** invoking Google Gemini (`gemini-3.5-flash-lite` primary with `gemini-3.8-flash` and `gemini-3.6-flash` fallbacks).
- **Grounded Generation:** Gemini strictly explains, localizes (`English`, `Hindi`, `Marathi`, `Bengali`, `Tamil`), and formats verified JSON numbers into family timelines, budget-filtered indoor hacks, and shareable WhatsApp alerts. When live Gemini is unavailable or times out (`9s` request budget inside a `30s` Vercel serverless duration), deterministic baseline engines immediately serve verified numerical plans.
- **Zero-Runtime-Dependency Engineering:** Built purely with modular Vanilla ES2022 (`< 300` lines/module, cyclomatic complexity `< 8`), strict DOM APIs (`textContent` and `createSafeElement` / `createSafeSVG` — never `innerHTML`), and volatile in-memory state (`0` runtime packages; `prettier` and `typescript` in `devDependencies` strictly for code formatting and `checkJs` verification).

---

## Features

- **Live Telemetry, Hero AQI Gauge & Winter Inversion Detector:** Real-time Open-Meteo Air Quality (`PM2.5`, `PM10`, `NO2`, `O3`, `CO`, US AQI with a 0–500 EPA color severity gauge bar) paired with meteorological `boundary_layer_height`, `wind_speed_10m`, India NAQI conversion, and optimal 2-hour cross-ventilation window detection across a 24-hour accessible timeline.
- **Race-Safe City Search & Combobox:** WAI-ARIA `combobox` autocomplete across Open-Meteo Geocoding with sequence IDs + `AbortController` cancellation, keyboard navigation (`ArrowDown`/`ArrowUp`/`Enter`/`Escape`), zero layout shift overlays, and force-refresh cache bypass.
- **Household Exposure & Impact Simulator:** Live calculator modeling vulnerable groups, daily commute mode/distance, cooking fuel/exhaust, indoor defense tier (`None`, `Wet-Mop & Seal`, `DIY Corsi-Rosenthal`, `HEPA`), budget filter (`₹0 Free`, `Low-Cost DIY`, `All`), daily µg lung dose saved, and weekly tailpipe/cooking CO2 & PM2.5 prevented.
- **Room CADR & Indoor Air Cleaning Calculator (`src/community-dao.js`):** Deterministic room sizing (`Target CADR` at 5 ACH, `Effective ACH`, `CADR Deficit`, and `90% Decay Time`) with 4 room presets and DIY Corsi-Rosenthal box recommendations when deficit `> 0`.
- **Civic Clean-Air DAO & Neighborhood Pacts (`Session Civic Governance Prototype`):** Stateless, privacy-first in-session governance prototype featuring 4 neighborhood pacts, quorum tracking, non-stacking session votes, collective CO2/PM2.5 pledges, expandable sanitized discussion threads, and local initiative submissions.
- **Gemini Synthesis Studio & Coach Q&A:** 4-tab keyboard-navigable workspace (`Daily Routine`, `Indoor Air Hacks`, `Impact Breakdown`, `WhatsApp Alert Card`), bilingual Web Speech readout, one-click WhatsApp alert copy, session JSON export, and token-capped interactive Q&A (`280` output tokens).

---

## Architecture

```mermaid
flowchart LR
  U["Browser UI (ES2022, Zero Deps)"] -->|HTTPS Allowlist| OM["Open-Meteo Weather & Air Quality APIs"]
  U -->|Deterministic State| PHY["Smog, Impact & Room CADR/DAO Engines"]
  PHY -->|verified_data JSON| PX["Vercel Edge-Hardened Proxy (/api/gemini)"]
  U -->|Optional In-Memory BYOK| GEM["Google Gemini REST API"]
  PX -->|Server Prompt + Origin/Rate Check| GEM
  GEM -->|Grounded JSON / Coach Reply| U
```

### Repository Structure

```text
breathesafe-urban-ai/
├── index.html                  # Accessible single-page semantic shell & ARIA tabs/combobox
├── styles.css                  # Light atmospheric typography, layout, & print stylesheet
├── app.js                      # Application entry & delegated handler wiring
├── api/
│   └── gemini.js               # Hardened serverless Gemini relay (403/413/415/429/504)
├── src/
│   ├── ai.js                   # Client AI orchestrator & in-memory BYOK session closure
│   ├── ai-grounding.js         # Markdown fence stripping, verified_data builder & fallbacks
│   ├── app-actions.js            # Sequence-guarded telemetry loading, CADR, DAO & synthesis
│   ├── app-state.js              # Initial state, race-safe city search & telemetry controllers
│   ├── community-dao.js          # Room CADR calculator & stateless Civic Clean-Air DAO engine
│   ├── config.js                 # Frozen thresholds, timeouts (9s) & shared JSDoc typedefs
│   ├── constants.js              # EPA 2024 / CPCB AQI breakpoints, presets & re-exports
│   ├── simulator-catalog.js      # Frozen room presets, DAO pacts, defense tiers & hacks
│   ├── impact-engine.js          # Indoor PM2.5 infiltration, lung dose & emission calculator
│   ├── proxy-policy.js           # Origin allowlist, Sec-Fetch-Site, server prompts & rate limiter
│   ├── security.js               # safeJSONParse, URL/API-key validation & safe DOM/SVG builders
│   ├── smog-engine.js            # AQI interpolation, VC physics, inversion & window solver
│   ├── storage.js                # Volatile memory-only snapshot store (secret-stripped export)
│   ├── ui-accessibility.js       # Polite live announcements, tab/combobox keys & Web Speech
│   ├── ui-community-renderer.js  # Accessible Room CADR sizing & Civic Clean-Air DAO DOM hub
│   ├── ui-events.js              # DOM ref caching, delegated listeners & Coach/DAO handlers
│   ├── ui-renderers.js           # Telemetry KPIs, timeline bars, suggestions & simulator cards
│   ├── ui-studio-renderer.js     # Hero AQI gauge card, studio cards, WhatsApp & focus helpers
│   ├── weather-api.js            # Open-Meteo geocoding & telemetry fetcher with forceRefresh
│   └── weather-normalize.js      # Strict null/blank coordinate guards & diurnal PBL fallback
├── scripts/
│   └── lint.js                 # Custom static security, CSP, line-cap & complexity verifier
├── tests/
│   ├── api-security.test.js    # Origin, rate-limit, header, grounding & proxy tests
│   ├── core-features.test.js   # Impact, BYOK, storage, ARIA, SSRF & race-guard tests
│   ├── dom-mock.js             # Full browser & weather fetch mock harness
│   ├── engines.test.js         # EPA 2024 bounds, strict null guards, caching & forceRefresh
│   ├── helpers.js              # Lightweight Node DOM & response test utilities
│   └── ui-dom.test.js          # Renderer focus retention, events & initApp integration tests
├── test.js                     # Non-aborting TAP test runner (45 automated tests)
├── types/
│   └── globals.d.ts            # Minimal ambient Node declarations for tsc checkJs
├── .github/workflows/ci.yml    # GitHub Actions pipeline running npm ci && npm run verify
├── jsconfig.json               # TypeScript checkJs verification config
├── vercel.json                 # CSP, HSTS, X-Frame-Options & 30s function duration rules
├── .prettierrc.json            # Code formatting rules
├── .env.example                # Server environment template (GEMINI_API_KEY)
└── robots.txt                  # Crawler rules disallowing /api/
```

---

## Security

- **Strict CSP & Transport Headers (`vercel.json`):** Enforces `default-src 'self'`, `script-src 'self'`, `frame-ancestors 'none'`, `Strict-Transport-Security` (`max-age=63072000; includeSubDomains; preload`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `Permissions-Policy`.
- **Hardened `/api/gemini` Proxy (`api/gemini.js`, `src/proxy-policy.js`):**
  - Enforces server-owned `SERVER_SYSTEM_PROMPTS` by mode (`advisory` / `coach`), ignoring client-supplied `systemInstruction` overrides.
  - Validates `Origin` against production, Vercel preview, and localhost allowlists alongside `Sec-Fetch-Site: cross-site` blocking (`403`).
  - Caps request bodies below `20 KB` (`413`), requires `application/json` (`415`), redacts keys from error messages, and applies a bounded sliding-window per-IP rate limiter (`20` req/`60s`, returning `429` with `Retry-After` and `X-RateLimit-Remaining`). Because Vercel serverless workers are stateless across cold starts, this in-memory limiter is best-effort per warm function instance.
- **No Persistent Client Secrets & SSRF Guards:** Optional BYOK API keys reside strictly in volatile module memory (`src/ai.js`) — never `localStorage`, `sessionStorage`, or cookies. All weather URLs are restricted to HTTPS Open-Meteo allowlisted hosts with strict `null`/blank coordinate rejection.

---

## Testing

Run the full CI verification pipeline locally (requires Node.js `>= 20`):

```bash
npm install
npm run verify
```

`npm run verify` sequentially enforces:

1. `npm run format:check` — Prettier code style compliance across `.js`, `.css`, `.html`, `.json`, `.yml`, and `.md`.
2. `npm run lint` — Custom static analyzer enforcing module size limits, cyclomatic complexity `< 8`, zero `.innerHTML`/`eval`/storage usage, and security headers in `vercel.json`.
3. `npm run typecheck` — TypeScript static checking (`tsc -p jsconfig.json`) across browser modules, serverless handler, and tests.
4. `npm test` — Executes `node test.js` (`45` automated unit and integration tests covering security, smog physics, weather normalization, impact caching, Room CADR math, Civic DAO governance & XSS safety, proxy hardening, and DOM bootstrap).

---

## Environment

Configure server-side AI proxy access in `.env` locally or in Vercel Project Settings:

```env
GEMINI_API_KEY=your_google_ai_studio_api_key
```

If `GEMINI_API_KEY` is omitted, users can either inspect grounded deterministic plans immediately or supply a volatile session-only BYOK key via the optional header drawer.

---

> **Disclaimer:** Air quality scores, planetary boundary layer dispersion estimates, lung PM2.5 burden comparisons, and lifestyle simulations are informational environmental estimates only and do not constitute medical diagnosis or clinical advice. Consult a physician for respiratory or health conditions.
