// Pure, DOM-free parsers and client loader for free, keyless public market,
// economy, and global-trend feeds normalized to Omniviz signal schema v1.0.
import { normalizeFeedBundle, normalizeSignal } from './dataContract.js';
import {
  SAMPLE_REGIONS,
  SAMPLE_RELATIONS,
  SAMPLE_SIGNALS,
  SAMPLE_TIMELINE,
  SAMPLE_TRENDS,
} from './sampleSignals.js';

export const OMNIVIZ_LIVE_ENDPOINT = '/api/omniviz/signals';

export const LIVE_PROVIDER_META = Object.freeze([
  {
    id: 'coingecko',
    name: 'CoinGecko',
    domain: 'Markets',
    license: 'CoinGecko Public API (keyless, rate-limited)',
    url: 'https://www.coingecko.com/en/api',
  },
  {
    id: 'frankfurter',
    name: 'Frankfurter FX',
    domain: 'Economy / FX',
    license: 'Open source (ECB reference rates)',
    url: 'https://www.frankfurter.app/',
  },
  {
    id: 'world-bank',
    name: 'World Bank',
    domain: 'Macroeconomy',
    license: 'CC BY 4.0 (World Bank Open Data)',
    url: 'https://data.worldbank.org/',
  },
  {
    id: 'wikimedia',
    name: 'Wikimedia',
    domain: 'Global Trends',
    license: 'CC0 / Public Domain (Wikipedia top pageviews)',
    url: 'https://wikimedia.org/api/rest_v1/',
  },
]);

const clampScore = (n) => Math.max(0, Math.min(100, Math.round(n * 100) / 100));

const slugify = (text) =>
  String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);

function formatSignedPct(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '';
  const sign = num > 0 ? '+' : '';
  return `${sign}${num.toFixed(2)}%`;
}

function formatUsdPrice(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '';
  if (num >= 1000) return `$${Math.round(num).toLocaleString('en-US')}`;
  if (num >= 1) return `$${num.toFixed(2)}`;
  return `$${num.toFixed(4)}`;
}

/**
 * Parse CoinGecko `/coins/markets` JSON payload into normalized Market signals.
 * Score maps 24h momentum + market-cap prominence onto 0..100.
 */
export function parseCoinGeckoMarkets(payload, { now = new Date() } = {}) {
  if (!Array.isArray(payload)) {
    throw new TypeError('CoinGecko payload must be an array.');
  }
  const fallbackIso = new Date(now).toISOString();
  const signals = [];
  for (const coin of payload.slice(0, 6)) {
    if (!coin || typeof coin !== 'object') continue;
    const id = slugify(coin.id || coin.symbol);
    const name = typeof coin.name === 'string' ? coin.name.trim() : '';
    const symbol =
      typeof coin.symbol === 'string' ? coin.symbol.toUpperCase().trim() : '';
    if (!id || !name) continue;
    const change = Number(coin.price_change_percentage_24h);
    const price = Number(coin.current_price);
    const rank = Number(coin.market_cap_rank) || signals.length + 1;
    const momentum = Number.isFinite(change)
      ? Math.max(-25, Math.min(25, change))
      : 0;
    const score = clampScore(58 + momentum * 1.4 - (rank - 1) * 2.5);
    const delta = Number.isFinite(change) ? formatSignedPct(change) : '';
    const priceText = Number.isFinite(price) ? formatUsdPrice(price) : '';
    const metricLabel = [priceText, delta ? `${delta} 24h` : '']
      .filter(Boolean)
      .join(' · ');
    const observedAt =
      coin.last_updated && !Number.isNaN(new Date(coin.last_updated).getTime())
        ? coin.last_updated
        : fallbackIso;
    signals.push(
      normalizeSignal({
        id: `cg-${id}`,
        topic: symbol ? `${name} (${symbol})` : name,
        category: 'Markets',
        score,
        observedAt,
        source: 'coingecko-public',
        isSynthetic: false,
        region: 'Global',
        metricLabel,
        delta,
        url: `https://www.coingecko.com/en/coins/${encodeURIComponent(id)}`,
      }),
    );
  }
  return { signals };
}

/**
 * Parse Frankfurter FX `/latest` JSON payload (ECB daily reference rates).
 * Uses `payload.date` honestly so daily reference rates are never presented as intraday ticks.
 */
