// Normalized signals + defined relations -> visualization state. No DOM, no WebGL: unit-testable in Node.
import { normalizeSignal } from './dataContract.js';

// Restrained palette: icy blue and cyan lead; known categories get stable colours, unknown ones cycle the spare tones.
const KNOWN = {
  technology: '#8fc8ff',
  science: '#62e7e0',
  policy: '#a99dff',
  economy: '#e8d7a0',
  culture: '#ff9fb8',
  markets: '#5fe3b3',
  trends: '#ffb470',
};
const SPARE = ['#9fe3b0', '#c9b6ff', '#ffbf8f', '#b4d4ff', '#8fe0c0'];

export const hexToRgb = (hex) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

const fnv = (str) => {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
};

// Deterministic placement: category -> angular sector, score -> orbit radius (higher = closer to the core), id hash -> stable jitter.
export function layoutNodes(nodes, categories) {
  const sector = (Math.PI * 2) / Math.max(1, categories.length);
  const byCat = new Map(categories.map((c) => [c.name, []]));
  nodes.forEach((n) => byCat.get(n.category).push(n));
  categories.forEach((cat, ci) => {
    const group = byCat
      .get(cat.name)
      .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
    group.forEach((n, j) => {
      const t = group.length === 1 ? 0 : j / (group.length - 1) - 0.5;
      const ang =
        ci * sector + t * sector * 0.68 + (fnv(n.id + 'a') - 0.5) * 0.16;
      const inv = 1 - n.score / 100;
      const r = 3.2 + inv * 3.4 + (fnv(n.id + 'r') - 0.5) * 0.5;
      n.pos = [
        Math.sin(ang) * r,
        (fnv(n.id + 'y') - 0.5) * 2.4 * (0.6 + inv),
        Math.cos(ang) * r,
      ];
    });
  });
}

export function buildVizState(
  rawSignals,
  rawRelations = [],
  { maxNodes = 48 } = {},
) {
  const rejected = [];
  const seen = new Set();
  let nodes = [];
  (Array.isArray(rawSignals) ? rawSignals : []).forEach((raw, index) => {
    try {
      const s = normalizeSignal(raw);
      if (seen.has(s.id)) throw new TypeError('Duplicate signal id.');
      seen.add(s.id);
      nodes.push(s);
    } catch (e) {
      rejected.push({ index, reason: e.message });
    }
  });
  nodes.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  const truncated = nodes.length > maxNodes;
  nodes = nodes.slice(0, maxNodes);
  const names = [...new Set(nodes.map((n) => n.category))].sort((a, b) =>
    a.localeCompare(b),
  );
  let spare = 0;
  const categories = names.map((name) => ({
    name,
    color: KNOWN[name.toLowerCase()] || SPARE[spare++ % SPARE.length],
    count: nodes.filter((n) => n.category === name).length,
  }));
  const colorOf = new Map(categories.map((c) => [c.name, c.color]));
  nodes.forEach((n, rank) => {
    n.rank = rank;
    n.color = colorOf.get(n.category);
    n.rgb = hexToRgb(n.color);
    n.size = 0.26 + (n.score / 100) * 0.5; // world-space diameter
  });
  layoutNodes(nodes, categories);
  const ids = new Set(nodes.map((n) => n.id));
  const pairs = new Set();
  const edges = [];
  (Array.isArray(rawRelations) ? rawRelations : []).forEach((r) => {
    const from = r && String(r.from || '');
    const to = r && String(r.to || '');
    const key = [from, to].sort().join('\u0000');
    if (!ids.has(from) || !ids.has(to) || from === to || pairs.has(key)) return; // only defined, valid, unique links
    pairs.add(key);
    edges.push({
      a: from,
      b: to,
      label: String(r.label || 'Linked in dataset').slice(0, 80),
    });
  });
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const links = new Map(nodes.map((n) => [n.id, []]));
  edges.forEach((e) => {
    links.get(e.a).push({ id: e.b, label: e.label });
    links.get(e.b).push({ id: e.a, label: e.label });
  });
  return {
    nodes,
    edges,
    categories,
    byId,
    links,
    rejected,
    truncated,
    isSynthetic: nodes.some((n) => n.isSynthetic),
  };
}

// Returns a Set of visible ids, or null when no filter is active.
export function filterIds(state, { query = '', category = '' } = {}) {
  const q = query.trim().toLowerCase();
  if (!q && !category) return null;
  return new Set(
    state.nodes
      .filter(
        (n) =>
          (!category || n.category === category) &&
          (!q ||
            n.topic.toLowerCase().includes(q) ||
            n.category.toLowerCase().includes(q)),
      )
      .map((n) => n.id),
  );
}
