<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
  DEFAULT_OMNIVIZ_LAYOUT,
  OMNIVIZ_MODULES,
  OMNIVIZ_PROTOTYPE_VERSION,
} from '../../../omniviz/catalog.js';
import {
  buildSyntheticBundle,
  fetchLiveSignals,
} from '../../../omniviz/liveFeeds.js';
import { SAMPLE_TIMELINE } from '../../../omniviz/sampleSignals.js';

const LAYOUT_KEY = 'omniviz.workspace.layout.v1';
const WATCH_KEY = 'omniviz.workspace.watchlist.v1';

const availableIds = new Set(
  OMNIVIZ_MODULES.filter((m) => m.status === 'available').map((m) => m.id),
);

function readStoredArray(key, fallback) {
  try {
    const raw = globalThis.localStorage?.getItem(key);
    if (!raw) return [...fallback];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x) => typeof x === 'string')
      : [...fallback];
  } catch {
    return [...fallback];
  }
}

function writeStoredArray(key, value) {
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(value));
  } catch {
    /* ignore storage quota or privacy-mode errors */
  }
}

const syntheticBundle = buildSyntheticBundle();

const isOpen = ref(false);
const activeTab = ref('overview');
const dataMode = ref('sample'); // 'sample' | 'live'
const liveBundle = ref(null);
const liveLoading = ref(false);
const liveError = ref('');
const liveErrorProviders = ref([]);

const layout = ref(
  readStoredArray(LAYOUT_KEY, DEFAULT_OMNIVIZ_LAYOUT).filter((id) =>
    availableIds.has(id),
  ),
);
const watchlist = ref(
  readStoredArray(WATCH_KEY, ['AI tools', 'Climate technology']),
);
const watchInput = ref('');
const constellationHost = ref(null);
const overviewVizHost = ref(null);

let vizHandle = null;
let vizToken = 0;
let liveAbort = null;

const isLiveMode = computed(() => dataMode.value === 'live');
const hasLiveData = computed(
  () => isLiveMode.value && Boolean(liveBundle.value?.signals?.length),
);

const activeBundle = computed(() =>
  hasLiveData.value ? liveBundle.value : syntheticBundle,
);

const activeSignals = computed(() =>
  hasLiveData.value
    ? liveBundle.value.signals
    : isLiveMode.value
      ? []
      : syntheticBundle.signals,
);

const activeRegions = computed(() =>
  hasLiveData.value
    ? liveBundle.value.regions
    : isLiveMode.value
      ? []
      : syntheticBundle.regions,
);

const activeProviders = computed(() => {
  if (!isLiveMode.value) return syntheticBundle.providers;
  if (liveBundle.value?.providers?.length) return liveBundle.value.providers;
  return liveErrorProviders.value;
});

const livePartial = computed(
  () =>
    hasLiveData.value &&
    activeProviders.value.some((provider) => provider.status === 'error'),
);

const statusPillText = computed(() => {
  if (!isLiveMode.value) return 'SYNTHETIC SAMPLE DATA';
  if (liveLoading.value) return 'LOADING LIVE FEEDS…';
  if (hasLiveData.value) {
    return livePartial.value ? 'PARTIAL LIVE FEEDS' : 'LIVE PUBLIC FEEDS';
  }
  return 'LIVE FEEDS UNAVAILABLE';
});

const topTopics = computed(() =>
  [...activeSignals.value]
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
    .slice(0, 6),
);

const signalFeedItems = computed(() => {
  if (hasLiveData.value) return topTopics.value.slice(0, 4);
  if (isLiveMode.value) return [];
  return [
    syntheticBundle.signals.find((s) => s.id === 'ai-tools'),
    syntheticBundle.signals.find((s) => s.id === 'climate-tech'),
    syntheticBundle.signals.find((s) => s.id === 'robotics'),
  ].filter(Boolean);
});

const averageScore = computed(() => {
  if (!topTopics.value.length) return '—';
  const sum = topTopics.value.reduce((acc, t) => acc + t.score, 0);
  return (sum / topTopics.value.length).toFixed(1);
});

