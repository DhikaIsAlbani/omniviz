import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SIGNAL_SCHEMA_VERSION,
  normalizeFeedBundle,
  normalizeSignal,
} from './dataContract.js';
import { buildVizState, filterIds } from './dataAdapter.js';
import {
  buildSyntheticBundle,
  deriveDatasetRelations,
  fetchLiveSignals,
  parseCoinGeckoMarkets,
  parseFrankfurterRates,
  parseWikimediaTop,
  parseWorldBankGdp,
} from './liveFeeds.js';
import {
  SAMPLE_REGIONS,
  SAMPLE_RELATIONS,
  SAMPLE_SIGNALS,
  SAMPLE_TIMELINE,
} from './sampleSignals.js';
import { DEFAULT_OMNIVIZ_LAYOUT, OMNIVIZ_MODULES } from './catalog.js';
import * as M from './glMath.js';

const sample = () => buildVizState(SAMPLE_SIGNALS, SAMPLE_RELATIONS);

test('normalizeSignal validates, trims, rounds, and defaults synthetic flag', () => {
  const s = normalizeSignal({
    id: '  ev-battery  ',
    topic: '  EV Battery  ',
    score: 72.456,
    observedAt: '2026-10-24T09:00:00Z',
  });
  assert.equal(s.schemaVersion, SIGNAL_SCHEMA_VERSION);
  assert.equal(s.id, 'ev-battery');
  assert.equal(s.topic, 'EV Battery');
  assert.equal(s.category, 'Uncategorized');
  assert.equal(s.source, 'synthetic-sample');
  assert.equal(s.score, 72.46);
  assert.equal(s.isSynthetic, true);
  assert.equal('url' in s, false);
  assert.throws(() => normalizeSignal(null), TypeError);
  assert.throws(
    () => normalizeSignal({ id: 'x', topic: 'X', score: 101 }),
    RangeError,
  );
  assert.throws(
    () =>
      normalizeSignal({ id: 'x', topic: 'X', score: 50, observedAt: 'nope' }),
    TypeError,
  );
});

test('normalizeSignal keeps safe enrichment fields and strips unsafe URLs', () => {
  const ok = normalizeSignal({
    id: 'btc',
    topic: 'Bitcoin',
    category: 'Markets',
    score: 64,
    isSynthetic: false,
    source: 'coingecko-public',
    metricLabel: '$90,000 · +2.10% 24h',
    delta: '+2.10%',
    region: 'Global',
    url: 'https://www.coingecko.com/en/coins/bitcoin',
  });
  assert.equal(ok.isSynthetic, false);
  assert.equal(ok.metricLabel, '$90,000 · +2.10% 24h');
  assert.equal(ok.delta, '+2.10%');
  assert.equal(ok.region, 'Global');
  assert.equal(ok.url, 'https://www.coingecko.com/en/coins/bitcoin');

  const badUrl = normalizeSignal({
    id: 'xss',
    topic: 'Unsafe',
    score: 20,
    url: 'javascript:alert(1)',
  });
  assert.equal('url' in badUrl, false);
});

test('normalizeFeedBundle deduplicates, rejects invalid rows, and tracks synthetic state', () => {
  const bundle = normalizeFeedBundle({
    signals: [
      {
        id: 'a',
        topic: 'Alpha',
        score: 50,
        isSynthetic: false,
        source: 'test',
      },
      { id: 'a', topic: 'Duplicate', score: 70, isSynthetic: false },
      { id: 'b', topic: 'Bad score', score: 999 },
    ],
    relations: [{ from: 'a', to: 'b', label: 'test' }, { from: 'missing' }],
    regions: [{ name: 'Indonesia', score: 65, label: '+5.0% (2025)' }],
  });
  assert.equal(bundle.signals.length, 1);
  assert.equal(bundle.rejected.length, 2);
  assert.equal(bundle.isSynthetic, false);
  assert.equal(bundle.regions[0].name, 'Indonesia');
  assert.equal(bundle.relations.length, 1);
});

test('parseCoinGeckoMarkets normalizes live crypto market signals', () => {
  const { signals } = parseCoinGeckoMarkets(
    [
      {
        id: 'bitcoin',
        symbol: 'btc',
        name: 'Bitcoin',
        current_price: 94210.4,
        price_change_percentage_24h: 3.42,
        market_cap_rank: 1,
        last_updated: '2026-12-30T12:00:00Z',
      },
      {
        id: 'ethereum',
        symbol: 'eth',
        name: 'Ethereum',
        current_price: 3420.1,
        price_change_percentage_24h: -1.5,
        market_cap_rank: 2,
      },
    ],
    { now: '2026-12-30T12:05:00Z' },
  );
  assert.equal(signals.length, 2);
  assert.equal(signals[0].id, 'cg-bitcoin');
  assert.equal(signals[0].category, 'Markets');
  assert.equal(signals[0].isSynthetic, false);
  assert.equal(signals[0].source, 'coingecko-public');
  assert.equal(signals[0].delta, '+3.42%');
  assert.match(signals[0].metricLabel, /^\$94,210/);
  assert.ok(signals[0].score > signals[1].score);
});

