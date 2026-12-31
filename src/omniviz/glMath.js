// Minimal column-major 4x4 helpers. Outputs are caller-owned Float32Arrays (no per-frame allocation).
export const create = () => new Float32Array(16);

export function identity(o) {
  o.fill(0);
  o[0] = o[5] = o[10] = o[15] = 1;
  return o;
}

export function perspective(o, fovy, aspect, n, f) {
  const t = 1 / Math.tan(fovy / 2);
  const nf = 1 / (n - f);
  o.fill(0);
  o[0] = t / aspect;
  o[5] = t;
  o[10] = (f + n) * nf;
  o[11] = -1;
  o[14] = 2 * f * n * nf;
  return o;
}

export function lookAt(o, ex, ey, ez, cx, cy, cz) {
  // up = +Y
  let zx = ex - cx;
  let zy = ey - cy;
  let zz = ez - cz;
  let l = Math.hypot(zx, zy, zz) || 1;
  zx /= l;
  zy /= l;
  zz /= l;
  let xx = zz;
  let xz = -zx;
  l = Math.hypot(xx, xz) || 1;
  xx /= l;
  xz /= l;
  const yx = zy * xz;
  const yy = zz * xx - zx * xz;
  const yz = -zy * xx; // z × x with x = (xx, 0, xz)
  o[0] = xx;
  o[1] = yx;
  o[2] = zx;
  o[3] = 0;
  o[4] = 0;
  o[5] = yy;
  o[6] = zy;
  o[7] = 0;
  o[8] = xz;
  o[9] = yz;
  o[10] = zz;
  o[11] = 0;
  o[12] = -(xx * ex + xz * ez);
  o[13] = -(yx * ex + yy * ey + yz * ez);
  o[14] = -(zx * ex + zy * ey + zz * ez);
  o[15] = 1;
  return o;
}

export function multiply(o, a, b) {
  // o = a * b (o must not alias a or b)
  for (let c = 0; c < 4; c++) {
    const b0 = b[c * 4];
    const b1 = b[c * 4 + 1];
    const b2 = b[c * 4 + 2];
    const b3 = b[c * 4 + 3];
    for (let r = 0; r < 4; r++) {
      o[c * 4 + r] = a[r] * b0 + a[4 + r] * b1 + a[8 + r] * b2 + a[12 + r] * b3;
    }
  }
  return o;
}

export function rotX(o, a) {
  identity(o);
  const c = Math.cos(a);
  const s = Math.sin(a);
  o[5] = c;
  o[6] = s;
  o[9] = -s;
  o[10] = c;
  return o;
}

export function rotY(o, a) {
  identity(o);
  const c = Math.cos(a);
  const s = Math.sin(a);
  o[0] = c;
  o[2] = -s;
  o[8] = s;
  o[10] = c;
  return o;
}

export function rotZ(o, a) {
  identity(o);
  const c = Math.cos(a);
  const s = Math.sin(a);
  o[0] = c;
  o[4] = -s;
  o[1] = s;
  o[5] = c;
  return o;
}

export function transform(m, x, y, z, out) {
  out[0] = m[0] * x + m[4] * y + m[8] * z + m[12];
  out[1] = m[1] * x + m[5] * y + m[9] * z + m[13];
  out[2] = m[2] * x + m[6] * y + m[10] * z + m[14];
  return out;
}
