// Normalized signal contract (v1.0) — pure, DOM-free, reusable across providers.
export const SIGNAL_SCHEMA_VERSION = '1.0';

const asText = (value, max) =>
  typeof value === 'string' ? value.trim().slice(0, max) : '';

function asSafeHttpUrl(value) {
  const raw = asText(value, 300);
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return parsed.href;
  } catch {
    return '';
  }
}

/**
 * Validate and normalize a raw topic/signal payload into schema v1.0.
 * Defaults `isSynthetic` to `true` unless the caller explicitly sets `false`.
 * Optional enrichment fields (`metricLabel`, `delta`, `region`, `url`) are
 * attached only when valid and non-empty so minimal records stay compact.
 */
export function normalizeSignal(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new TypeError('Signal must be an object.');
  }
  const topic = asText(input.topic, 120);
  const id = asText(input.id, 100);
  const category = asText(input.category, 80) || 'Uncategorized';
  const source = asText(input.source, 120) || 'synthetic-sample';
  const score = Number(input.score);
  const observed =
    input.observedAt == null ? new Date() : new Date(input.observedAt);
  if (!id || !topic) throw new TypeError('Signal id and topic are required.');
  if (!Number.isFinite(score) || score < 0 || score > 100) {
    throw new RangeError('Signal score must be between 0 and 100.');
  }
  if (Number.isNaN(observed.getTime())) {
    throw new TypeError('Signal observedAt must be a valid date.');
  }
  const normalized = {
    schemaVersion: SIGNAL_SCHEMA_VERSION,
    id,
    topic,
    category,
    score: Math.round(score * 100) / 100,
    observedAt: observed.toISOString(),
    source,
    isSynthetic: input.isSynthetic !== false,
  };
  const metricLabel = asText(input.metricLabel, 80);
  const delta = asText(input.delta, 32);
  const region = asText(input.region, 60);
  const url = asSafeHttpUrl(input.url);
  if (metricLabel) normalized.metricLabel = metricLabel;
  if (delta) normalized.delta = delta;
  if (region) normalized.region = region;
  if (url) normalized.url = url;
  return normalized;
}

/**
 * Normalize a full signal feed bundle returned by a provider adapter or API route.
 * Reports rejected records instead of silently dropping them.
 */
export function normalizeFeedBundle(input = {}) {
  const rawSignals = Array.isArray(input.signals) ? input.signals : [];
  const signals = [];
  const rejected = [];
  const seen = new Set();
  rawSignals.forEach((raw, index) => {
    try {
      const normalized = normalizeSignal(raw);
      if (seen.has(normalized.id)) {
        throw new TypeError('Duplicate signal id.');
      }
      seen.add(normalized.id);
      signals.push(normalized);
    } catch (error) {
      rejected.push({ index, reason: error.message });
    }
  });
  const relations = Array.isArray(input.relations)
    ? input.relations
        .filter(
          (r) => r && typeof r.from === 'string' && typeof r.to === 'string',
        )
        .map((r) => ({
          from: r.from.trim().slice(0, 100),
          to: r.to.trim().slice(0, 100),
          label: asText(r.label, 80) || 'Linked in dataset',
        }))
    : [];
  const regions = Array.isArray(input.regions)
    ? input.regions
        .filter(
          (r) =>
            r && typeof r.name === 'string' && Number.isFinite(Number(r.score)),
        )
        .map((r) => ({
          name: asText(r.name, 60),
          score:
            Math.round(Math.min(100, Math.max(0, Number(r.score))) * 100) / 100,
          ...(asText(r.label, 48) ? { label: asText(r.label, 48) } : {}),
        }))
    : [];
  const hasSynthetic = signals.some((s) => s.isSynthetic);
  const fetchedAt =
    input.fetchedAt && !Number.isNaN(new Date(input.fetchedAt).getTime())
      ? new Date(input.fetchedAt).toISOString()
      : new Date().toISOString();
  return {
    schemaVersion: SIGNAL_SCHEMA_VERSION,
    signals,
    relations,
    regions,
    providers: Array.isArray(input.providers) ? input.providers : [],
    rejected,
    fetchedAt,
    isSynthetic:
      signals.length === 0 ? input.isSynthetic !== false : hasSynthetic,
  };
}