const timelinePoints = computed(() =>
  SAMPLE_TIMELINE.map((v, i) => `${i * 30},${120 - v}`).join(' '),
);

const timelineFillPoints = computed(
  () => `0,120 ${timelinePoints.value} ${(SAMPLE_TIMELINE.length - 1) * 30},120`,
);

const activeLayout = computed(() =>
  layout.value.filter((id) => availableIds.has(id)),
);

const showOverviewConstellation = computed(
  () =>
    isOpen.value &&
    activeTab.value === 'overview' &&
    activeLayout.value.includes('topic-constellation'),
);

const showDedicatedConstellation = computed(
  () => isOpen.value && activeTab.value === 'constellation',
);

const fetchedAtLabel = computed(() => {
  const raw = activeBundle.value?.fetchedAt;
  if (!raw) return '';
  return new Date(raw).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
});

function isWatched(topic) {
  return watchlist.value.some((x) => x.toLowerCase() === topic.toLowerCase());
}

function toggleWatch(topic) {
  const clean = String(topic || '').trim();
  if (!clean) return;
  if (isWatched(clean)) {
    watchlist.value = watchlist.value.filter(
      (x) => x.toLowerCase() !== clean.toLowerCase(),
    );
  } else {
    watchlist.value = [...watchlist.value, clean];
  }
  writeStoredArray(WATCH_KEY, watchlist.value);
  vizHandle?.refreshWatchState?.();
}

function addWatchItem() {
  const clean = watchInput.value.trim();
  if (!clean) return;
  if (!isWatched(clean)) {
    watchlist.value = [...watchlist.value, clean];
    writeStoredArray(WATCH_KEY, watchlist.value);
    vizHandle?.refreshWatchState?.();
  }
  watchInput.value = '';
}

function toggleModule(id, checked) {
  const next = layout.value.filter((x) => x !== id);
  if (checked && availableIds.has(id)) next.push(id);
  layout.value = next;
  writeStoredArray(LAYOUT_KEY, next);
}

async function loadLiveFeeds() {
  liveAbort?.abort();
  liveAbort = new AbortController();
  liveLoading.value = true;
  liveError.value = '';
  liveErrorProviders.value = [];
  try {
    const bundle = await fetchLiveSignals({ signal: liveAbort.signal });
    liveBundle.value = bundle;
  } catch (error) {
    if (error?.name === 'AbortError') return;
    liveBundle.value = null;
    liveError.value =
      error?.message || 'Unable to load live public signal feeds.';
    liveErrorProviders.value = Array.isArray(error?.providers)
      ? error.providers
      : [];
  } finally {
    liveLoading.value = false;
  }
}

function switchMode(mode) {
  if (mode === 'sample') {
    liveAbort?.abort();
    liveLoading.value = false;
    dataMode.value = 'sample';
    return;
  }
  dataMode.value = 'live';
  if (!liveBundle.value && !liveLoading.value) {
    loadLiveFeeds();
  }
}

function unmountViz() {
  vizToken++;
  if (vizHandle) {
    vizHandle.destroy();
    vizHandle = null;
  }
}

async function mountVizInto(host) {
  unmountViz();
  if (!host) return;
  const token = ++vizToken;
  try {
    const { mountConstellation } = await import(
      '../../../omniviz/constellationView.js'
    );
    if (token !== vizToken || !host.isConnected) return;
    const signals = hasLiveData.value
      ? liveBundle.value.signals
      : isLiveMode.value
        ? []
        : syntheticBundle.signals;
    const relations = hasLiveData.value
      ? liveBundle.value.relations
      : isLiveMode.value
        ? []
        : syntheticBundle.relations;
    const handle = await mountConstellation(host, {
      signals,
      relations,
      isWatched,
      onWatchToggle: toggleWatch,
    });
    if (token !== vizToken || !host.isConnected) {
      handle?.destroy();
      return;
    }
    vizHandle = handle;
  } catch {
    if (token === vizToken && host.isConnected) {
      host.textContent =
        'The 3D view could not be loaded. The rest of your workspace is unaffected.';
    }
  }
}