export function parseFrankfurterRates(payload, { now = new Date() } = {}) {
  if (!payload || typeof payload !== 'object' || !payload.rates) {
    throw new TypeError('Frankfurter payload must include rates.');
  }
  const base = String(payload.base || 'USD').toUpperCase();
  const dateStr =
    typeof payload.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(payload.date)
      ? `${payload.date}T16:00:00Z`
      : new Date(now).toISOString();
  const targets = [
    ['EUR', 'Euro', 78],
    ['GBP', 'British Pound', 72],
    ['JPY', 'Japanese Yen', 70],
    ['IDR', 'Indonesian Rupiah', 64],
    ['CNY', 'Chinese Yuan', 68],
    ['AUD', 'Australian Dollar', 60],
  ];
  const signals = [];
  for (const [code, label, baseScore] of targets) {
    const rate = Number(payload.rates[code]);
    if (!Number.isFinite(rate) || rate <= 0) continue;
    const formatted =
      rate >= 100
        ? Math.round(rate).toLocaleString('en-US')
        : rate.toFixed(rate >= 10 ? 2 : 4);
    signals.push(
      normalizeSignal({
        id: `fx-${base.toLowerCase()}-${code.toLowerCase()}`,
        topic: `${base}/${code} · ${label}`,
        category: 'Economy',
        score: baseScore,
        observedAt: dateStr,
        source: 'frankfurter-ecb',
        isSynthetic: false,
        region: code === 'IDR' ? 'Indonesia' : code === 'EUR' ? 'Europe' : code,
        metricLabel: `1 ${base} = ${formatted} ${code}`,
        delta: `${formatted} ${code}`,
        url: 'https://www.frankfurter.app/',
      }),
    );
  }
  return { signals };
}

/**
 * Parse World Bank v2 indicator JSON (`[meta, rows]`) into Economy signals
 * and regional comparison bars.
 */
export function parseWorldBankGdp(payload) {
  if (!Array.isArray(payload) || !Array.isArray(payload[1])) {
    throw new TypeError('World Bank payload must be a [meta, rows] array.');
  }
  const latestByCountry = new Map();
  for (const row of payload[1]) {
    if (!row || typeof row !== 'object') continue;
    const code = String(row.countryiso3code || row.country?.id || '').trim();
    const name = String(row.country?.value || code).trim();
    if (row.value === null || row.value === undefined || row.value === '') {
      continue;
    }
    const value = Number(row.value);
    const year = String(row.date || '').trim();
    if (!code || !name || !Number.isFinite(value) || !/^\d{4}$/.test(year)) {
      continue;
    }
    const existing = latestByCountry.get(code);
    if (!existing || Number(year) > Number(existing.year)) {
      latestByCountry.set(code, { code, name, value, year });
    }
  }
  const signals = [];
  const regions = [];
  for (const entry of latestByCountry.values()) {
    // Map real GDP growth [-4%, +10%] linearly onto [0, 100].
    const score = clampScore(((entry.value + 4) / 14) * 100);
    const sign = entry.value > 0 ? '+' : '';
    const growthLabel = `${sign}${entry.value.toFixed(1)}%`;
    signals.push(
      normalizeSignal({
        id: `wb-gdp-${entry.code.toLowerCase()}`,
        topic: `${entry.name} GDP growth`,
        category: 'Economy',
        score,
        observedAt: `${entry.year}-01-01T00:00:00Z`,
        source: 'world-bank-open-data',
        isSynthetic: false,
        region: entry.name,
        metricLabel: `${growthLabel} real GDP (${entry.year})`,
        delta: growthLabel,
        url: `https://data.worldbank.org/indicator/NY.GDP.MKTP.KD.ZG?locations=${encodeURIComponent(entry.code)}`,
      }),
    );
    regions.push({
      name: entry.name,
      score,
      label: `${growthLabel} (${entry.year})`,
    });
  }
  regions.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return { signals, regions };
}

const WIKI_SKIP_PREFIXES = [
  'Main_Page',
  'Special:',
  'Wikipedia:',
  'Portal:',
  'File:',
  'Help:',
  'Template:',
  'Category:',
  '-',
];

