<div align="center">

# 🌐 Omniviz

**A free, open-source, real-time worldwide simulation of markets, global events, and the economy.**

Designed for **analysts, marketers, and content creators** to explore trends, connect signals, and see what is happening across the globe in real time.

[![License: MIT](https://img.shields.io/badge/license-MIT-4fe3ff?style=flat-square)](LICENSE)
[![Fork of God's Eye View](https://img.shields.io/badge/fork_of-God's_Eye_View-blue?style=flat-square)](https://github.com/bilawalsidhu/gods-eye-view)
[![AI Contributors Welcome](https://img.shields.io/badge/AI_contributors-welcome-6ee7b7?style=flat-square)](CONTRIBUTING.md#ai-assisted-and-ai-agent-contributors)

**[Vision](#-vision) · [Upstream Attribution](#-fork-attribution) · [Open Source & AI Contributors](#-open-source--ai-contributors) · [Quick Start](#-quick-start) · [Prototype Roadmap](#-omniviz-prototype-integration) · [Contributing](CONTRIBUTING.md)**

</div>

---

## 🎯 Vision

**Omniviz** aims to give analysts, marketers, and content creators a single live, explorable window into the world:

- **Markets & Economy:** Track economic shifts, sector momentum, and global signals side by side on a 3D globe.
- **Trends & Signals:** Search topics, surface emerging patterns, and connect relationships across regions rather than reading isolated charts.
- **Global Simulation:** Combine real-time public world feeds with modular visualization layers so you can see *what* is happening and *where* it connects.
- **Honest Data:** Every view distinguishes live public feeds from synthetic or modeled sample data.

---

## 🙏 Fork Attribution

Omniviz is an independent, community-driven **fork of [God's Eye View](https://github.com/bilawalsidhu/gods-eye-view)**, originally created and maintained by **Bilawal Sidhu** and **Sameh Khamis** at Halfpixel.

- The upstream MIT copyright notice is preserved in [`LICENSE`](LICENSE).
- This repository is **not affiliated with, endorsed by, or an official product of** God's Eye View, Halfpixel, or Metaversity LLC.
- Omniviz does **not** use or promote any upstream hosted service, commercial plan, or waitlist.

All core 3D globe, rendering, flight/vessel/satellite/weather/camera/news layer plumbing, and server proxy architecture currently in this branch come from the upstream God's Eye View foundation.

---

## 🤝 Open Source & AI Contributors

- **Free & open source (MIT):** Omniviz has **no paid plans, no subscriptions, no paywalls, and no charges** from this project. You can run, inspect, fork, and extend the source code freely under the [MIT License](LICENSE). Third-party bundled/live datasets remain under their own terms — see [DATA_SOURCES.md](DATA_SOURCES.md).
- **Solo-maintained today:** Omniviz is currently maintained solely by [**@DhikaIsAlbani**](https://github.com/DhikaIsAlbani).
- **AI contributors explicitly welcome:** This project actively embraces **AI coding agents and AI-assisted contributors** alongside human contributors. See [CONTRIBUTING.md](CONTRIBUTING.md#ai-assisted-and-ai-agent-contributors) for practical expectations on disclosure, testing, and data honesty.

---

## 🧩 Omniviz Signal Workspace (Integrated)

The **Omniviz V1.1.0 prototype frontend modules** are integrated directly into the globe chrome (click **Signals** in the top-left corner) — with **no accounts, no MongoDB, and no backend auth required**:

- **Normalized signal contract** (`src/omniviz/dataContract.js`) — schema v1.0 (`normalizeSignal`, `normalizeFeedBundle`).
- **Live keyless public feeds** (`src/omniviz/liveFeeds.js` + `GET /api/omniviz/signals` in `server/providers/omniviz.js`):
  - **Markets:** [CoinGecko Public API](https://www.coingecko.com/en/api) (top assets, USD price & 24h change)
  - **FX / Economy:** [Frankfurter](https://www.frankfurter.app/) (daily ECB reference exchange rates)
  - **Macroeconomy:** [World Bank Open Data](https://data.worldbank.org/) (latest annual real GDP growth, CC BY 4.0)
  - **Global Trends:** [Wikimedia Top Pageviews](https://wikimedia.org/api/rest_v1/) (yesterday’s UTC top Wikipedia articles, CC0 / Public Domain)
- **Topic constellation** — interactive WebGL1 3D view with search, category filter, details panel, reduced-motion support, and an honest 2D SVG fallback.
- **Modular workspace** — Overview metrics, Topic leaderboard, Attention timeline (hidden in Live snapshot mode to avoid mixing synthetic points with live feeds), Regional comparison, Signal feed, and local `localStorage` Watchlist.
- **Honest data labeling** — defaults to clearly labelled `SYNTHETIC SAMPLE DATA` until you switch to **Live Feeds**, shows per-provider status (`ok` / `offline`), and never substitutes synthetic data silently under Live mode.

---

## 🌍 What the Inherited Globe Foundation Provides

Inherited from upstream God's Eye View, running locally in your browser:

- **Photorealistic / satellite 3D globe** (CesiumJS, keyless Esri World Imagery + terrain default, automatic OSM fallback)
- **Live & public world layers:** flights, military traffic, vessels, satellites, earthquakes, active fires, weather radar/wind/cyclones, public CCTV cameras, transit/rail, radio stations, launches, and news events
- **Exploration tools:** click-to-track targets, context cards, shareable URLs, keyless place/coordinate search, visual sensor styles, Director Mode scenes, and a local MCP server (`npm run mcp`)
- **Voice & chat (optional):** bring your own OpenAI or Gemini API key if you want natural-language voice/chat globe control

> **Scope note:** This project focuses on **public events, markets, trends, assets, infrastructure, and systems**. It does not build features for named-person search, face recognition, or tracking private individuals.

---

## ⚡ Quick Start

**No account or API key is required to run locally.** The app starts on keyless Esri World Imagery with keyless terrain (OSM fallback if unreachable).

### Terminal (recommended)

Use **Node.js 24.x (`>=24.14.0 <25`)**; Node 24.22.1+ includes recent security fixes.

```bash
git clone https://github.com/DhikaIsAlbani/omniviz.git
cd omniviz
npm ci
npm run doctor
npm run dev
```

Open `http://localhost:4173`.

### Docker

```bash
git clone https://github.com/DhikaIsAlbani/omniviz.git
cd omniviz
docker compose up
```

Open `http://localhost:4173`. Docker binds to `127.0.0.1` by default.

### Useful commands

```bash
npm run build            # Production Vite build
npm test                 # Standalone unit tests (no network required)
npm run format:check     # Prettier formatting check
npm run check:boundaries # Import-direction and package-boundary checks
npm run mcp              # Local MCP server
```

---

## 🔑 Optional Third-Party Provider Keys

Omniviz itself is completely free and charges nothing. Some upstream **optional** external data providers require your own account or key if you choose to enable them (configured via `.env` or the local dev-only Provider Settings panel — see [`.env.example`](.env.example)):

- **No key needed:** Esri World Imagery, OSM fallback, anonymous OpenSky, adsb.lol, USGS, CelesTrak, NOAA/ECMWF weather, GDELT news, Radio Browser, public CCTV, Launch Library 2 public access, GBFS, transit feeds, and bundled datasets.
- **Optional free third-party signup:** Cesium ion (eligible personal/non-commercial use), NASA FIRMS, TomTom, Mapillary, World News API, OpenSky OAuth.
- **Optional user-supplied metered third-party APIs:** Google Maps (direct photorealistic 3D tiles / place search / Street View), OpenAI / Gemini (voice & chat), Liveuamap, or higher-quota Launch Library 2 tokens. These are billed directly by those providers if *you* configure your own key — Omniviz has no billing layer.

---

## 🔒 Security & Sharing

By default the server binds to `localhost` only. Secrets stay server-side in `server/providers/` except the three deliberately client-side keys (`GOOGLE_MAPS_API_KEY`, `CESIUM_ION_TOKEN`, `MAPILLARY_CLIENT_TOKEN`). Read [SECURITY.md](SECURITY.md) before exposing an instance on a LAN or behind a reverse proxy.

Never commit `.env` or real API keys.

---

## ⚠️ Disclaimer & Data Terms

Omniviz is an exploratory open-source visualization of public, modeled, and (in prototype modules) synthetic data. Data may be delayed, incomplete, inferred, or wrong. Do **not** rely on it for financial/investment decisions, flight or maritime navigation, emergency response, or other safety-critical operations.

- **Code license:** [MIT License](LICENSE)
- **Bundled & live datasets:** Subject to their own licenses/terms (some bundled upstream datasets such as TeleGeography submarine cables and Bhote Koshi event imagery are non-commercial). See [DATA_SOURCES.md](DATA_SOURCES.md) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
- **Security model:** [SECURITY.md](SECURITY.md)
- **Contributing (humans & AI agents):** [CONTRIBUTING.md](CONTRIBUTING.md)
