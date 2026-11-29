---
site: 'BreatheSafe Urban AI — Urban Smog & Lifestyle Impact Assistant'
intent: dashboard
material: flat
tokens:
  colors:
    primary: '#0f5c4d'
    background: '#f5f7f4'
    foreground: '#141a18'
    surface: '#ffffff'
    muted: '#43504c'
    border: '#d4ddd6'
  typography:
    sans: Figtree
    display: Outfit
    mono: JetBrains Mono
    base: 16
  radii:
    sm: 8
    md: 12
    lg: 20
    full: 999
---

# Design System: BreatheSafe Urban AI

## 1. Visual Theme & Atmosphere

A restrained, daylight-editorial environmental health interface built for rapid comprehension under severe winter smog conditions. Density is Daily App Balanced (5/10) with asymmetric 5fr/7fr workspace splits, generous negative space, crisp 1px structural borders, and zero decorative neon or synthetic card clutter.

## 2. Color Palette & Roles

- **Primary**: `#0f5c4d` — Deep Pine Teal brand accent for CTAs, active tabs, and focus rings (hover `#0a463a`, soft surface `#e4f1ec`)
- **Background**: `#f5f7f4` — Canvas Mist primary page background
- **Surface**: `#ffffff` — Pure Linen elevated panels and form surfaces (`#edf2ee` subtle mineral tint)
- **Text**: `#141a18` — Deep Slate Ink primary typography (never `#000000`)
- **Secondary Text**: `#43504c` — Muted Graphite telemetry labels and captions (>= 6.5:1 contrast)
- **Border**: `#d4ddd6` — 1px Whisper Border separating zones cleanly
- **Semantic AQI Status Scales** (paired with text labels and icons, all >= 4.8:1 contrast on light canvas):
  - Good (`#126b41`), Moderate (`#8f5c00`), Sensitive (`#b84400`), Unhealthy (`#b91c1c`), Hazardous (`#7f1d1d`)

## 3. Typography Rules

- **Display**: `'Outfit'`, `'Figtree'`, system-ui — Track-tight headings (`-0.025em`), balanced wrapping (`text-wrap: balance`)
- **Body**: `'Figtree'`, system-ui — `1rem` minimum body size, `1.6` leading, `68ch` max measure
- **Mono**: `'JetBrains Mono'`, ui-monospace — Strict `tabular-nums` for AQI scores, µg/m³, PBL ceiling, Ventilation Coefficient, and timestamps
- **Banned**: `Inter`, `Plus Jakarta Sans`, generic serifs, pure black (`#000000`), gradient headline text, emoji icons

## 4. Component Stylings

- **Buttons**: Minimum `44px` height, `touch-action: manipulation`, subtle `transform` press feedback (`160ms`), no outer neon glow
- **Cards & Panels**: Bordered flat surfaces (`1px solid #d4ddd6`, `1.25rem` radius), diffused neutral shadow (`0 12px 32px -18px rgba(20, 26, 24, 0.14)`), never nested decorative cards
- **Inputs & Controls**: Explicit `<label for>` above controls, `44px` minimum height including range sliders, `2px` offset `3px solid #0f5c4d` focus-visible rings, accessible placeholder contrast (`#515e5a`)
- **Loading & Empty States**: Explicit text states ending with `…` and informative fallback messages when arrays are empty or APIs unreachable

## 5. Layout Principles

- Asymmetric desktop grids (`5fr 7fr` hero & simulator, `7fr 5fr` AI studio), max-width `1380px`, `scroll-margin-top` on anchor sections
- Strict single-column collapse below `768px` with zero horizontal page overflow down to `360px`
- Zero overlapping text or badges; `min-width: 0` and `overflow-wrap: anywhere` on all flex/grid text containers

## 6. Motion & Interaction

- Composite-only CSS transitions (`transform`, `opacity`, `background-color`, `border-color`) — never `transition: all`
- Full `@media (prefers-reduced-motion: reduce)` compliance disabling non-essential transitions and scroll animations
