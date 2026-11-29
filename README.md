# BreatheSafe Urban AI — Urban Smog & Lifestyle Impact Assistant

Zero-dependency ES2022 Vanilla JS & pure CSS3 application helping families and communities navigate severe winter smog with live Open-Meteo atmospheric inversion modeling, deterministic household exposure calculations, and grounded Google Gemini AI guidance.

## Architecture Highlights

- **Deterministic Science First (`src/smog-engine.js`, `src/impact-engine.js`)**:
  - Computes US EPA AQI & India CPCB NAQI from PM2.5, Atmospheric Ventilation Coefficient (`VC = PBL_height_m * wind_speed_m_s`), Winter Temperature Inversion Lock (`PBL < 400 m` or `VC < 6000 m²/s`), and the optimal 2-hour safe dispersion window across the next 24 hours.
  - Simulates indoor PM2.5 infiltration, daily lung exposure saved (`µg/day`), Berkeley Earth cigarette-equivalents avoided (`22 µg/m³ = 1 cig/day`), CityAirQ 5m green-buffered route protection, and weekly `kg CO2` / `mg PM2.5` prevented before invoking GenAI.
- **Live Data & Hardened GenAI (`src/weather-api.js`, `src/ai.js`, `api/gemini.js`)**:
  - Fetches live geocoding, air quality, and boundary-layer forecast data from Open-Meteo (`boundary_layer_height` with diurnal fallback).
  - Queries active Gemini free-tier models in strict priority order: `gemini-3.5-flash-lite` -> `gemini-3.8-flash` -> `gemini-3.6-flash`.
  - Includes hardened Vercel proxy `api/gemini.js` (`POST`, `415` on invalid `Content-Type`, `< 20 KB` payload bound, `12s` `AbortController` timeout, `no-store` & security headers) plus optional session-only in-memory BYOK key closure (never saved to `localStorage`, `sessionStorage`, or cookies).
- **Security & Accessibility (`src/security.js`, `src/ui-accessibility.js`)**:
  - Zero `.innerHTML` with dynamic data (`createSafeElement` + `textContent` + `DocumentFragment`), C0/C1 control-char stripping, prototype-pollution-safe JSON parsing, and strict CSP in `index.html` and `vercel.json`.
  - WCAG 2.1 AA contrast, skip link, semantic landmarks, `aria-live="polite"`, keyboard-navigable WAI-ARIA tabs, and Web Speech API "Read Advisory Aloud".

## Quick Start

1. Run automated unit tests (`node test.js`):
   ```bash
   npm test
   ```
2. Run static security & code-quality gate:
   ```bash
   npm run lint
   ```
3. Preview locally with any static server (or deploy to Vercel with `GEMINI_API_KEY` environment variable set for `/api/gemini`), or enter a temporary session-only Gemini API key in the header BYOK input.