test('parseFrankfurterRates uses ECB reference date honestly', () => {
  const { signals } = parseFrankfurterRates({
    base: 'USD',
    date: '2026-12-30',
    rates: { EUR: 0.9214, IDR: 16210, JPY: 155.3 },
  });
  assert.equal(signals.length, 3);
  const idr = signals.find((s) => s.id === 'fx-usd-idr');
  assert.equal(idr.observedAt, '2026-12-30T16:00:00.000Z');
  assert.equal(idr.isSynthetic, false);
  assert.equal(idr.source, 'frankfurter-ecb');
  assert.equal(idr.region, 'Indonesia');
  assert.equal(idr.metricLabel, '1 USD = 16,210 IDR');
});

test('parseWorldBankGdp picks latest year per economy and builds regions', () => {
  const { signals, regions } = parseWorldBankGdp([
    { page: 1 },
    [
      {
        country: { id: 'ID', value: 'Indonesia' },
        countryiso3code: 'IDN',
        date: '2024',
        value: 5.03,
      },
      {
        country: { id: 'ID', value: 'Indonesia' },
        countryiso3code: 'IDN',
        date: '2025',
        value: 5.15,
      },
      {
        country: { id: 'US', value: 'United States' },
        countryiso3code: 'USA',
        date: '2025',
        value: 2.4,
      },
      {
        country: { id: 'DE', value: 'Germany' },
        countryiso3code: 'DEU',
        date: '2025',
        value: null,
      },
    ],
  ]);
  assert.equal(signals.length, 2);
  assert.equal(regions.length, 2);
  assert.equal(regions[0].name, 'Indonesia');
  assert.match(regions[0].label, /\+5\.2% \(2025\)/);
  assert.ok(signals.every((s) => s.isSynthetic === false));
});

test('parseWikimediaTop skips non-article namespaces and scales views', () => {
  const { signals } = parseWikimediaTop(
    {
      items: [
        {
          articles: [
            { article: 'Main_Page', views: 5000000, rank: 1 },
            { article: 'Special:Search', views: 2000000, rank: 2 },
            { article: 'Artificial_intelligence', views: 1200000, rank: 3 },
            { article: 'World_economy', views: 600000, rank: 4 },
          ],
        },
      ],
    },
    '2026-12-29T23:59:59Z',
  );
  assert.equal(signals.length, 2);
  assert.equal(signals[0].topic, 'Artificial intelligence');
  assert.equal(signals[0].category, 'Trends');
  assert.equal(signals[0].score, 98);
  assert.equal(signals[0].metricLabel, '1.20M views');
  assert.ok(signals[1].score < signals[0].score);
});

test('deriveDatasetRelations links same-category items and labels them honestly', () => {
  const links = deriveDatasetRelations([
    { id: 'a', category: 'Markets', score: 90 },
    { id: 'b', category: 'Markets', score: 70 },
    { id: 'c', category: 'Trends', score: 80 },
  ]);
  assert.deepEqual(links, [
    { from: 'a', to: 'b', label: 'Same category (Markets)' },
  ]);
});

test('fetchLiveSignals validates responses and throws honest error on HTTP failure', async () => {
  const okBundle = await fetchLiveSignals({
    fetchImpl: async () =>
      Response.json({
        signals: [
          {
            id: 'cg-bitcoin',
            topic: 'Bitcoin',
            category: 'Markets',
            score: 64,
            source: 'coingecko-public',
            isSynthetic: false,
            observedAt: '2026-12-30T12:00:00Z',
          },
        ],
        relations: [],
        regions: [],
        providers: [{ id: 'coingecko', status: 'ok', count: 1 }],
        isSynthetic: false,
      }),
  });
  assert.equal(okBundle.isSynthetic, false);
  assert.equal(okBundle.signals.length, 1);

  await assert.rejects(
    () =>
      fetchLiveSignals({
        fetchImpl: async () =>
          Response.json(
            {
              error: 'All providers offline',
              providers: [{ id: 'coingecko', status: 'error', count: 0 }],
            },
            { status: 502 },
          ),
      }),
    (error) =>
      error.status === 502 &&
      error.message === 'All providers offline' &&
      error.providers.length === 1,
  );
});

