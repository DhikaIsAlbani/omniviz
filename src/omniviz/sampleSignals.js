// Clearly labelled SYNTHETIC sample data. Deterministic (no Math.random) so the scene is reproducible.
// Replace with a provider adapter that returns the same shapes: normalized-signal inputs + explicit relations.
const SNAPSHOT = '2026-10-24T09:00:00Z';

const row = (id, topic, category, score, hourOffset = 0) => ({
  id,
  topic,
  category,
  score,
  source: 'synthetic-sample',
  isSynthetic: true,
  observedAt: new Date(
    Date.parse(SNAPSHOT) - hourOffset * 3600e3,
  ).toISOString(),
});

export const SAMPLE_SIGNALS = [
  row('ai-tools', 'AI tools', 'Technology', 91),
  row('cybersecurity', 'Cybersecurity', 'Technology', 71, 2),
  row('quantum-computing', 'Quantum computing', 'Technology', 63, 5),
  row('robotics', 'Robotics', 'Technology', 58, 1),
  row('climate-tech', 'Climate technology', 'Science', 83),
  row('space-economy', 'Space economy', 'Science', 74, 3),
  row('biotechnology', 'Biotechnology', 'Science', 69, 6),
  row('ai-regulation', 'AI regulation', 'Policy', 79, 1),
  row('data-privacy', 'Data privacy', 'Policy', 72, 4),
  row('digital-identity', 'Digital identity', 'Policy', 66, 2),
  row('electric-mobility', 'Electric mobility', 'Economy', 77),
  row('supply-chains', 'Supply chains', 'Economy', 61, 8),
  row('creator-economy', 'Creator economy', 'Culture', 64, 2),
  row('streaming-media', 'Streaming media', 'Culture', 54, 7),
];

// Relations are defined by the dataset, not inferred. These are illustrative sample links, NOT real-world claims.
const link = (from, to) => ({ from, to, label: 'Sample link (synthetic)' });

export const SAMPLE_RELATIONS = [
  link('ai-tools', 'robotics'),
  link('ai-tools', 'ai-regulation'),
  link('ai-tools', 'cybersecurity'),
  link('ai-tools', 'creator-economy'),
  link('quantum-computing', 'cybersecurity'),
  link('climate-tech', 'electric-mobility'),
  link('climate-tech', 'biotechnology'),
  link('space-economy', 'supply-chains'),
  link('data-privacy', 'digital-identity'),
  link('data-privacy', 'ai-regulation'),
  link('digital-identity', 'cybersecurity'),
  link('electric-mobility', 'supply-chains'),
  link('streaming-media', 'creator-economy'),
  link('robotics', 'supply-chains'),
  link('biotechnology', 'data-privacy'),
];

// Illustrative regional attention scores (synthetic sample only).
export const SAMPLE_REGIONS = [
  { name: 'North America', score: 82 },
  { name: 'Europe', score: 74 },
  { name: 'East Asia', score: 69 },
  { name: 'South Asia', score: 61 },
];

// Illustrative trend labels paired with sample topic ids (synthetic sample only).
export const SAMPLE_TRENDS = Object.freeze({
  'ai-tools': '+8.2%',
  'climate-tech': '+5.4%',
  'space-economy': '+3.1%',
  'digital-identity': '+1.7%',
  robotics: '−0.8%',
});

// Illustrative synthetic attention timeline series.
export const SAMPLE_TIMELINE = [
  35, 39, 33, 48, 43, 52, 47, 62, 58, 70, 65, 78, 72, 86, 82, 91,
];
