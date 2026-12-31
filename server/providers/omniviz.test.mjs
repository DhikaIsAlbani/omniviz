import test from 'node:test';
import assert from 'node:assert/strict';
import {
  collectLiveSignals,
  omnivizSignalsProxy,
  wikimediaTopUrl,
} from './omniviz.js';

function stubFetch(map) {
  return async (url) => {
    for (const [needle, value] of Object.entries(map)) {
      if (url.includes(needle)) {
        if (value instanceof Error) throw value;
        if (typeof value === 'function') return value(url);
        return Response.json(value);
      }
    }
    return new Response('not found', { status: 404 });
  };
}

function makeRes() {
  const headers = {};
  return {
    statusCode: 200,
    headers,
    setHeader(name, value) {
      headers[name.toLowerCase()] = value;
    },
    end(payload) {
      this.body = payload ? JSON.parse(payload) : null;
    },
  };
}

function mountHandler(plugin) {
  let handler = null;
  plugin.configureServer({
    middlewares: {
      use(route, fn) {
        if (route === '/api/omniviz/signals') handler = fn;
      },
    },
  });
  return handler;
}

const FIXTURES = {
  'api.coingecko.com': [
    {
      id: 'bitcoin',
      symbol: 'btc',
      name: 'Bitcoin',
      current_price: 94000,
      price_change_percentage_24h: 2.5,
      market_cap_rank: 1,
      last_updated: '2026-12-30T12:00:00Z',
    },
  ],
  'api.frankfurter.app': {
    base: 'USD',
    date: '2026-12-30',
    rates: { EUR: 0.92, IDR: 16200 },
  },
  'api.worldbank.org': [
    { page: 1 },
    [
      {
        country: { id: 'ID', value: 'Indonesia' },
        countryiso3code: 'IDN',
        date: '2025',
        value: 5.1,
      },
    ],
  ],
  'wikimedia.org': {
    items: [
      {
        articles: [{ article: 'Global_economy', views: 500000, rank: 1 }],
      },
    ],
  },
};

test('wikimediaTopUrl targets yesterday UTC', () => {
  const res = wikimediaTopUrl(new Date('2026-12-31T01:00:00Z'));
  assert.match(res.url, /\/2026\/12\/30$/);
  assert.equal(res.dateIso, '2026-12-30T23:59:59Z');
});

test('collectLiveSignals normalizes all four providers honestly', async () => {
  const result = await collectLiveSignals({
    fetchImpl: stubFetch(FIXTURES),
    now: () => new Date('2026-12-31T01:00:00Z'),
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.isSynthetic, false);
  assert.equal(result.body.signals.length, 5);
  assert.equal(result.body.regions.length, 1);
  assert.equal(result.body.providers.length, 4);
  assert.ok(result.body.providers.every((p) => p.status === 'ok'));
});

test('collectLiveSignals returns partial live results and reports errors honestly', async () => {
  const result = await collectLiveSignals({
    fetchImpl: stubFetch({
      ...FIXTURES,
      'api.coingecko.com': new Error('rate limited'),
      'api.worldbank.org': () => new Response('redirect', { status: 302 }),
    }),
    now: () => new Date('2026-12-31T01:00:00Z'),
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.isSynthetic, false);
  const byId = Object.fromEntries(result.body.providers.map((p) => [p.id, p]));
  assert.equal(byId.coingecko.status, 'error');
  assert.equal(byId['world-bank'].status, 'error');
  assert.equal(byId.frankfurter.status, 'ok');
  assert.equal(byId.wikimedia.status, 'ok');
});

test('collectLiveSignals returns 502 without substituting synthetic data when all providers fail', async () => {
  const result = await collectLiveSignals({
    fetchImpl: async () => new Response('down', { status: 503 }),
    now: () => new Date('2026-12-31T01:00:00Z'),
  });
  assert.equal(result.status, 502);
  assert.equal(result.body.isSynthetic, false);
  assert.equal(result.body.providers.length, 4);
});

test('omnivizSignalsProxy caches answers and blocks cross-site browser requests', async () => {
  let calls = 0;
  let clock = 10_000;
  const plugin = omnivizSignalsProxy({
    now: () => clock,
    cacheTtlMs: 60_000,
    fetchImpl: async (url) => {
      calls++;
      return stubFetch(FIXTURES)(url);
    },
  });
  const handler = mountHandler(plugin);

  const blockedRes = makeRes();
  await handler(
    {
      method: 'GET',
      headers: {
        host: 'localhost:4173',
        origin: 'https://evil.example',
        'sec-fetch-site': 'cross-site',
      },
      socket: { remoteAddress: '127.0.0.1' },
    },
    blockedRes,
  );
  assert.equal(blockedRes.statusCode, 403);
  assert.equal(calls, 0);

  const first = makeRes();
  await handler(
    {
      method: 'GET',
      headers: { host: 'localhost:4173', 'sec-fetch-site': 'same-origin' },
      socket: { remoteAddress: '127.0.0.1' },
    },
    first,
  );
  assert.equal(first.statusCode, 200);
  assert.equal(first.body.cached, false);
  assert.equal(calls, 4);

  clock += 5_000;
  const second = makeRes();
  await handler(
    {
      method: 'GET',
      headers: { host: 'localhost:4173', 'sec-fetch-site': 'same-origin' },
      socket: { remoteAddress: '127.0.0.1' },
    },
    second,
  );
  assert.equal(second.statusCode, 200);
  assert.equal(second.body.cached, true);
  assert.equal(calls, 4);
});
