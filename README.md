# BreatheSafe Urban AI — Urban Smog & Lifestyle Impact Assistant

**Live Application:** [https://breathesafeurbanai.vercel.app/](https://breathesafeurbanai.vercel.app/)

A zero-dependency ES2022 Vanilla JavaScript and pure CSS3 application built for **Hack2Skill & Google for Developers PromptWars Virtual — Challenge 06**, helping families and communities navigate severe winter smog with live Open-Meteo atmospheric inversion modeling, deterministic indoor exposure calculations, and grounded Google Gemini guidance.

---

## Chosen Vertical

- **Challenge Track:** PromptWars Virtual — Challenge 06: **Urban Air Quality Assistant** (**BreatheSafe Urban AI**).
- **Target Persona:** Everyday urban families and vulnerable households—including young children (`<12`), elderly adults (`65+`), asthma/respiratory patients, pregnant mothers, and daily outdoor commuters—navigating severe winter temperature inversions and urban air pollution.

---

## Approach and Logic

- **Separation of Concerns (Deterministic Physics First, GenAI Second):**
  - All atmospheric and health calculations run deterministically in JavaScript (`src/smog-engine.js` and `src/impact-engine.js`) **before** invoking Google Gemini (`gemini-3.5-flash-lite` primary, `gemini-3.8-flash` and `gemini-3.6-flash` fallback).
  - Computes US EPA AQI & India CPCB NAQI breakpoints, Planetary Boundary Layer (PBL) ceiling height, Atmospheric Ventilation Coefficient (`VC = PBL Height × Wind Speed`), Winter Temperature Inversion Lock states, indoor PM2.5 infiltration, Berkeley Earth cigarette-equivalents avoided, and weekly `CO2` / `PM2.5` emissions prevented.
  - Gemini receives the verified numerical JSON strictly to explain, personalize across household vulnerabilities and budget tiers, translate (English, Hindi, Marathi, Bengali, Tamil), and answer follow-up questions—never hallucinating math or safety thresholds.
  - Includes an automatic deterministic grounded fallback whenever no API key is configured or offline conditions occur.
- **Engineering Standards:**
  - **Zero External Dependencies:** Pure ES2022 native modules and CSS3 (`< 500 KB` total repository footprint).
  - **Security-First Architecture (`src/security.js`, `api/gemini.js`, `vercel.json`):** Zero `.innerHTML` usage (`createSafeElement` + `textContent` + `DocumentFragment`), C0/C1 control-character sanitization, prototype-pollution-safe JSON parsing, Open-Meteo hostname/coordinate SSRF bounds, strict Content Security Policy + HTTP security headers, server-side `GEMINI_API_KEY` proxy (`/api/gemini` with `415` validation, `< 20 KB` payload cap, `25s` `AbortController` timeout, `Cache-Control: no-store`), and an optional collapsed memory-only BYOK drawer in the header (never stored in browser storage or cookies).
  - **Performance & Accessibility:** `O(1)` parent event delegation (`src/ui-events.js`), bounded `Map` memoization caches, single-pass loops, `contain` isolation, WCAG 2.1 AA contrast, semantic landmarks, WAI-ARIA keyboard-navigable tabs, `aria-live="polite"` announcements, Web Speech API **"Read Advisory Aloud"**, and 29 automated tests (`npm test`) paired with static lint enforcement (`npm run lint`).

---

## How the Solution Works

1. **Live Telemetry Ingestion (`src/weather-api.js`):**
   - Users search any urban city/district or select a winter-smog preset corridor (Delhi, Bhopal, Gurugram, Kolkata, Mumbai, Bengaluru, Lahore, Beijing).
   - Fetches real-time geocoding, pollutant readings (`PM2.5`, `PM10`, `NO2`, `O3`, `CO`, `US AQI`), and 24-hour ECMWF boundary-layer forecasts (`boundary_layer_height` with diurnal PBL estimation fallback) from Open-Meteo with zero mock data.
2. **Inversion Defense & Safe Ventilation Window (`src/smog-engine.js`):**
   - Evaluates `VC = PBL Height × Wind Speed` across 24 hourly slots, flags active Winter Temperature Inversion Locks (`PBL < 400 m` or `VC < 6000 m²/s`), and highlights the optimal 2-hour cross-ventilation window (clearly distinguishing clean ambient air `<= 25 µg/m³` from elevated smog blocks).
3. **Household Profiler & Direct Choice Impact Simulator (`src/impact-engine.js`):**
   - Users select vulnerable household members, commute mode, daily distance, cooking source, home defense, budget tier, and advisory language, then toggle low-emission habit swaps to see real-time indoor PM2.5 before/after (`µg/m³`), daily lung exposure saved (`µg/day`), cigarette-equivalents avoided, and weekly `kg CO2` / `mg PM2.5` prevented.
4. **Gemini Synthesis Studio & Ask BreatheSafe Coach (`src/ai.js`, `api/gemini.js`):**
   - Generates a structured daily routine timeline, 3-tier budget indoor air hacks (`Free ₹0`, `Low-Cost DIY`, `Smart Upgrade`), impact breakdowns, a 1-click **Family WhatsApp Alert Card**, audio readout, and fast Q&A via `/api/gemini` grounded in live telemetry.

### Local Verification

```bash
# Run all 29 automated unit & security tests
npm test

# Run static security, CSP, import-resolution, line-count, and complexity checks
npm run lint
```

Preview locally with any static HTTP server (or `vercel dev` with `GEMINI_API_KEY` configured, or via the header's optional memory-only BYOK drawer).

---

## Assumptions Made

- **Cigarette-Equivalence Baseline:** Uses Berkeley Earth's empirical equivalence (`22 µg/m³` PM2.5 ≈ `1` cigarette/day) to communicate daily inhalation risk intuitively to families.
- **Green-Buffer Commute Reduction:** Incorporates CityAirQ field findings showing that choosing routes behind a 5-meter vegetative buffer can reduce pedestrian particulate exposure by up to 3x and corridor CO2 impact by ~35%.
- **Spatial Grid Resolution & Indoor Modeling:** Open-Meteo pollutant and ECMWF PBL values represent city/neighborhood-scale atmospheric grids (~km resolution) rather than hyper-local room sensors; indoor PM2.5 reductions reflect peer-reviewed infiltration and filtration ranges for wet-mopping, draft-sealing, kitchen exhaust, DIY Corsi-Rosenthal box fans, and HEPA purifiers.
- **Phase 2 Roadmap:** Background mobile push alerts (PWA Service Worker + Web Push VAPID + scheduled inversion cron jobs) are intentionally scoped for V2 so V1 stays stateless, zero-dependency, and privacy-first; V1 bridges community sharing today via the 1-click **Family WhatsApp Alert Card**.
