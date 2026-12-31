# AGENTS.md — Guide for AI Contributors

Welcome! **Omniviz** actively welcomes AI coding agents and AI-assisted contributions alongside human contributors.

## Project Identity & Direction

- **What this is:** Omniviz is a free, open-source, real-time worldwide simulation of markets, global events, and the economy — designed for analysts, marketers, and content creators to explore trends across the globe.
- **Upstream fork:** Independent fork of [God's Eye View](https://github.com/bilawalsidhu/gods-eye-view) by Bilawal Sidhu and Sameh Khamis. Preserve the upstream MIT copyright notice in `LICENSE` and third-party dataset notices in `DATA_SOURCES.md` and `THIRD_PARTY_NOTICES.md`.
- **No charges / open source:** MIT-licensed with no paid plans, subscriptions, paywalls, or waitlists. Do not add monetization, billing, or mandatory account/database dependencies for core exploration features.
- **Maintainer:** Currently solo-maintained by `@DhikaIsAlbani`. Keep PRs small, focused, and easy to review.

## Non-Negotiable Ground Rules

1. **Data honesty:** Always distinguish live public feeds from synthetic, simulated, or illustrative sample data. Never label synthetic sample signals or modeled outputs as live market, economic, or world intelligence.
2. **Scope & privacy:** Focus on public events, markets, trends, assets, infrastructure, and systems. Never add named-person search, face recognition, tracking of private individuals, unauthorized scraping, or private/paywalled datasets.
3. **Secrets & security:** Never commit `.env` or real keys. Server-side secrets belong in `server/providers/`; only the deliberately client-side keys documented in `SECURITY.md` may enter browser builds.
4. **Transparency:** Note AI assistance in PR descriptions (see `.github/pull_request_template.md`) and report honestly which checks ran, passed, failed, or could not run.

## Architecture & Key Paths

- `src/omniviz/` — Frontend-only Omniviz signal modules:
  - `dataContract.js` — Normalized signal schema v1.0 (`normalizeSignal`, `normalizeFeedBundle`). Pure, DOM-free.
  - `sampleSignals.js` — Deterministic synthetic sample topics, relations, and illustrative regional scores.
  - `liveFeeds.js` — Pure parsers and client loader for free, keyless public feeds (CoinGecko Markets, Frankfurter ECB FX, World Bank GDP growth, Wikimedia Top Pageviews).
  - `dataAdapter.js` — Validation, deduping, deterministic layout, and filtering (`buildVizState`, `filterIds`). Pure, DOM-free.
  - `catalog.js` — Workspace module catalog and default layout (frontend-only, no backend required).
  - `glMath.js` & `engine.js` — Dependency-free WebGL1 constellation renderer (orbit, zoom, picking, adaptive DPR, context-loss recovery, full disposal).
  - `constellationView.js` — UI shell around the engine with search, category filter, details panel, keyboard support, reduced motion, and an honest 2D SVG fallback.
  - `omniviz.css` — Scoped `.cv*` and `.ovz*` styles.
  - `omniviz.test.mjs` — Standalone Node unit tests for the Omniviz data layer, live feed parsers, and math helpers.
- `server/providers/omniviz.js` — Same-origin cached proxy (`GET /api/omniviz/signals`) for the four keyless public feeds with `admitSameSiteKeyless`, byte caps, timeouts, and honest partial-failure reporting.
- `src/ui/views/panels/OmnivizWorkspace.vue` — Floating toggle chip + Signal Workspace drawer mounted inside `src/ui/views/SceneChromeView.vue`. Persists module selection & watchlist locally in `localStorage`.
- `src/layers/`, `src/sources/`, `src/ui/`, `src/app/`, `server/providers/` — Inherited God's Eye View architecture. See `docs/CODE-BOUNDARIES.md` before changing imports across layers or exports.

## Important Repo Conventions

- **Formatting:** Prettier config in `.prettierrc.json` (2 spaces, single quotes, semicolons, LF endings).
- **Internal package name:** `package.json` still keeps `"name": "gods-eye-view"` for internal self-imports across existing tests and `scripts/check-import-directions.mjs`. Do not rename it without updating all self-imports and `src/tools/localServer.test.mjs` in a dedicated PR.
- **View host contract:** `src/tooling/applicationHtml.test.mjs` asserts that `index.html`'s `data-gev-view` elements match `APPLICATION_VIEWS` in `src/ui/views/index.js` in exact order, and that `loader-status` text remains intact.
- **Material Symbols subset:** `src/materialSymbolsSubset.test.mjs` checks that any Material Symbols glyph name used in `src/` exists in `index.html`'s `icon_names` query param. Prefer Unicode glyphs or existing icons when adding quick UI controls.
- **Node version:** `package.json` engines require Node `>=24.14.0 <25` (prefer 24.22.1+).
- **No network in unit tests:** `npm test` runs offline (`src/testSupport/noNetwork.mjs`).

## Verification Commands

```bash
npm run build            # Production Vite build
npm test                 # Standalone unit tests
npm run format:check     # Prettier check across runtime/scoped files
npm run check:boundaries # Import-direction and package-boundary checks
node --test src/omniviz/omniviz.test.mjs  # Fast check for Omniviz signal modules
```