/**
 * Parse Wikimedia REST top-pageviews payload into Global Trend signals.
 * Normalizes rank #1 against the top article's view count (scaled 42..98).
 */
export function parseWikimediaTop(payload, dateIso = new Date().toISOString()) {
  const articles = payload?.items?.[0]?.articles;
  if (!Array.isArray(articles)) {
    throw new TypeError('Wikimedia payload must include items[0].articles.');
  }
  const filtered = articles
    .filter((item) => {
      if (!item || typeof item.article !== 'string') return false;
      const title = item.article.trim();
      if (!title) return false;
      if (WIKI_SKIP_PREFIXES.some((prefix) => title.startsWith(prefix))) {
        return false;
      }
      return Number.isFinite(Number(item.views)) && Number(item.views) > 0;
    })
    .slice(0, 6);
  const maxViews = filtered.reduce(
    (max, item) => Math.max(max, Number(item.views)),
    1,
  );
  const signals = filtered.map((item) => {
    const cleanTitle = item.article.replace(/_/g, ' ').trim();
    const views = Number(item.views);
    const score = clampScore(42 + (views / maxViews) * 56);
    const viewsText = `${(views / 1000).toFixed(views >= 1000000 ? 0 : 1)}k views`;
    return normalizeSignal({
      id: `wiki-${slugify(cleanTitle)}`,
      topic: cleanTitle,
      category: 'Trends',
      score,
      observedAt: dateIso,
      source: 'wikimedia-pageviews',
      isSynthetic: false,
      region: 'Global',
      metricLabel:
        views >= 1_000_000
          ? `${(views / 1_000_000).toFixed(2)}M views`
          : viewsText,
      delta: `#${item.rank || ''}`.trim() || undefined,
      url: `https://en.wikipedia.org/wiki/${encodeURIComponent(item.article)}`,
    });
  });
  return { signals };
}

/**
 * Derive explicit structural links between live signals inside the same category.
 * Labelled honestly as dataset grouping — not causal inference.
 */
export function deriveDatasetRelations(signals) {
  const byCategory = new Map();
  for (const signal of signals) {
    if (!byCategory.has(signal.category)) byCategory.set(signal.category, []);
    byCategory.get(signal.category).push(signal);
  }
  const relations = [];
  for (const [category, group] of byCategory.entries()) {
    const sorted = [...group].sort(
      (a, b) => b.score - a.score || a.id.localeCompare(b.id),
    );
    const anchor = sorted[0];
    if (!anchor) continue;
    for (let i = 1; i < Math.min(sorted.length, 5); i++) {
      relations.push({
        from: anchor.id,
        to: sorted[i].id,
        label: `Same category (${category})`,
      });
    }
  }
  return relations;
}

/**
 * Wrap the deterministic prototype dataset in the normalized bundle contract.
 */
export function buildSyntheticBundle() {
  return {
    ...normalizeFeedBundle({
      signals: SAMPLE_SIGNALS,
      relations: SAMPLE_RELATIONS,
      regions: SAMPLE_REGIONS,
      isSynthetic: true,
      fetchedAt: '2026-10-24T09:00:00Z',
      providers: [
        {
          id: 'synthetic-sample',
          name: 'Prototype sample',
          status: 'sample',
          count: SAMPLE_SIGNALS.length,
        },
      ],
    }),
    trends: SAMPLE_TRENDS,
    timeline: SAMPLE_TIMELINE,
  };
}

/**
 * Fetch normalized live market, economy, and trend signals from the same-origin
 * server proxy (`/api/omniviz/signals`). Throws on network or HTTP failure so
 * callers explicitly choose whether to show an error or fall back to sample data.
 */
export async function fetchLiveSignals({
  endpoint = OMNIVIZ_LIVE_ENDPOINT,
  fetchImpl = (...args) => globalThis.fetch(...args),
  signal,
} = {}) {
  const response = await fetchImpl(endpoint, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });
  let body = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (!response.ok) {
    const msg =
      body?.error || `Live signals request failed (HTTP ${response.status}).`;
    const error = new Error(msg);
    error.status = response.status;
    error.providers = Array.isArray(body?.providers) ? body.providers : [];
    throw error;
  }
  return normalizeFeedBundle(body);
}
