// Frontend-only Omniviz workspace module catalog (no backend/account/database required).
export const OMNIVIZ_PROTOTYPE_VERSION = '1.1.0';

export const OMNIVIZ_MODULES = [
  {
    id: 'overview-metrics',
    name: 'Overview metrics',
    description: 'A compact summary of current synthetic attention signals.',
    category: 'Overview',
    status: 'available',
    icon: '◈',
  },
  {
    id: 'topic-leaderboard',
    name: 'Topic leaderboard',
    description: 'Compare the highest-scoring topics in the current sample.',
    category: 'Analysis',
    status: 'available',
    icon: '≋',
  },
  {
    id: 'attention-timeline',
    name: 'Attention timeline',
    description: 'Explore how sample attention changes over time.',
    category: 'Analysis',
    status: 'available',
    icon: '⌁',
  },
  {
    id: 'regional-comparison',
    name: 'Regional comparison',
    description: 'Compare synthetic topic scores across sample regions.',
    category: 'Analysis',
    status: 'available',
    icon: '◎',
  },
  {
    id: 'signal-feed',
    name: 'Signal feed',
    description: 'Review generated shifts and momentum changes.',
    category: 'Monitoring',
    status: 'available',
    icon: '↗',
  },
  {
    id: 'topic-constellation',
    name: 'Topic constellation',
    description:
      'Explore labelled sample topics as an interactive 3D constellation (WebGL, with a 2D fallback).',
    category: 'Visualization',
    status: 'available',
    icon: '◉',
  },
  {
    id: 'source-connectors',
    name: 'Live data connectors',
    description: 'Provider adapters for verified external sources.',
    category: 'Integrations',
    status: 'planned',
    icon: '⇄',
  },
  {
    id: 'custom-chart-builder',
    name: 'Custom chart builder',
    description: 'Build custom views from selected fields.',
    category: 'Tools',
    status: 'planned',
    icon: '▦',
  },
];

export const DEFAULT_OMNIVIZ_LAYOUT = [
  'overview-metrics',
  'topic-leaderboard',
  'attention-timeline',
  'regional-comparison',
  'signal-feed',
];
