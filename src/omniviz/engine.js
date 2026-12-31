// Omniviz constellation engine: dependency-free WebGL1 renderer + camera + picking.
// No CDN or Three.js dependency; data comes in as a viz state from dataAdapter.js.
import * as M from './glMath.js';

export class WebGLUnavailableError extends Error {}

const FOV = 0.84;
const SEG = 18;
const RING_N = 160;
const RINGS = [
  {
    R: 1.35,
    w: 0.016,
    tx: 0.35,
    tz: 0.0,
    sp: 0.35,
    ph: 0.0,
    c: [0.62, 0.82, 1.0],
  },
  {
    R: 1.9,
    w: 0.013,
    tx: -0.9,
    tz: 0.5,
    sp: -0.25,
    ph: 2.0,
    c: [0.4, 0.9, 0.88],
  },
  {
    R: 2.5,
    w: 0.011,
    tx: 1.25,
    tz: -0.4,
    sp: 0.18,
    ph: 4.0,
    c: [0.72, 0.78, 1.0],
  },
];

const GEO_VS = `attribute vec3 a_pos;attribute vec4 a_col;uniform mat4 u_vp;uniform mat4 u_model;varying vec4 v_col;
void main(){gl_Position=u_vp*u_model*vec4(a_pos,1.0);v_col=a_col;}`;
const GEO_FS = `precision mediump float;varying vec4 v_col;uniform float u_alpha;
void main(){gl_FragColor=vec4(v_col.rgb*v_col.a,v_col.a*0.55)*u_alpha;}`;
const PTS_VS = `attribute vec3 a_pos;attribute vec4 a_col;attribute vec2 a_ps;
uniform mat4 u_vp;uniform float u_px;uniform float u_time;uniform float u_max;uniform float u_min;
varying vec4 v_col;varying float v_kind;
void main(){vec4 p=u_vp*vec4(a_pos,1.0);gl_Position=p;
float s=a_ps.x*u_px/max(p.w,0.01);float lo=a_ps.y<0.5?1.5:u_min;gl_PointSize=clamp(s,lo,u_max);
float tw=a_ps.y<0.5?0.65+0.35*sin(u_time*1.4+a_pos.x*7.0+a_pos.y*3.0+a_pos.z*5.0):1.0;
v_col=vec4(a_col.rgb,a_col.a*tw);v_kind=a_ps.y;}`;
const PTS_FS = `precision mediump float;varying vec4 v_col;varying float v_kind;
void main(){vec2 c=gl_PointCoord*2.0-1.0;float d=length(c);if(d>1.0)discard;vec3 rgb=v_col.rgb;vec4 o;
if(v_kind<0.5){float a=pow(1.0-d,2.0);o=vec4(rgb*a*0.9,a*0.45);}
else if(v_kind<1.5){float core=smoothstep(0.47,0.40,d);float halo=pow(1.0-d,3.0)*0.6;
float spec=smoothstep(0.30,0.0,length(c-vec2(-0.12,0.14)));
vec3 lit=mix(rgb*(0.55+0.45*(1.0-d*1.6)),vec3(1.0),spec*0.5);
o=vec4(lit*core+rgb*halo*0.5,core*0.95+halo*0.3);}
else if(v_kind<2.5){float a=smoothstep(0.05,0.0,abs(d-0.78));o=vec4(rgb*a,a*0.8);}
else{float a=pow(1.0-d,2.4);o=vec4(rgb*a,a*0.25);}
gl_FragColor=o*v_col.a;}`;

function mulberry32(a) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const TAU = Math.PI * 2;
const wrapDelta = (d) => {
  d = ((d % TAU) + TAU) % TAU;
  return d > Math.PI ? d - TAU : d;
};

