// UI shell around the constellation engine: controls, filters, details panel, honest status/empty/error states and a 2D fallback.
// Flow: normalized signals -> dataAdapter -> viz state -> engine (WebGL) | fallback map -> details UI.
import { buildVizState, filterIds } from './dataAdapter.js';
import { SAMPLE_SIGNALS, SAMPLE_RELATIONS } from './sampleSignals.js';

const SVG = 'http://www.w3.org/2000/svg';

function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v === true) n.setAttribute(k, '');
    else if (v !== false && v != null) n.setAttribute(k, v);
  }
  kids.flat().forEach((c) => c != null && n.append(c));
  return n;
}

const fmtDate = (iso) =>
  new Date(iso).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
const dot = (color) =>
  el('span', { class: 'cv-dot', style: `background:${color}` });

export async function mountConstellation(root, opts = {}) {
  const state = buildVizState(
    opts.signals ?? SAMPLE_SIGNALS,
    opts.relations ?? SAMPLE_RELATIONS,
  );
  const cleanup = [];
  let engine = null;
  let selectedId = null;
  let destroyed = false;
  let fallbackSvg = null;
  const filter = { query: '', category: '' };

  root.replaceChildren();
  root.classList.add('cv');
  root.dataset.vizState = 'loading';

  const canvas = el('canvas', {
    class: 'cv-canvas',
    tabindex: '0',
    role: 'application',
    'aria-label':
      '3D topic constellation. Arrow keys orbit, plus and minus zoom, R resets the view, Space pauses motion, Escape clears selection. A list of the same topics follows the view.',
  });
  const labelsEl = el('div', { class: 'cv-labels', 'aria-hidden': 'true' });
  const statusEl = el('div', {
    class: 'cv-status',
    role: 'status',
    'aria-live': 'polite',
  });
  const hoverEl = el('div', {
    class: 'cv-hover',
    'aria-hidden': 'true',
    hidden: true,
  });
  const toolbar = el('div', {
    class: 'cv-toolbar',
    role: 'toolbar',
    'aria-label': 'View controls',
  });
  const btn = (label, text, fn, extra = {}) => {
    const b = el('button', {
      type: 'button',
      class: 'cv-btn',
      'aria-label': label,
      title: label,
      text,
      onclick: fn,
      ...extra,
    });
    toolbar.append(b);
    return b;
  };
  const pauseBtn = btn(
    'Pause motion',
    'Ⅱ',
    () => engine?.setPaused(!engine.paused),
    { 'aria-pressed': 'false' },
  );
  btn('Zoom in', '+', () => engine?.zoomBy(0.8));
  btn('Zoom out', '−', () => engine?.zoomBy(1.25));
  btn('Reset camera', '⟲', () => engine?.resetCamera());

  const legend = el(
    'div',
    { class: 'cv-legend' },
    state.categories.map((c) =>
      el('span', { class: 'cv-chip' }, dot(c.color), `${c.name} · ${c.count}`),
    ),
    el('span', {
      class: 'cv-key',
      text: 'Size, brightness and proximity to the core = score. Lines = links defined in the dataset.',
    }),
  );
  const allLive =
    state.nodes.length > 0 && state.nodes.every((n) => !n.isSynthetic);
  const badge = el('div', {
    class: 'cv-badge' + (allLive ? ' is-live' : ''),
    text: allLive
      ? 'LIVE PUBLIC FEEDS'
      : state.isSynthetic
        ? 'SYNTHETIC SAMPLE DATA'
        : 'DATA',
  });
  const stage = el(
    'div',
    { class: 'cv-stage' },
    canvas,
    labelsEl,
    badge,
    toolbar,
    hoverEl,
    statusEl,
    legend,
  );

  const search = el('input', {
    type: 'search',
    id: 'cv-q-' + Math.random().toString(36).slice(2, 7),
    placeholder: 'Search topics',
    maxlength: '60',
    autocomplete: 'off',
  });
  const catSel = el(
    'select',
    { 'aria-label': 'Filter by category' },
    el('option', { value: '', text: 'All categories' }),
    state.categories.map((c) => el('option', { value: c.name, text: c.name })),
  );
  const countEl = el('div', {
    class: 'cv-count',
    role: 'status',
    'aria-live': 'polite',
  });
  const listEl = el('ul', { class: 'cv-list', 'aria-label': 'Topics' });
  const detailEl = el('div', { class: 'cv-detail', 'aria-live': 'polite' });
  const side = el(
    'aside',
    { class: 'cv-side' },
    el(
      'div',
      { class: 'cv-filters' },
      el('label', { for: search.id, class: 'cv-sr', text: 'Search topics' }),
      search,
      catSel,
    ),
    countEl,
    listEl,
    detailEl,
  );
  root.append(stage, side);

  const setStatus = (msg, kind = '') => {
    statusEl.textContent = msg;
    statusEl.dataset.kind = kind;
    statusEl.hidden = !msg;
  };
  const on = (t, type, fn) => {
    t.addEventListener(type, fn);
    cleanup.push(() => t.removeEventListener(type, fn));
  };

  function renderDetail() {
    detailEl.replaceChildren();
    const n = selectedId && state.byId.get(selectedId);
    if (!n) {
      detailEl.append(
        el('p', {
          class: 'cv-hint',
          text: state.nodes.length
            ? 'Select a topic in the view or the list to see its details.'
            : '',
        }),
      );
      return;
    }
    const links = state.links.get(n.id);
    const watched = Boolean(opts.isWatched?.(n.topic));
    detailEl.append(
      el(
        'div',
        { class: 'cv-dhead' },
        dot(n.color),
        el('h3', { text: n.topic }),
        el('span', {
          class: 'cv-tag' + (n.isSynthetic ? '' : ' is-live'),
          text: n.isSynthetic ? 'SYNTHETIC' : 'LIVE',
        }),
      ),
      el(
        'div',
        { class: 'cv-score' },
        el('strong', { text: String(n.score) }),
        el('small', { text: '/ 100 score' }),
        opts.onWatchToggle
          ? el('button', {
              type: 'button',
              class: 'cv-watch-btn',
              'aria-pressed': String(watched),
              text: watched ? '★ Watching' : '☆ Watch',
              onclick: () => {
                opts.onWatchToggle(n.topic);
                renderDetail();
              },
            })
          : null,
        el(
          'div',
          { class: 'cv-meter' },
          el('i', { style: `width:${n.score}%;background:${n.color}` }),
        ),
      ),
      n.metricLabel
        ? el('p', { class: 'cv-metric-line', text: n.metricLabel })
        : null,
      el(
        'dl',
        { class: 'cv-facts' },
        el('dt', { text: 'Category' }),
        el('dd', { text: n.category }),
        n.region ? el('dt', { text: 'Region' }) : null,
        n.region ? el('dd', { text: n.region }) : null,
        el('dt', { text: 'Observed' }),
        el('dd', { text: fmtDate(n.observedAt) }),
        el('dt', { text: 'Source' }),
        el(
          'dd',
          {},
          n.url
            ? el('a', {
                href: n.url,
                target: '_blank',
                rel: 'noopener noreferrer',
                class: 'cv-linkbtn',
                text: `${n.source} ↗`,
              })
            : n.source,
        ),
        el('dt', { text: 'Rank' }),
        el('dd', { text: `${n.rank + 1} of ${state.nodes.length}` }),
      ),
      el('h4', {
        text: links.length ? 'Linked in dataset' : 'No defined links',
      }),
      links.length
        ? el(
            'ul',
            { class: 'cv-links' },
            links.map((l) => {
              const t = state.byId.get(l.id);
              return el(
                'li',
                {},
                el('button', {
                  type: 'button',
                  class: 'cv-linkbtn',
                  onclick: () => select(l.id),
                  text: t.topic,
                }),
                el('small', { text: ' · ' + l.label }),
              );
            }),
          )
        : null,
    );
  }

  function renderList(ids) {
    const shown = state.nodes.filter((n) => !ids || ids.has(n.id));
    countEl.textContent = state.nodes.length
      ? `${shown.length} of ${state.nodes.length} topics`
      : '';
    listEl.replaceChildren(
      ...shown.map((n) =>
        el(
          'li',
          {},
          el(
            'button',
            {
              type: 'button',
              class: 'cv-item',
              'aria-pressed': String(n.id === selectedId),
              onclick: () => select(n.id),
            },
            dot(n.color),
            el('span', { class: 'cv-iname', text: n.topic }),
            el('span', { class: 'cv-iscore', text: String(n.score) }),
          ),
        ),
      ),
    );
    if (!shown.length && state.nodes.length) {
      listEl.append(
        el('li', { class: 'cv-empty', text: 'No topics match your filter.' }),
      );
    }
  }

  function applyFilter() {
    const ids = filterIds(state, filter);
    engine?.setFilter(ids);
    renderList(ids);
    fallbackSvg
      ?.querySelectorAll('[data-id]')
      .forEach((c) =>
        c.classList.toggle('dim', !!ids && !ids.has(c.dataset.id)),
      );
  }

  function select(id, { fromEngine = false } = {}) {
    selectedId = id && state.byId.has(id) ? id : null;
    if (!fromEngine) engine?.select(selectedId, { focus: true, silent: true });
    renderDetail();
    renderList(filterIds(state, filter));
    fallbackSvg
      ?.querySelectorAll('[data-id]')
      .forEach((c) => c.classList.toggle('sel', c.dataset.id === selectedId));
  }

  on(search, 'input', () => {
    filter.query = search.value;
    applyFilter();
  });
  on(catSel, 'change', () => {
    filter.category = catSel.value;
    applyFilter();
  });

  function showFallback(reason) {
    canvas.remove();
    labelsEl.remove();
    toolbar.remove();
    hoverEl.remove();
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '-8 -8 16 16');
    svg.setAttribute('class', 'cv-map');
    svg.setAttribute('role', 'group');
    svg.setAttribute('aria-label', '2D topic map');
    const ring = (r) => {
      const c = document.createElementNS(SVG, 'circle');
      c.setAttribute('r', r);
      c.setAttribute('class', 'cv-orbit');
      return c;
    };
    [3.2, 6.8].forEach((r) => svg.append(ring(r)));
    state.edges.forEach((e) => {
      const a = state.byId.get(e.a).pos;
      const b = state.byId.get(e.b).pos;
      const l = document.createElementNS(SVG, 'line');
      l.setAttribute('x1', a[0]);
      l.setAttribute('y1', a[2]);
      l.setAttribute('x2', b[0]);
      l.setAttribute('y2', b[2]);
      l.setAttribute('class', 'cv-edge');
      svg.append(l);
    });
    state.nodes.forEach((n) => {
      const c = document.createElementNS(SVG, 'circle');
      c.setAttribute('cx', n.pos[0]);
      c.setAttribute('cy', n.pos[2]);
      c.setAttribute('r', (n.size * 0.5).toFixed(2));
      c.setAttribute('fill', n.color);
      c.setAttribute('data-id', n.id);
      c.setAttribute('tabindex', '0');
      c.setAttribute('role', 'button');
      c.setAttribute(
        'aria-label',
        `${n.topic}, ${n.category}, score ${n.score}`,
      );
      c.setAttribute('class', 'cv-node');
      c.addEventListener('click', () => select(n.id));
      c.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          select(n.id);
        }
      });
      svg.append(c);
    });
    const core = document.createElementNS(SVG, 'circle');
    core.setAttribute('r', '0.5');
    core.setAttribute('class', 'cv-core');
    svg.append(core);
    fallbackSvg = svg;
    stage.prepend(svg);
    stage.classList.add('is-fallback');
    setStatus(
      `2D map shown instead of the 3D view: ${reason.replace(/[.\s]+$/, '')}. This is not a WebGL render. Distance from centre reflects score; direction reflects category.`,
      'warn',
    );
    root.dataset.vizState = 'fallback';
    select(selectedId, { fromEngine: true });
    applyFilter();
  }

  renderDetail();
  renderList(null);
  const notes = [];
  if (state.rejected.length) {
    notes.push(
      `${state.rejected.length} invalid record${state.rejected.length === 1 ? '' : 's'} skipped.`,
    );
  }
  if (state.truncated) notes.push('Showing the highest-scoring topics only.');
  if (notes.length)
    side.append(el('p', { class: 'cv-note', text: notes.join(' ') }));

  if (!state.nodes.length) {
    canvas.remove();
    labelsEl.remove();
    toolbar.remove();
    legend.remove();
    setStatus(
      'No topics to display yet. Connect a data source or try again later.',
      'empty',
    );
    root.dataset.vizState = 'empty';
  } else {
    setStatus('Starting 3D view…', 'loading');
    try {
      const { ConstellationEngine } = await import('./engine.js');
      if (destroyed) return null;
      engine = new ConstellationEngine(canvas, labelsEl, {
        onSelect: (id) => select(id, { fromEngine: true }),
        onHover: (id) => {
          const n = id && state.byId.get(id);
          hoverEl.hidden = !n;
          if (n) {
            const origin = n.isSynthetic ? 'synthetic' : 'live';
            const summary = [
              n.topic,
              n.category,
              n.metricLabel || `score ${n.score}`,
              origin,
            ].join(' · ');
            hoverEl.textContent = summary;
          }
        },
        onPauseChange: (p) => {
          pauseBtn.setAttribute('aria-pressed', String(p));
          pauseBtn.textContent = p ? '▶' : 'Ⅱ';
          const t = p ? 'Resume motion' : 'Pause motion';
          pauseBtn.title = t;
          pauseBtn.setAttribute('aria-label', t);
        },
        onContext: (ev, err) => {
          if (ev === 'lost') {
            setStatus(
              'The graphics context was lost. Trying to restore the 3D view…',
              'warn',
            );
            root.dataset.vizState = 'context-lost';
          } else if (ev === 'restored') {
            setStatus('');
            root.dataset.vizState = 'ready';
          } else {
            engine?.destroy();
            engine = null;
            showFallback(
              `the graphics context could not be restored (${err?.message || 'unknown error'})`,
            );
          }
        },
      });
      engine.setData(state);
      engine.opts.onPauseChange(engine.paused);
      setStatus('');
      root.dataset.vizState = 'ready';
      if (engine.reduce) {
        setStatus(
          'Reduced motion is on: ambient animation is paused. Use ▶ to resume.',
          'info',
        );
      }
    } catch (err) {
      engine?.destroy();
      engine = null;
      showFallback(
        err?.name === 'WebGLUnavailableError'
          ? err.message
          : `the 3D engine could not start (${(err?.message || 'unknown error').replace(/[.\s]+$/, '')})`,
      );
    }
  }

  const controller = {
    root,
    state,
    select,
    refreshWatchState: renderDetail,
    get engine() {
      return engine;
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      cleanup.forEach((f) => f());
      engine?.destroy();
      engine = null;
      root.replaceChildren();
      root.classList.remove('cv');
      delete root.dataset.vizState;
      delete root.__omnivizViz;
    },
  };
  root.__omnivizViz = controller;
  if (destroyed) controller.destroy();
  return controller;
}