async function syncConstellation() {
  await nextTick();
  if (showDedicatedConstellation.value) {
    await mountVizInto(constellationHost.value);
  } else if (showOverviewConstellation.value) {
    await mountVizInto(overviewVizHost.value);
  } else {
    unmountViz();
  }
}

watch(
  [
    isOpen,
    activeTab,
    dataMode,
    liveBundle,
    () => activeLayout.value.includes('topic-constellation'),
  ],
  () => {
    syncConstellation();
  },
);

function onKeydown(event) {
  if (event.key === 'Escape' && isOpen.value) {
    event.preventDefault();
    isOpen.value = false;
  }
}

onMounted(() => {
  document.addEventListener('keydown', onKeydown);
});

onBeforeUnmount(() => {
  liveAbort?.abort();
  document.removeEventListener('keydown', onKeydown);
  unmountViz();
});
</script>

<template>
  <button
    type="button"
    class="ovz-trigger"
    :aria-expanded="String(isOpen)"
    aria-controls="omniviz-workspace-dialog"
    @click="isOpen = !isOpen"
  ><span class="ovz-trigger-dot" aria-hidden="true"></span><span>Signals</span></button>

  <Teleport to="body">
    <div v-if="isOpen" class="ovz-backdrop" @click.self="isOpen = false">
      <section
        id="omniviz-workspace-dialog"
        class="ovz-panel"
        role="dialog"
        aria-modal="true"
        aria-label="Omniviz Signal Workspace"
      >
        <header class="ovz-head">
          <div class="ovz-brand">OMNI<span>VIZ</span> SIGNALS</div>
          <span
            class="ovz-sample-pill"
            :class="{ 'is-live': hasLiveData && !livePartial }"
          >{{ statusPillText }}</span>
          <div class="ovz-mode-switch" role="group" aria-label="Signal data source">
            <button
              type="button"
              class="ovz-mode-btn"
              :class="{ active: !isLiveMode }"
              :aria-pressed="String(!isLiveMode)"
              @click="switchMode('sample')"
            >Sample</button>
            <button
              type="button"
              class="ovz-mode-btn"
              :class="{ active: isLiveMode }"
              :aria-pressed="String(isLiveMode)"
              @click="switchMode('live')"
            >Live Feeds</button>
            <button
              v-if="isLiveMode"
              type="button"
              class="ovz-mode-btn"
              :disabled="liveLoading"
              title="Refresh live public feeds"
              aria-label="Refresh live public feeds"
              @click="loadLiveFeeds"
            >↻</button>
          </div>
          <nav class="ovz-tabs" aria-label="Workspace views">
            <button
              type="button"
              class="ovz-tab"
              :class="{ active: activeTab === 'overview' }"
              @click="activeTab = 'overview'"
            >Overview</button>
            <button
              type="button"
              class="ovz-tab"
              :class="{ active: activeTab === 'constellation' }"
              @click="activeTab = 'constellation'"
            >3D Constellation</button>
            <button
              type="button"
              class="ovz-tab"
              :class="{ active: activeTab === 'modules' }"
              @click="activeTab = 'modules'"
            >Modules</button>
            <button
              type="button"
              class="ovz-tab"
              :class="{ active: activeTab === 'watchlist' }"
              @click="activeTab = 'watchlist'"
            >Watchlist ({{ watchlist.length }})</button>
          </nav>
          <button
            type="button"
            class="ovz-close"
            aria-label="Close Omniviz workspace"
            @click="isOpen = false"
          >×</button>
        </header>

        <div class="ovz-body">
          <div
            v-if="!isLiveMode"
            class="ovz-notice"
            role="note"
          >
            <span aria-hidden="true">ⓘ</span>
            <div><strong>Sample data only.</strong> Topics, scores, links, and regional figures in Sample mode are deterministic synthetic samples from the Omniviz prototype — not live market or economic feeds. Switch to <strong>Live Feeds</strong> to query free, keyless public providers via <code>/api/omniviz/signals</code>.</div>
          </div>

          <div
            v-else-if="liveLoading"
            class="ovz-notice"
            role="status"
            aria-live="polite"
          >
            <span aria-hidden="true">↻</span>
            <div><strong>Fetching live public feeds…</strong> Querying CoinGecko, Frankfurter FX (ECB), World Bank Open Data, and Wikimedia Top Pageviews via the local server proxy.</div>
          </div>

          <div
            v-else-if="hasLiveData"
            class="ovz-notice is-live"
            role="status"
          >
            <span aria-hidden="true">●</span>
            <div>
              <strong>{{ livePartial ? 'Partial live public feeds loaded.' : 'Live public feeds loaded.' }}</strong>
              Snapshot fetched {{ fetchedAtLabel }}. Frankfurter FX publishes daily ECB reference rates, World Bank reports latest available annual GDP growth, and Wikimedia reports yesterday’s UTC top articles.
            </div>
          </div>

          <div
            v-else
            class="ovz-notice is-error"
            role="alert"
          >
            <span aria-hidden="true">!</span>
            <div>
              <strong>Live feeds unavailable.</strong> {{ liveError || 'No live records were returned.' }} No synthetic data is shown under Live mode.
              <button type="button" class="ovz-btn" @click="switchMode('sample')">Switch to Sample Data</button>
            </div>
          </div>

          <div v-if="activeProviders.length" class="ovz-providers" aria-label="Provider statuses">
            <span
              v-for="provider in activeProviders"
              :key="provider.id"
              class="ovz-provider-chip"
              :class="provider.status"
              :title="provider.error || provider.domain || provider.name"
            >
              <span class="ovz-provider-dot" aria-hidden="true"></span>
              <span>{{ provider.name }}</span>
              <span>· {{ provider.status === 'error' ? 'offline' : provider.count }}</span>
            </span>
          </div>

          <template v-if="activeTab === 'overview'">
            <div v-if="activeLayout.length" class="ovz-grid">
              <template v-for="id in activeLayout" :key="id">
                <article v-if="id === 'overview-metrics'" class="ovz-card">
                  <div class="ovz-card-head">
                    <span class="ovz-card-icon" aria-hidden="true">◈</span>
                    <div>
                      <h3>Overview metrics</h3>
                      <p>{{ hasLiveData ? 'Summary of live public snapshot.' : 'Summary of the current synthetic sample.' }}</p>
                    </div>
                    <span class="ovz-card-tag" :class="{ 'is-live': hasLiveData }">{{ hasLiveData ? 'LIVE' : 'SAMPLE' }}</span>
                  </div>
                  <div class="ovz-metrics">
                    <div class="ovz-metric"><span>SIGNAL INDEX</span><strong>{{ averageScore }}</strong><small>{{ hasLiveData ? 'Top live avg' : '+4.7% sample' }}</small></div>
                    <div class="ovz-metric"><span>TOPICS</span><strong>{{ activeSignals.length }}</strong><small>{{ hasLiveData ? 'Normalized live' : 'Local dataset' }}</small></div>
                    <div class="ovz-metric"><span>ECONOMIES</span><strong>{{ activeRegions.length }}</strong><small>{{ hasLiveData ? 'World Bank GDP' : 'Illustrative' }}</small></div>
                  </div>
                </article>

                <article v-else-if="id === 'topic-leaderboard'" class="ovz-card">
                  <div class="ovz-card-head">
                    <span class="ovz-card-icon" aria-hidden="true">≋</span>
                    <div><h3>Topic leaderboard</h3><p>Highest-scoring signals in the active view.</p></div>
                    <span class="ovz-card-tag" :class="{ 'is-live': hasLiveData }">{{ hasLiveData ? 'LIVE' : 'SAMPLE' }}</span>
                  </div>
                  <div v-if="topTopics.length" class="ovz-bars">
                    <div v-for="t in topTopics" :key="t.id" class="ovz-bar-row with-watch">
                      <span :title="t.metricLabel || t.topic">{{ t.topic }}</span>
                      <div class="ovz-bar-track"><div class="ovz-bar-fill" :style="{ width: t.score + '%' }"></div></div>
                      <span class="ovz-score-num">{{ t.score }}</span>
                      <button
                        type="button"
                        class="ovz-star-btn"
                        :aria-pressed="String(isWatched(t.topic))"
                        :aria-label="isWatched(t.topic) ? 'Remove ' + t.topic + ' from watchlist' : 'Add ' + t.topic + ' to watchlist'"
                        @click="toggleWatch(t.topic)"
                      >{{ isWatched(t.topic) ? '★' : '☆' }}</button>
                    </div>
                  </div>
                  <div v-else class="ovz-empty">No signals available in this mode.</div>
                </article>

                <article v-else-if="id === 'attention-timeline'" class="ovz-card">
                  <div class="ovz-card-head">
                    <span class="ovz-card-icon" aria-hidden="true">⌁</span>
                    <div>
                      <h3>Attention timeline</h3>
                      <p>{{ hasLiveData ? 'Snapshot mode — no historical series loaded.' : 'Illustrative change across sample points.' }}</p>
                    </div>
                    <span class="ovz-card-tag">{{ hasLiveData ? 'SNAPSHOT' : 'SAMPLE' }}</span>
                  </div>
                  <template v-if="!isLiveMode">
                    <svg class="ovz-timeline" viewBox="0 0 450 120" preserveAspectRatio="none" role="img" aria-label="Illustrative synthetic attention timeline">
                      <defs>
                        <linearGradient id="ovzTimelineFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0" stop-color="#8fc8ff" stop-opacity="0.32" />
                          <stop offset="1" stop-color="#8fc8ff" stop-opacity="0" />
                        </linearGradient>
                      </defs>
                      <polygon :points="timelineFillPoints" fill="url(#ovzTimelineFill)" />
                      <polyline :points="timelinePoints" fill="none" stroke="#8fc8ff" stroke-width="2.5" vector-effect="non-scaling-stroke" />
                    </svg>
                    <div class="ovz-timeline-labels"><span>EARLIER</span><span>RECENT</span></div>
                  </template>
                  <div v-else class="ovz-empty">
                    Live keyless feeds provide current snapshots only. Synthetic timeline points are hidden here to keep live views honest.
                  </div>
                </article>

                <article v-else-if="id === 'regional-comparison'" class="ovz-card">
                  <div class="ovz-card-head">
                    <span class="ovz-card-icon" aria-hidden="true">◎</span>
                    <div>
                      <h3>Regional comparison</h3>
                      <p>{{ hasLiveData ? 'World Bank latest annual real GDP growth (scaled).' : 'Synthetic index by illustrative region.' }}</p>
                    </div>
                    <span class="ovz-card-tag" :class="{ 'is-live': hasLiveData && activeRegions.length }">{{ hasLiveData ? 'LIVE' : 'SAMPLE' }}</span>
                  </div>
                  <div v-if="activeRegions.length" class="ovz-bars">
                    <div v-for="r in activeRegions" :key="r.name" class="ovz-bar-row">
                      <span>{{ r.name }}</span>
                      <div class="ovz-bar-track"><div class="ovz-bar-fill" :style="{ width: r.score + '%' }"></div></div>
                      <span class="ovz-score-num" :title="r.label || ''">{{ r.label ? r.label.split(' ')[0] : r.score }}</span>
                    </div>
                  </div>
                  <div v-else class="ovz-empty">No regional macroeconomy feed loaded.</div>
                </article>

                <article v-else-if="id === 'signal-feed'" class="ovz-card wide">
                  <div class="ovz-card-head">
                    <span class="ovz-card-icon" aria-hidden="true">↗</span>
                    <div>
                      <h3>Signal feed</h3>
                      <p>{{ hasLiveData ? 'Normalized live observations from public providers.' : 'Generated sample observations; not live alerts.' }}</p>
                    </div>
                    <span class="ovz-card-tag" :class="{ 'is-live': hasLiveData }">{{ hasLiveData ? 'LIVE' : 'SAMPLE' }}</span>
                  </div>
                  <div v-if="signalFeedItems.length" class="ovz-signals">
                    <div v-for="(item, idx) in signalFeedItems" :key="item.id" class="ovz-signal-row">
                      <span class="ovz-signal-tag">{{ hasLiveData ? item.category.toUpperCase() : (idx === 2 ? 'SHIFT' : 'RISING') }}</span>
                      <div>
                        <strong>{{ hasLiveData ? item.topic : item.topic + ' attention ' + (idx === 2 ? 'is easing' : 'is increasing') }}</strong>
                        <p>{{ hasLiveData ? (item.metricLabel || ('Score ' + item.score + '/100')) + ' · ' + item.source : 'Synthetic sample score ' + item.score + '/100 · not a verified event' }}</p>
                      </div>
                      <span class="ovz-signal-delta">{{ hasLiveData ? (item.delta || (item.score + '/100')) : syntheticBundle.trends[item.id] }}</span>
                    </div>
                  </div>
                  <div v-else class="ovz-empty">No live signal observations available.</div>
                </article>

                <article v-else-if="id === 'topic-constellation'" class="ovz-card wide">
                  <div class="ovz-card-head">
                    <span class="ovz-card-icon" aria-hidden="true">◉</span>
                    <div><h3>Topic constellation</h3><p>Drag to orbit, scroll or pinch to zoom, select a topic for details.</p></div>
                    <span class="ovz-card-tag" :class="{ 'is-live': hasLiveData }">{{ hasLiveData ? 'LIVE' : 'SAMPLE' }}</span>
                  </div>
                  <div ref="overviewVizHost" class="cv-host"></div>
                </article>
              </template>
            </div>
            <div v-else class="ovz-empty">
              <p>Your overview has no active modules. Enable one or more in <strong>Modules</strong>.</p>
            </div>
          </template>

          <template v-else-if="activeTab === 'constellation'">
            <div ref="constellationHost" class="cv-host"></div>
          </template>

          <template v-else-if="activeTab === 'modules'">
            <div class="ovz-library">
              <label
                v-for="m in OMNIVIZ_MODULES"
                :key="m.id"
                class="ovz-lib-card"
                :class="{ selected: activeLayout.includes(m.id), planned: m.status !== 'available' }"
              >
                <span class="ovz-card-icon" aria-hidden="true">{{ m.icon }}</span>
                <div>
                  <h4>{{ m.name }}</h4>
                  <p>{{ m.description }}</p>
                  <small>{{ m.status === 'available' ? (activeLayout.includes(m.id) ? 'SELECTED' : 'AVAILABLE') : 'PLANNED' }}</small>
                </div>
                <input
                  type="checkbox"
                  :checked="activeLayout.includes(m.id)"
                  :disabled="m.status !== 'available'"
                  :aria-label="'Select ' + m.name"
                  @change="toggleModule(m.id, $event.target.checked)"
                />
              </label>
            </div>
          </template>

          <template v-else-if="activeTab === 'watchlist'">
            <form class="ovz-watch-form" @submit.prevent="addWatchItem">
              <input
                v-model="watchInput"
                type="text"
                maxlength="80"
                placeholder="Add a topic to watch locally (e.g. Semiconductor supply)"
                aria-label="Topic name"
              />
              <button type="submit" class="ovz-btn">Add topic</button>
            </form>
            <div v-if="watchlist.length" class="ovz-watch-list">
              <div v-for="item in watchlist" :key="item" class="ovz-watch-item">
                <span aria-hidden="true">☆</span>
                <span>{{ item }}</span>
                <button type="button" @click="toggleWatch(item)">Remove</button>
              </div>
            </div>
            <div v-else class="ovz-empty">
              Your local watchlist is empty. Add a topic above or star one from the leaderboard or 3D constellation.
            </div>
          </template>
        </div>

        <footer class="ovz-foot">
          <span>OMNIVIZ PROTOTYPE V{{ OMNIVIZ_PROTOTYPE_VERSION }} · KEYLESS PUBLIC FEEDS + LOCAL STORAGE</span>
          <span>FREE &amp; OPEN SOURCE (MIT) · FORK OF GOD'S EYE VIEW</span>
        </footer>
      </section>
    </div>
  </Teleport>
</template>