export class ConstellationEngine {
  constructor(canvas, labelsEl, opts = {}) {
    this.canvas = canvas;
    this.labelsEl = labelsEl;
    this.opts = opts;
    this.frames = 0;
    this.t = 0;
    this.destroyed = false;
    this.lost = false;
    this.inView = true;
    this.docVisible = !document.hidden;
    this.reduce = !!(
      window.matchMedia &&
      matchMedia('(prefers-reduced-motion: reduce)').matches
    );
    this.paused = this.reduce;
    const lowPower =
      (navigator.hardwareConcurrency || 4) <= 4 ||
      Math.min(innerWidth, innerHeight) < 700;
    this.dprCap = lowPower ? 1.5 : 2;
    this.qScale = 1;
    this.qDrops = 0;
    this._acc = 0;
    this._n = 0;
    this.particleCount = Math.min(600, lowPower ? 160 : 340);
    const attrs = {
      alpha: true,
      antialias: true,
      premultipliedAlpha: true,
      depth: false,
      stencil: false,
      powerPreference: 'default',
    };
    let gl = null;
    try {
      gl =
        canvas.getContext('webgl', attrs) ||
        canvas.getContext('experimental-webgl', attrs);
    } catch {
      gl = null;
    }
    if (!gl) {
      throw new WebGLUnavailableError(
        'WebGL is not available in this browser or on this device.',
      );
    }
    this.gl = gl;
    this.nodes = [];
    this.edges = [];
    this.byId = new Map();
    this.labels = [];
    this._visible = null;
    this.hover = -1;
    this.selected = -1;
    this._edgesDirty = true;
    this.cam = { theta: 0.6, phi: 1.2, dist: 11 };
    this.goal = { ...this.cam };
    this.w = 0;
    this.h = 0;
    this.dpr = 1;
    this.fit = 11;
    this.lastInteraction = -1e9;
    this._m = {
      proj: M.create(),
      view: M.create(),
      vp: M.create(),
      model: M.create(),
      a: M.create(),
      b: M.create(),
      c: M.create(),
      id: M.identity(M.create()),
    };
    this._wakeT = 0;
    this._tmp = [0, 0, 0];
    this._ptrs = new Map();
    this._down = null;
    this._pinch = 0;
    this._off = [];
    this._raf = 0;
    this._last = 0;
    this._alloc([], []);
    this._buildStatic();
    try {
      this._initGL();
    } catch (e) {
      this._release();
      throw new WebGLUnavailableError(
        'Graphics initialisation failed: ' + e.message,
      );
    }
    this._bind();
    this._resize();
  }

  _buildStatic() {
    this._rings = RINGS.map((r) => {
      const v = new Float32Array((RING_N + 1) * 2 * 7);
      for (let i = 0, k = 0; i <= RING_N; i++) {
        const ang = (i / RING_N) * Math.PI * 2;
        const a = 0.12 + 0.88 * Math.pow((1 + Math.cos(ang - r.ph)) / 2, 3);
        const cs = Math.cos(ang);
        const sn = Math.sin(ang);
        for (const rr of [r.R - r.w, r.R + r.w]) {
          v[k++] = cs * rr;
          v[k++] = 0;
          v[k++] = sn * rr;
          v[k++] = r.c[0];
          v[k++] = r.c[1];
          v[k++] = r.c[2];
          v[k++] = a;
        }
      }
      return { ...r, data: v, buf: null };
    });
    const ref = [3.2, 6.8];
    const rv = new Float32Array(ref.length * 129 * 7);
    this._refN = 129;
    ref.forEach((R, j) => {
      for (let i = 0; i < 129; i++) {
        const k = (j * 129 + i) * 7;
        const a = (i / 128) * Math.PI * 2;
        rv.set(
          [Math.cos(a) * R, 0, Math.sin(a) * R, 0.55, 0.72, 0.95, 0.11],
          k,
        );
      }
    });
    this._refData = rv;
    const rnd = mulberry32(7);
    const n = this.particleCount;
    const p = new Float32Array(n * 9);
    for (let i = 0; i < n; i++) {
      const r = 5 + rnd() * 10;
      const th = rnd() * Math.PI * 2;
      const k = i * 9;
      const tone = 0.6 + rnd() * 0.3;
      p.set(
        [
          Math.cos(th) * r,
          (rnd() - 0.5) * 8,
          Math.sin(th) * r,
          tone * 0.8,
          tone,
          1,
          0.25 + rnd() * 0.5,
          0.035 + rnd() * 0.05,
          0,
        ],
        k,
      );
    }
    this._partData = p;
  }