test('sample dataset and buildSyntheticBundle are synthetic, deterministic and valid', () => {
  const a = sample();
  const b = sample();
  assert.equal(a.rejected.length, 0);
  assert.ok(
    a.nodes.every(
      (n) => n.isSynthetic === true && n.source === 'synthetic-sample',
    ),
  );
  assert.deepEqual(
    a.nodes.map((n) => n.pos),
    b.nodes.map((n) => n.pos),
  );
  assert.equal(a.isSynthetic, true);
  assert.ok(SAMPLE_REGIONS.length > 0);
  assert.ok(SAMPLE_TIMELINE.length > 2);
  assert.equal(buildSyntheticBundle().isSynthetic, true);
});

test('every node has a finite position and size/score mapping is monotonic', () => {
  const s = sample();
  assert.ok(
    s.nodes.every((n) => n.pos.length === 3 && n.pos.every(Number.isFinite)),
  );
  const hi = s.nodes[0];
  const lo = s.nodes[s.nodes.length - 1];
  assert.ok(hi.score > lo.score && hi.size > lo.size);
  assert.ok(
    Math.hypot(hi.pos[0], hi.pos[2]) < Math.hypot(lo.pos[0], lo.pos[2]),
    'higher score sits closer to the core',
  );
});

test('edges only come from valid, unique, defined relations', () => {
  const s = buildVizState(SAMPLE_SIGNALS, [
    { from: 'ai-tools', to: 'robotics' },
    { from: 'robotics', to: 'ai-tools' },
    { from: 'ai-tools', to: 'ai-tools' },
    { from: 'ai-tools', to: 'does-not-exist' },
    null,
    { from: 'x' },
  ]);
  assert.equal(s.edges.length, 1);
  assert.equal(sample().edges.length, SAMPLE_RELATIONS.length);
  assert.deepEqual(buildVizState(SAMPLE_SIGNALS).edges, []);
});

test('invalid and duplicate records are reported, not silently hidden', () => {
  const s = buildVizState([
    { id: 'a', topic: 'A', score: 10 },
    { id: 'a', topic: 'A2', score: 20 },
    { id: 'b', topic: 'B', score: 500 },
    'junk',
  ]);
  assert.equal(s.nodes.length, 1);
  assert.equal(s.rejected.length, 3);
});

test('node count is capped and flagged', () => {
  const many = Array.from({ length: 80 }, (_, i) => ({
    id: 'n' + i,
    topic: 'T' + i,
    score: i % 100,
    category: 'C' + (i % 3),
  }));
  const s = buildVizState(many, [], { maxNodes: 48 });
  assert.equal(s.nodes.length, 48);
  assert.equal(s.truncated, true);
});

test('empty or non-array input yields an empty, valid state', () => {
  for (const input of [[], null, undefined, {}]) {
    const s = buildVizState(input);
    assert.equal(s.nodes.length, 0);
    assert.equal(s.edges.length, 0);
  }
});

test('filterIds supports query, category, both, and none', () => {
  const s = sample();
  assert.equal(filterIds(s, {}), null);
  assert.deepEqual([...filterIds(s, { query: 'ROBOT' })], ['robotics']);
  assert.equal(filterIds(s, { category: 'Policy' }).size, 3);
  assert.equal(filterIds(s, { query: 'ai', category: 'Policy' }).size, 1);
  assert.equal(filterIds(s, { query: 'zzz' }).size, 0);
});

test('catalog keeps planned modules out of default layout and constellation opt-in', () => {
  const constellation = OMNIVIZ_MODULES.find(
    (x) => x.id === 'topic-constellation',
  );
  assert.equal(constellation.status, 'available');
  assert.ok(!DEFAULT_OMNIVIZ_LAYOUT.includes('topic-constellation'));
  const defaultSet = new Set(DEFAULT_OMNIVIZ_LAYOUT);
  assert.ok(
    OMNIVIZ_MODULES.filter((m) => m.status === 'planned').every(
      (m) => !defaultSet.has(m.id),
    ),
  );
});

test('glMath identity and rotation helpers preserve origin and unit length', () => {
  const id = M.identity(M.create());
  const out = [0, 0, 0];
  M.transform(id, 1, 2, 3, out);
  assert.deepEqual(out, [1, 2, 3]);
  const r = M.rotY(M.create(), Math.PI / 2);
  M.transform(r, 1, 0, 0, out);
  assert.ok(Math.abs(out[0]) < 1e-6);
  assert.ok(Math.abs(out[2] + 1) < 1e-6);
});
