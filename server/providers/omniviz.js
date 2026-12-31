// Same-origin cached proxy for Omniviz free, keyless public market, economy, and trend feeds.
import {
  deriveDatasetRelations,
  parseCoinGeckoMarkets,
  parseFrankfurterRates,
  parseWikimediaTop,
  parseWorldBankGdp,
} from '../../src/omniviz/liveFeeds.js';
import { normalizeFeedBundle } from '../../src/omniviz/dataContract.js';
import { readCappedResponseText } from './common/http.js';
import { admitSameSiteKeyless } from './common/same-site.js';

const CACHE_TTL_MS = 5 * 60 * 1000;
const TIMEOUT_MS = 8_000;
const MAX_BYTES = 512 * 1024;
const USER_AGENT =
  'omniviz-signals-proxy/1.0 (+https://github.com/DhikaIsAlbani/omniviz)';

const COINGECKO_URL =
  'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=6&page=1&sparkline=false&price_change_percentage=24h';
const FRANKFURTER_URL =
  'https://api.frankfurter.app/latest?from=USD&to=EUR,GBP,JPY,IDR,CNY,AUD';
const WORLD_BANK_URL =
  'https://api.worldbank.org/v2/country/USA;CHN;DEU;JPN;IDN;IND/indicator/NY.GDP.MKTP.KD.ZG?format=json&mrnev=1';

/** Build Wikimedia's yesterday-UTC URL (pageviews publish after UTC day close). */
export function wikimediaTopUrl(now = new Date()) {
  const day = new Date(Date.parse(new Date(now).toISOString()) - 86_400_000);
  const y = day.getUTCFullYear();
  const m = String(day.getUTCMonth() + 1).padStart(2, '0');
  const d = String(day.getUTCDate()).padStart(2, '0');
  return {
    url: `https://wikimedia.org/api/rest_v1/metrics/pageviews/top/en.wikipedia/all-access/${y}/${m}/${d}`,
    dateIso: `${y}-${m}-${d}T23:59:59Z`,
  };
}

async function fetchJsonCapped(url, { fetchImpl, timeoutMs }) {
  const response = await fetchImpl(url, {
    method: 'GET',
    redirect: 'manual',
    headers: {
      Accept: 'application/json',
      'User-Agent': USER_AGENT,
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (response.status >= 300 && response.status < 400) {
    throw new Error('upstream redirected');
  }
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  const { tooLarge, text } = await readCappedResponseText(response, MAX_BYTES);
  if (tooLarge) throw new Error('upstream response exceeded size cap');
  return JSON.parse(text);
}

function safeErrorText(error) {
  return String(error?.message || 'request failed')
    .replace(/[a-z][a-z0-9+.-]*:\/\/\S*/gi, '<url>')
    .slice(0, 120);
}

/**
 * Fetch and normalize all four free, keyless public feeds concurrently.
 * Partial failures are reported honestly in `providers` rather than hidden.
 */
export async function collectLiveSignals({
  fetchImpl = (...args) => globalThis.fetch(...args),
  now = () => new Date(),
  timeoutMs = TIMEOUT_MS,
} = {}) {
  const stamp = now();
  const wiki = wikimediaTopUrl(stamp);
  const jobs = [
    {
      id: 'coingecko',
      name: 'CoinGecko',
      domain: 'Markets',
      run: async () =>
        parseCoinGeckoMarkets(
          await fetchJsonCapped(COINGECKO_URL, { fetchImpl, timeoutMs }),
          { now: stamp },
        ),
    },
    {
      id: 'frankfurter',
      name: 'Frankfurter FX',
      domain: 'Economy / FX',
      run: async () =>
        parseFrankfurterRates(
          await fetchJsonCapped(FRANKFURTER_URL, { fetchImpl, timeoutMs }),
          { now: stamp },
        ),
    },
    {
      id: 'world-bank',
      name: 'World Bank',
      domain: 'Macroeconomy',
      run: async () =>
        parseWorldBankGdp(
          await fetchJsonCapped(WORLD_BANK_URL, { fetchImpl, timeoutMs }),
        ),
    },
    {
      id: 'wikimedia',
      name: 'Wikimedia',
      domain: 'Global Trends',
      run: async () =>
        parseWikimediaTop(
          await fetchJsonCapped(wiki.url, { fetchImpl, timeoutMs }),
          wiki.dateIso,
        ),
    },
  ];

  const settled = await Promise.allSettled(jobs.map((job) => job.run()));
  const signals = [];
  const regions = [];
  const providers = [];

  settled.forEach((result, idx) => {
    const job = jobs[idx];
    if (result.status === 'fulfilled') {
      const gotSignals = result.value.signals || [];
      signals.push(...gotSignals);
      if (Array.isArray(result.value.regions)) {
        regions.push(...result.value.regions);
      }
      providers.push({
        id: job.id,
        name: job.name,
        domain: job.domain,
        status: 'ok',
        count: gotSignals.length,
      });
    } else {
      providers.push({
        id: job.id,
        name: job.name,
        domain: job.domain,
        status: 'error',
        count: 0,
        error: safeErrorText(result.reason),
      });
    }
  });

  if (signals.length === 0) {
    return {
      status: 502,
      body: {
        error:
          'All live public signal providers failed or returned no records.',
        providers,
        fetchedAt: stamp.toISOString(),
        isSynthetic: false,
      },
    };
  }

  const bundle = normalizeFeedBundle({
    signals,
    relations: deriveDatasetRelations(signals),
    regions,
    providers,
    fetchedAt: stamp.toISOString(),
    isSynthetic: false,
  });
  return { status: 200, body: bundle };
}

/**
 * Vite middleware plugin serving `GET /api/omniviz/signals` with in-memory
 * TTL caching and same-site request checks.
 */
export function omnivizSignalsProxy({
  fetchImpl = (...args) => globalThis.fetch(...args),
  now = () => Date.now(),
  cacheTtlMs = CACHE_TTL_MS,
  timeoutMs = TIMEOUT_MS,
} = {}) {
  let cached = null;
  let inflight = null;

  async function handler(req, res, next) {
    if (req.method !== 'GET') {
      if (typeof next === 'function') return next();
      res.statusCode = 405;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Method not allowed' }));
      return;
    }
    const ts = now();
    if (cached && ts - cached.at < cacheTtlMs) {
      res.statusCode = cached.result.status;
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'public, max-age=60');
      res.end(JSON.stringify({ ...cached.result.body, cached: true }));
      return;
    }
    try {
      if (!inflight) {
        inflight = collectLiveSignals({
          fetchImpl,
          now: () => new Date(now()),
          timeoutMs,
        }).finally(() => {
          inflight = null;
        });
      }
      const result = await inflight;
      if (result.status === 200) {
        cached = { at: now(), result };
      }
      res.statusCode = result.status;
      res.setHeader('Content-Type', 'application/json');
      res.setHeader(
        'Cache-Control',
        result.status === 200 ? 'public, max-age=60' : 'no-store',
      );
      res.end(JSON.stringify({ ...result.body, cached: false }));
    } catch (error) {
      res.statusCode = 502;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: safeErrorText(error) }));
    }
  }

  const guarded = (req, res, next) => {
    if (admitSameSiteKeyless(req, res)) return undefined;
    return handler(req, res, next);
  };

  function mount(server) {
    server.middlewares.use('/api/omniviz/signals', guarded);
  }

  return {
    name: 'omniviz-signals-proxy',
    configureServer: mount,
    configurePreviewServer: mount,
  };
}