  _program(vs, fs, attribs) {
    const gl = this.gl;
    const mk = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        throw new Error(gl.getShaderInfoLog(s) || 'shader compile failed');
      }
      return s;
    };
    const p = gl.createProgram();
    const v = mk(gl.VERTEX_SHADER, vs);
    const f = mk(gl.FRAGMENT_SHADER, fs);
    gl.attachShader(p, v);
    gl.attachShader(p, f);
    attribs.forEach((a, i) => gl.bindAttribLocation(p, i, a));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(p) || 'program link failed');
    }
    gl.deleteShader(v);
    gl.deleteShader(f);
    const u = {};
    for (const n of [
      'u_vp',
      'u_model',
      'u_alpha',
      'u_px',
      'u_time',
      'u_max',
      'u_min',
    ]) {
      u[n] = gl.getUniformLocation(p, n);
    }
    return { p, u };
  }

  _initGL() {
    const gl = this.gl;
    this._geo = this._program(GEO_VS, GEO_FS, ['a_pos', 'a_col']);
    this._pts = this._program(PTS_VS, PTS_FS, ['a_pos', 'a_col', 'a_ps']);
    this.maxPoint = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)[1] || 64;
    this._loseExt = gl.getExtension('WEBGL_lose_context');
    const up = (data, usage = gl.STATIC_DRAW) => {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, data, usage);
      return b;
    };
    this._rings.forEach((r) => {
      r.buf = up(r.data);
    });
    this._refBuf = up(this._refData);
    this._partBuf = up(this._partData);
    this._edgeBuf = gl.createBuffer();
    this._dynBuf = gl.createBuffer();
    this._edgesDirty = true;
    if (this._dyn) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this._dynBuf);
      gl.bufferData(gl.ARRAY_BUFFER, this._dyn.byteLength, gl.DYNAMIC_DRAW);
    }
    if (gl.getError() === gl.OUT_OF_MEMORY) {
      throw new Error('out of GPU memory');
    }
  }

  _release() {
    const gl = this.gl;
    if (!gl || gl.isContextLost()) return;
    this._rings.forEach((r) => r.buf && gl.deleteBuffer(r.buf));
    [this._refBuf, this._partBuf, this._edgeBuf, this._dynBuf].forEach(
      (b) => b && gl.deleteBuffer(b),
    );
    [this._geo, this._pts].forEach((pr) => pr && gl.deleteProgram(pr.p));
  }

  _alloc(nodes, edges) {
    this.nodes = nodes;
    this.edges = edges;
    this.byId = new Map(nodes.map((n, i) => [n.id, i]));
    this._proj = new Float32Array(nodes.length * 4);
    this._depth = new Float32Array(nodes.length);
    this._order = Array.from({ length: nodes.length }, (_, i) => i);
    this._dyn = new Float32Array((nodes.length + 10) * 9);
    this._edgeData = new Float32Array(edges.length * SEG * 2 * 7);
    this._edgeVerts = 0;
  }

  setData(state) {
    this._alloc(state.nodes, state.edges);
    this.hover = this.selected = -1;
    this._visible = null;
    this.labelsEl.replaceChildren();
    this.labels = this.nodes.map((n) => {
      const s = document.createElement('span');
      s.className = 'cv-label';
      s.textContent = n.topic;
      s.style.display = 'none';
      this.labelsEl.appendChild(s);
      return s;
    });
    if (!this.gl.isContextLost()) {
      const gl = this.gl;
      gl.bindBuffer(gl.ARRAY_BUFFER, this._dynBuf);
      gl.bufferData(gl.ARRAY_BUFFER, this._dyn.byteLength, gl.DYNAMIC_DRAW);
    }
    this._edgesDirty = true;
    this.requestRender();
  }

  setFilter(idSet) {
    this._visible = idSet;
    this._edgesDirty = true;
    this.requestRender();
  }

  _vis(i) {
    return !this._visible || this._visible.has(this.nodes[i].id);
  }

  _rebuildEdges() {
    const gl = this.gl;
    const d = this._edgeData;
    const sel = this.selected;
    const hov = this.hover;
    const focus = sel >= 0 ? sel : hov;
    let k = 0;
    for (const e of this.edges) {
      const ia = this.byId.get(e.a);
      const ib = this.byId.get(e.b);
      const A = this.nodes[ia];
      const B = this.nodes[ib];
      const incident = focus >= 0 && (ia === focus || ib === focus);
      const shown = this._vis(ia) && this._vis(ib);
      const alpha = !shown ? 0.03 : incident ? 0.9 : focus >= 0 ? 0.08 : 0.26;
      const cx = (A.pos[0] + B.pos[0]) * 0.225;
      const cy = (A.pos[1] + B.pos[1]) * 0.225;
      const cz = (A.pos[2] + B.pos[2]) * 0.225;
      let px = 0;
      let py = 0;
      let pz = 0;
      let pr = 0;
      let pg = 0;
      let pb = 0;
      for (let s = 0; s <= SEG; s++) {
        const t = s / SEG;
        const u = 1 - t;
        const x = u * u * A.pos[0] + 2 * u * t * cx + t * t * B.pos[0];
        const y = u * u * A.pos[1] + 2 * u * t * cy + t * t * B.pos[1];
        const z = u * u * A.pos[2] + 2 * u * t * cz + t * t * B.pos[2];
        const r = A.rgb[0] + (B.rgb[0] - A.rgb[0]) * t;
        const g = A.rgb[1] + (B.rgb[1] - A.rgb[1]) * t;
        const b = A.rgb[2] + (B.rgb[2] - A.rgb[2]) * t;
        if (s > 0) {
          d.set([px, py, pz, pr, pg, pb, alpha, x, y, z, r, g, b, alpha], k);
          k += 14;
        }
        px = x;
        py = y;
        pz = z;
        pr = r;
        pg = g;
        pb = b;
      }
    }
    this._edgeVerts = k / 7;
    gl.bindBuffer(gl.ARRAY_BUFFER, this._edgeBuf);
    gl.bufferData(gl.ARRAY_BUFFER, d, gl.DYNAMIC_DRAW);
    this._edgesDirty = false;
  }

  select(id, { focus = true, silent = false } = {}) {
    const i = id == null ? -1 : this.byId.has(id) ? this.byId.get(id) : -1;
    this.selected = i;
    this._edgesDirty = true;
    if (i >= 0 && focus) {
      const p = this.nodes[i].pos;
      const th = Math.atan2(p[0], p[2]);
      const ph = Math.acos(
        clamp(p[1] / (Math.hypot(p[0], p[1], p[2]) || 1), -1, 1),
      );
      this.goal.theta += wrapDelta(th - this.goal.theta);
      this.goal.phi = clamp(0.5 * ph + 0.6, 0.35, Math.PI - 0.35);
    }
    this._touch();
    if (!silent) this.opts.onSelect?.(i >= 0 ? this.nodes[i].id : null);
  }

  resetCamera() {
    this.goal.theta = this.cam.theta + wrapDelta(0.6 - this.cam.theta);
    this.goal.phi = 1.2;
    this.goal.dist = this.fit;
    this._touch();
  }

  zoomBy(f) {
    this.goal.dist = clamp(this.goal.dist * f, this.fit * 0.45, this.fit * 1.6);
    this._touch();
  }

  orbitBy(dt, dp) {
    this.goal.theta += dt;
    this.goal.phi = clamp(this.goal.phi + dp, 0.3, Math.PI - 0.3);
    this._touch();
  }

  setPaused(p) {
    this.paused = !!p;
    this._last = 0;
    if (!p) this.lastInteraction = -1e9;
    this.opts.onPauseChange?.(this.paused);
    this.requestRender();
  }

  _touch() {
    this.lastInteraction = performance.now();
    this.requestRender();
  }

  projectNode(id) {
    const i = this.byId.get(id);
    if (i == null || !this._proj) return null;
    return {
      x: this._proj[i * 4],
      y: this._proj[i * 4 + 1],
      r: this._proj[i * 4 + 3],
    };
  }

  stats() {
    return {
      frames: this.frames,
      nodes: this.nodes.length,
      edges: this.edges.length,
      dpr: this.dpr,
      qDrops: this.qDrops,
      lost: this.lost,
      paused: this.paused,
      maxPoint: this.maxPoint,
      canvas: [this.canvas.width, this.canvas.height],
      destroyed: this.destroyed,
    };
  }

  loseContextForTest(restore) {
    const e = this._loseExt;
    if (!e) return false;
    restore ? e.restoreContext() : e.loseContext();
    return true;
  }

  _canRun() {
    return (
      !this.destroyed &&
      !this.lost &&
      this.inView &&
      this.docVisible &&
      this.w > 0 &&
      this.h > 0
    );
  }

  requestRender() {
    if (!this._raf && this._canRun()) {
      this._raf = requestAnimationFrame((ts) => this._frame(ts));
    }
  }

  _ambient() {
    return (
      !this.paused &&
      performance.now() - this.lastInteraction > 2500 &&
      !this._ptrs.size
    );
  }

  _frame(ts) {
    this._raf = 0;
    if (!this._canRun()) return;
    const dt = this._last ? Math.min((ts - this._last) / 1000, 0.05) : 0.016;
    this._last = ts;
    if (!this.paused) this.t += dt;
    const g = this.goal;
    const c = this.cam;
    if (this._ambient()) g.theta += dt * 0.07;
    const k = this.reduce ? 1 : 1 - Math.exp(-dt * 9);
    c.theta += (g.theta - c.theta) * k;
    c.phi += (g.phi - c.phi) * k;
    c.dist += (g.dist - c.dist) * k;
    this._settled =
      Math.abs(g.theta - c.theta) < 5e-4 &&
      Math.abs(g.phi - c.phi) < 5e-4 &&
      Math.abs(g.dist - c.dist) < 5e-3;
    if (this._settled) {
      c.theta = g.theta;
      c.phi = g.phi;
      c.dist = g.dist;
    }
    this._draw();
    if (!this._ambient() || this.paused) {
      this._acc = 0;
      this._n = 0;
    } else if (++this._n >= 90) {
      if (this._acc / this._n > 0.034 && this.qDrops < 2) {
        this.qDrops++;
        this.qScale *= 0.75;
        this._resize();
      }
      this._acc = 0;
      this._n = 0;
    }
    this._acc += dt;
    if (this._ambient() || !this._settled || this._edgesDirty) {
      this.requestRender();
    } else {
      this._last = 0;
      if (!this.paused && !this._wakeT) {
        this._wakeT = setTimeout(
          () => {
            this._wakeT = 0;
            this.requestRender();
          },
          Math.max(60, 2520 - (performance.now() - this.lastInteraction)),
        );
      }
    }
  }

  _draw() {
    const gl = this.gl;
    const m = this._m;
    const c = this.cam;
    if (gl.isContextLost()) return;
    const sp = Math.sin(c.phi);
    const ex = c.dist * sp * Math.sin(c.theta);
    const ey = c.dist * Math.cos(c.phi);
    const ez = c.dist * sp * Math.cos(c.theta);
    M.perspective(m.proj, FOV, this.w / this.h, 0.1, 80);
    M.lookAt(m.view, ex, ey, ez, 0, 0, 0);
    M.multiply(m.vp, m.proj, m.view);
    if (this._edgesDirty) this._rebuildEdges();
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this._geo.p);
    gl.enableVertexAttribArray(0);
    gl.enableVertexAttribArray(1);
    gl.disableVertexAttribArray(2);
    gl.uniformMatrix4fv(this._geo.u.u_vp, false, m.vp);
    this._geoDraw(this._refBuf, gl.LINE_STRIP, this._refN, m.id, 0);
    this._geoDraw(
      this._refBuf,
      gl.LINE_STRIP,
      this._refN,
      m.id,
      this._refN * 28,
    );
    if (this._edgeVerts) {
      this._geoDraw(this._edgeBuf, gl.LINES, this._edgeVerts, m.id, 0);
    }
    for (const r of this._rings) {
      this._ringModel(r);
      this._geoDraw(r.buf, gl.TRIANGLE_STRIP, (RING_N + 1) * 2, m.model, 0);
    }
    gl.useProgram(this._pts.p);
    gl.enableVertexAttribArray(2);
    const u = this._pts.u;
    gl.uniformMatrix4fv(u.u_vp, false, m.vp);
    gl.uniform1f(u.u_px, this.canvas.height / (2 * Math.tan(FOV / 2)));
    gl.uniform1f(u.u_time, this.t);
    gl.uniform1f(u.u_max, this.maxPoint);
    gl.uniform1f(u.u_min, 7 * this.dpr);
    this._spriteDraw(this._partBuf, this.particleCount);
    const n = this._fillSprites();
    gl.bindBuffer(gl.ARRAY_BUFFER, this._dynBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this._dyn);
    this._spriteDraw(this._dynBuf, n);
    this._updateLabels();
    this.frames++;
  }

  _geoDraw(buf, mode, n, model, off) {
    const gl = this.gl;
    const u = this._geo.u;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 28, off);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 28, off + 12);
    gl.uniformMatrix4fv(u.u_model, false, model);
    gl.uniform1f(u.u_alpha, 1);
    gl.drawArrays(mode, 0, n);
  }

  _spriteDraw(buf, n) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 36, 0);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 36, 12);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 36, 28);
    gl.drawArrays(gl.POINTS, 0, n);
  }

  _ringModel(r) {
    const m = this._m;
    M.rotY(m.a, this.t * r.sp);
    M.rotX(m.b, r.tx);
    M.multiply(m.c, m.b, m.a);
    M.rotZ(m.a, r.tz);
    M.multiply(m.model, m.a, m.c);
  }

  _put(i, x, y, z, r, g, b, a, size, kind) {
    const d = this._dyn;
    const k = i * 9;
    d[k] = x;
    d[k + 1] = y;
    d[k + 2] = z;
    d[k + 3] = r;
    d[k + 4] = g;
    d[k + 5] = b;
    d[k + 6] = a;
    d[k + 7] = size;
    d[k + 8] = kind;
  }

  _fillSprites() {
    const nodes = this.nodes;
    const m = this._m;
    const v = m.view;
    const tm = this._tmp;
    const pulse = 1 + 0.03 * Math.sin(this.t * 1.2);
    let q = 0;
    this._put(q++, 0, 0, 0, 0.55, 0.8, 1, 0.9, 5.2 * pulse, 3);
    this._put(q++, 0, 0, 0, 0.7, 0.88, 1, 1, (0.78 * pulse) / 0.45, 1);
    const cssH = this.h;
    const pxCss = cssH / (2 * Math.tan(FOV / 2));
    for (let i = 0; i < nodes.length; i++) {
      const p = nodes[i].pos;
      M.transform(v, p[0], p[1], p[2], tm);
      const w = -tm[2];
      this._depth[i] = w;
      const cl = m.proj;
      const cx = cl[0] * tm[0];
      const cy = cl[5] * tm[1];
      this._proj[i * 4] = ((cx / w) * 0.5 + 0.5) * this.w;
      this._proj[i * 4 + 1] = (1 - ((cy / w) * 0.5 + 0.5)) * this.h;
      this._proj[i * 4 + 2] = w;
      this._proj[i * 4 + 3] = Math.max(
        7,
        (nodes[i].size * 0.5 * pxCss) / Math.max(w, 0.01),
      );
    }
    const ord = this._order;
    const dep = this._depth;
    ord.sort((a, b) => dep[b] - dep[a]);
    for (let j = 0; j < ord.length; j++) {
      const i = ord[j];
      const nd = nodes[i];
      const p = nd.pos;
      const vis = this._vis(i);
      const hot = i === this.hover || i === this.selected;
      const t = clamp((dep[i] - (this.cam.dist - 7)) / 14, 0, 1);
      const bright = (0.72 + (0.28 * nd.score) / 100) * (hot ? 1.25 : 1);
      this._put(
        q++,
        p[0],
        p[1],
        p[2],
        nd.rgb[0] * bright,
        nd.rgb[1] * bright,
        nd.rgb[2] * bright,
        (vis ? 1 : 0.14) * (1 - 0.4 * t),
        (nd.size / 0.45) * (hot ? 1.15 : 1),
        1,
      );
    }
    for (const r of this._rings) {
      this._ringModel(r);
      M.transform(m.model, Math.cos(r.ph) * r.R, 0, Math.sin(r.ph) * r.R, tm);
      this._put(
        q++,
        tm[0],
        tm[1],
        tm[2],
        r.c[0],
        r.c[1],
        r.c[2],
        0.95,
        0.1 / 0.45,
        1,
      );
    }
    for (let h = 0; h < 2; h++) {
      const i = h ? this.selected : this.hover;
      if (i < 0) continue;
      const nd = nodes[i];
      const p = nd.pos;
      this._put(
        q++,
        p[0],
        p[1],
        p[2],
        0.85,
        0.95,
        1,
        i === this.selected ? 1 : 0.6,
        (nd.size / 0.45) * 1.1,
        2,
      );
    }
    return q;
  }

  _updateLabels() {
    for (let i = 0; i < this.labels.length; i++) {
      const el = this.labels[i];
      const n = this.nodes[i];
      const hot = i === this.hover || i === this.selected;
      const show = (hot || n.rank < 6) && this._depth[i] > 0.5;
      if (!show) {
        if (el.style.display !== 'none') el.style.display = 'none';
        continue;
      }
      if (el.style.display !== 'block') el.style.display = 'block';
      const t = clamp((this._depth[i] - (this.cam.dist - 7)) / 14, 0, 1);
      el.style.transform = `translate(${this._proj[i * 4].toFixed(1)}px,${(this._proj[i * 4 + 1] - this._proj[i * 4 + 3] - 8).toFixed(1)}px) translate(-50%,-100%)`;
      el.style.opacity = String(
        (this._vis(i) ? 0.95 - 0.5 * t : 0.15).toFixed(2),
      );
      el.classList.toggle('hot', hot);
    }
  }

  _resize() {
    const r = this.canvas.getBoundingClientRect();
    const w = Math.floor(r.width);
    const h = Math.floor(r.height);
    this.w = w;
    this.h = h;
    if (w < 1 || h < 1) return;
    this.dpr =
      Math.min(window.devicePixelRatio || 1, this.dprCap) * this.qScale;
    const cw = Math.max(1, Math.floor(w * this.dpr));
    const ch = Math.max(1, Math.floor(h * this.dpr));
    if (this.canvas.width !== cw || this.canvas.height !== ch) {
      this.canvas.width = cw;
      this.canvas.height = ch;
    }
    const asp = w / h;
    const fit = 5.9 / (Math.tan(FOV / 2) * Math.min(asp, 1.6));
    const first = !this._fitSet;
    this.fit = Math.max(fit, 8);
    this._fitSet = true;
    if (first) {
      this.cam.dist = this.goal.dist = this.fit;
    } else {
      this.goal.dist = clamp(this.goal.dist, this.fit * 0.45, this.fit * 1.6);
    }
    if (this._canRun() && !this.lost) {
      this._draw();
      this.requestRender();
    }
  }

  _bind() {
    const c = this.canvas;
    const on = (t, type, fn, o) => {
      t.addEventListener(type, fn, o);
      this._off.push(() => t.removeEventListener(type, fn, o));
    };
    on(c, 'webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
      cancelAnimationFrame(this._raf);
      this._raf = 0;
      this.opts.onContext?.('lost');
    });
    on(c, 'webglcontextrestored', () => {
      try {
        this._initGL();
        this.lost = false;
        this._last = 0;
        this._resize();
        this.requestRender();
        this.opts.onContext?.('restored');
      } catch (e) {
        this.opts.onContext?.('failed', e);
      }
    });
    on(c, 'pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      try {
        c.setPointerCapture(e.pointerId);
      } catch {
        /* synthetic pointer */
      }
      this._ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this._down = { t: performance.now(), moved: 0 };
      if (this._ptrs.size === 2) {
        const [a, b] = [...this._ptrs.values()];
        this._pinch = Math.hypot(a.x - b.x, a.y - b.y);
      }
      this._touch();
    });
    on(c, 'pointermove', (e) => {
      const p = this._ptrs.get(e.pointerId);
      if (!p) {
        if (e.pointerType === 'mouse') this._hoverAt(e);
        return;
      }
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      if (this._down) this._down.moved += Math.abs(dx) + Math.abs(dy);
      if (this._ptrs.size === 1) this.orbitBy(-dx * 0.006, -dy * 0.006);
      else if (this._ptrs.size === 2) {
        const [a, b] = [...this._ptrs.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (this._pinch > 0 && d > 0) this.zoomBy(this._pinch / d);
        this._pinch = d;
      }
    });
    const end = (e, cancelled) => {
      const had = this._ptrs.size === 1 && this._ptrs.has(e.pointerId);
      const d = this._down;
      this._ptrs.delete(e.pointerId);
      try {
        c.releasePointerCapture(e.pointerId);
      } catch {
        /* not captured */
      }
      if (!this._ptrs.size) this._down = null;
      this._touch();
      if (
        !cancelled &&
        had &&
        d &&
        d.moved < 6 &&
        performance.now() - d.t < 700
      ) {
        const r = c.getBoundingClientRect();
        const i = this.pick(e.clientX - r.left, e.clientY - r.top);
        this.select(i >= 0 ? this.nodes[i].id : null, { focus: true });
      }
    };
    on(c, 'pointerup', (e) => end(e, false));
    on(c, 'pointercancel', (e) => end(e, true));
    on(c, 'pointerleave', (e) => {
      if (e.pointerType === 'mouse') this._setHover(-1);
    });
    on(
      c,
      'wheel',
      (e) => {
        e.preventDefault();
        this.zoomBy(Math.exp(clamp(e.deltaY, -120, 120) * 0.0012));
      },
      { passive: false },
    );
    on(c, 'keydown', (e) => {
      const map = {
        ArrowLeft: () => this.orbitBy(-0.14, 0),
        ArrowRight: () => this.orbitBy(0.14, 0),
        ArrowUp: () => this.orbitBy(0, -0.1),
        ArrowDown: () => this.orbitBy(0, 0.1),
        '+': () => this.zoomBy(0.88),
        '=': () => this.zoomBy(0.88),
        '-': () => this.zoomBy(1.14),
        r: () => this.resetCamera(),
        R: () => this.resetCamera(),
        Home: () => this.resetCamera(),
        ' ': () => this.setPaused(!this.paused),
        Escape: () => this.select(null),
      };
      if (map[e.key]) {
        e.preventDefault();
        map[e.key]();
      }
    });
    on(document, 'visibilitychange', () => {
      this.docVisible = !document.hidden;
      this._last = 0;
      this.requestRender();
    });
    if ('ResizeObserver' in window) {
      this._ro = new ResizeObserver(() => this._resize());
      this._ro.observe(c);
    } else {
      on(window, 'resize', () => this._resize());
    }
    if ('IntersectionObserver' in window) {
      this._io = new IntersectionObserver((es) => {
        this.inView = es[es.length - 1].isIntersecting;
        this._last = 0;
        this.requestRender();
      });
      this._io.observe(c);
    }
  }

  pick(x, y) {
    let best = -1;
    let bd = Infinity;
    for (let i = 0; i < this.nodes.length; i++) {
      if (!this._vis(i) || this._depth[i] <= 0.5) continue;
      const dx = this._proj[i * 4] - x;
      const dy = this._proj[i * 4 + 1] - y;
      const rr = Math.max(18, this._proj[i * 4 + 3] + 8);
      const d = dx * dx + dy * dy;
      if (d < rr * rr && d < bd) {
        bd = d;
        best = i;
      }
    }
    return best;
  }

  _hoverAt(e) {
    const r = this.canvas.getBoundingClientRect();
    this._setHover(this.pick(e.clientX - r.left, e.clientY - r.top));
  }

  _setHover(i) {
    if (i === this.hover) return;
    this.hover = i;
    this._edgesDirty = true;
    this.canvas.style.cursor = i >= 0 ? 'pointer' : '';
    this.opts.onHover?.(i >= 0 ? this.nodes[i].id : null);
    this.requestRender();
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    cancelAnimationFrame(this._raf);
    this._raf = 0;
    clearTimeout(this._wakeT);
    this._wakeT = 0;
    this._off.forEach((f) => f());
    this._off = [];
    this._ro?.disconnect();
    this._io?.disconnect();
    this._release();
    try {
      this._loseExt?.loseContext();
    } catch {
      /* already lost */
    }
    this.labelsEl.replaceChildren();
    this.labels = [];
    this.nodes = [];
    this.edges = [];
    this._ptrs.clear();
  }
}
