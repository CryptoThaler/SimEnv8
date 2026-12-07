import * as THREE from 'three';

// Builds the city from data/city.bin (OpenStreetMap, see tools/extract_osm.py).
// World units: 1 unit = 10 m, x east, z south, y up. Origin = Siam.

export const TEX = {
  glass: { cw: 0.32, ch: 0.38, tc: 4, tr: 8 },
  office: { cw: 0.36, ch: 0.36, tc: 4, tr: 4 },
  resi: { cw: 0.34, ch: 0.32, tc: 4, tr: 4 },
};

// kind codes written by the extractor
const K = { GENERIC: 0, HOUSE: 1, RESI: 2, COMM: 3, OFFICE: 4, INDUS: 5, TEMPLE: 6, CIVIC: 7, ROOF: 8 };

// ---------------------------------------------------------------- binary reader
export async function fetchCity(url, onProgress) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const total = +res.headers.get('content-length') || 0;
  let buf;
  if (res.body && total && onProgress) {
    const r = res.body.getReader(), out = new Uint8Array(total); let got = 0;
    for (;;) {
      const { done, value } = await r.read(); if (done) break;
      out.set(value, got); got += value.length; onProgress(got / total);
    }
    buf = out.buffer;
  } else buf = await res.arrayBuffer();
  const dv = new DataView(buf);
  if (String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3)) !== 'TBK1') throw new Error('bad city file');
  const hl = dv.getUint32(4, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, hl)));
  const base = 8 + hl, T = { int16: Int16Array, uint16: Uint16Array, uint32: Uint32Array, uint8: Uint8Array };
  const S = {};
  for (const s of head.sections) S[s.n] = new T[s.t](buf, base + s.o, s.c);
  return { head, S };
}

// ---------------------------------------------------------------- helpers
const col3 = (() => { const t = new THREE.Color(); return (h) => (t.set(h), [t.r, t.g, t.b]); })();
const pal = (a) => a.map(col3);
const sh = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
function hash(i) { i = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b); i ^= i >>> 13; i = Math.imul(i, 0xc2b2ae35); return ((i ^ (i >>> 16)) >>> 0) / 4294967296; }

const GLASS = pal(['#3c8f90', '#47a39d', '#4583b4', '#63a9d3', '#2f5e82', '#3a4d5c', '#7fc0cf', '#357e74', '#5196ab', '#8db6c6']);
const WALL = pal(['#efece4', '#e2dfd7', '#d4d1cb', '#d3c8b2', '#eadcc0', '#e8cbc4', '#cad8e4', '#ece0a8', '#c1c8cf', '#dbbca4', '#bccbb8', '#adb6c0']);
const HOUSE = pal(['#f0ead8', '#e8d6b6', '#e9c7bb', '#cfdce4', '#f1e3a6', '#d9e3ca', '#d8c3d8', '#cbc6bd', '#f4f1ea', '#e2bb9e']);
const TILE = pal(['#c8603a', '#d2703f', '#b9532f', '#cc7a52', '#a8482c', '#d98a5a', '#8e5a44']);
const FLAT = pal(['#b8b6b0', '#a6a8a9', '#c9c6bd', '#919a9e', '#9c8b7e', '#7f9792', '#b1a999']);
const ROOF = pal(['#9b9d9f', '#b4b2ac', '#878b8f', '#a9a69d']);
const GREENR = pal(['#6f9c4a', '#7eaa53', '#5f8f47']);
const INDUS = pal(['#aeb7bf', '#c4c8c6', '#9fb2c0', '#b9b2a4', '#8fa3ae']);
const TREES = pal(['#3f7d3a', '#4b8f3f', '#5a9e45', '#356b34', '#6aa84a', '#2f6331', '#7ab356']);
const BLOOM = pal(['#e9b6c8', '#f0c84a', '#e58a3c', '#f2d9e6']);
const GOLD = col3('#e2b235'), WHITE = col3('#efe9dc');

// ---------------------------------------------------------------- growable geometry buffer (no normals: flat-shaded in the shader)
class GBuf {
  constructor(n = 4096) { this.p = new Float32Array(n * 3); this.u = new Float32Array(n * 2); this.c = new Uint8Array(n * 4); this.i = new Uint32Array(n * 2); this.nv = 0; this.ni = 0; }
  _gv(k) {
    if (this.nv + k <= this.p.length / 3) return;
    let n = this.p.length / 3; while (n < this.nv + k) n *= 2;
    const p = new Float32Array(n * 3), u = new Float32Array(n * 2), c = new Uint8Array(n * 4);
    p.set(this.p); u.set(this.u); c.set(this.c); this.p = p; this.u = u; this.c = c;
  }
  _gi(k) {
    if (this.ni + k <= this.i.length) return;
    let n = this.i.length; while (n < this.ni + k) n *= 2;
    const i = new Uint32Array(n); i.set(this.i); this.i = i;
  }
  v(x, y, z, u, w, c, k = 1) {
    if (this.nv * 3 >= this.p.length) this._gv(1);
    const n = this.nv++, o3 = n * 3, o2 = n * 2, o4 = n * 4;
    this.p[o3] = x; this.p[o3 + 1] = y; this.p[o3 + 2] = z; this.u[o2] = u; this.u[o2 + 1] = w;
    this.c[o4] = Math.min(255, c[0] * k * 255); this.c[o4 + 1] = Math.min(255, c[1] * k * 255); this.c[o4 + 2] = Math.min(255, c[2] * k * 255); this.c[o4 + 3] = 255;
    return n;
  }
  t(a, b, c) { this._gi(3); const i = this.i, n = this.ni; i[n] = a; i[n + 1] = b; i[n + 2] = c; this.ni += 3; }
  // triangle in the ground plane, wound to face up
  tu(a, b, c) {
    const p = this.p, ax = p[a * 3], az = p[a * 3 + 2], bx = p[b * 3], bz = p[b * 3 + 2], cx = p[c * 3], cz = p[c * 3 + 2];
    const s = az * bx - ax * bz + bz * cx - bx * cz + cz * ax - cx * az;
    if (s >= 0) this.t(a, b, c); else this.t(a, c, b);
  }

  // walls along a closed ring given as flat [x0,z0,x1,z1,...] in world units, counter-clockwise seen from above (outward faces front)
  walls(r, y0, y1, c, tex, ao = 0.78) {
    const n = r.length / 2; this._gv(2 * n + 2); this._gi(6 * n);
    const vv = tex ? Math.max(1, Math.round((y1 - y0) / tex.ch)) / tex.tr : 0;
    let u = 0; const b0 = this.nv;
    for (let k = 0; k <= n; k++) {
      const j = (k % n) * 2;
      if (k) { const pj = ((k - 1) % n) * 2; u += Math.hypot(r[j] - r[pj], r[j + 1] - r[pj + 1]); }
      const uu = tex ? Math.round(u / tex.cw) / tex.tc : 0;
      this.v(r[j], y0, r[j + 1], uu, 0, c, ao); this.v(r[j], y1, r[j + 1], uu, vv, c, 1);
    }
    for (let k = 0; k < n; k++) { const a = b0 + 2 * k; this.t(a, a + 2, a + 3); this.t(a, a + 3, a + 1); }
  }
  // flat cap at y for a polygon (outer ring + holes), triangulated
  cap(rings, y, c) {
    const outer = rings[0], n = outer.length / 2;
    if (rings.length === 1 && n === 3) {
      const a = this.v(outer[0], y, outer[1], 0, 0, c); this.v(outer[2], y, outer[3], 0, 0, c); this.v(outer[4], y, outer[5], 0, 0, c);
      this.tu(a, a + 1, a + 2); return;
    }
    if (rings.length === 1 && n === 4 && convex4(outer)) {
      const a = this.nv; for (let k = 0; k < 4; k++) this.v(outer[2 * k], y, outer[2 * k + 1], outer[2 * k] * 0.1, outer[2 * k + 1] * 0.1, c);
      this.tu(a, a + 1, a + 2); this.tu(a, a + 2, a + 3); return;
    }
    const V = (r) => { const o = []; for (let k = 0; k < r.length; k += 2) o.push(new THREE.Vector2(r[k], r[k + 1])); return o; };
    const cont = V(outer), holes = rings.slice(1).map(V);
    let tris;
    try { tris = THREE.ShapeUtils.triangulateShape(cont, holes); } catch { return; }
    const all = cont.concat(...holes), a = this.nv;
    this._gv(all.length);
    for (const p of all) this.v(p.x, y, p.y, p.x * 0.1, p.y * 0.1, c);
    for (const [i, j, k] of tris) this.tu(a + i, a + j, a + k);
  }
  // axis-free box from a centre, size and angle
  box(cx, cz, w, d, rot, y0, y1, c, top = c, tex = null, ao = 0.8) {
    const r = rect(cx, cz, w, d, rot);
    this.walls(r, y0, y1, c, tex, ao); this.cap([r], y1, top);
  }
  hip(cx, cz, w, d, rot, y, h, c) {
    if (d > w) { const t = w; w = d; d = t; rot += Math.PI / 2; }
    const cs = Math.cos(rot), sn = Math.sin(rot), hw = w / 2, hd = d / 2, rx = Math.max(0.01, hw - hd);
    const P = (x, z, yy, k) => this.v(cx + x * cs - z * sn, yy, cz + x * sn + z * cs, 0, 0, c, k);
    // each face gets its own vertices so flat shading stays crisp
    const face = (pts, k) => { const a = this.nv; pts.forEach(([x, z, yy]) => P(x, z, yy, k)); for (let q = 1; q + 1 < pts.length; q++) this.t(a, a + q + 1, a + q); };
    const Y = y + h;
    face([[-hw, -hd, y], [hw, -hd, y], [rx, 0, Y], [-rx, 0, Y]], 1);
    face([[hw, hd, y], [-hw, hd, y], [-rx, 0, Y], [rx, 0, Y]], 0.95);
    face([[hw, -hd, y], [hw, hd, y], [rx, 0, Y]], 0.86);
    face([[-hw, hd, y], [-hw, -hd, y], [-rx, 0, Y]], 0.86);
  }
  cone(cx, cz, y0, y1, r0, r1, n, c, tex = null, ao = 0.85) {
    const r = []; for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2; r.push(cx + Math.cos(a) * r0, cz - Math.sin(a) * r0); }
    if (r1 === r0) { this.walls(r, y0, y1, c, tex, ao); this.cap([r], y1, c); return; }
    const a0 = this.nv;
    for (let k = 0; k <= n; k++) {
      const a = (k / n) * Math.PI * 2, cs = Math.cos(a), sn = -Math.sin(a);
      this.v(cx + cs * r0, y0, cz + sn * r0, 0, 0, c, ao); this.v(cx + cs * r1, y1, cz + sn * r1, 0, 0, c, 1);
    }
    for (let k = 0; k < n; k++) { const a = a0 + 2 * k; this.t(a, a + 2, a + 3); this.t(a, a + 3, a + 1); }
    if (r1 > 0.01) { const rr = []; for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2; rr.push(cx + Math.cos(a) * r1, cz - Math.sin(a) * r1); } this.cap([rr], y1, c); }
  }
  // ribbon along a polyline (flat array), uv: u across 0..1, v along / tile
  ribbon(pts, w, y, c, tile = 0, miter = 1.6) {
    const n = pts.length / 2; if (n < 2) return;
    this._gv(2 * n); this._gi(6 * n);
    const hw = w / 2, a0 = this.nv; let len = 0;
    for (let k = 0; k < n; k++) {
      const x = pts[2 * k], z = pts[2 * k + 1];
      const pa = Math.max(0, k - 1), pb = Math.min(n - 1, k + 1);
      let t1x = x - pts[2 * pa], t1z = z - pts[2 * pa + 1], t2x = pts[2 * pb] - x, t2z = pts[2 * pb + 1] - z;
      let l1 = Math.hypot(t1x, t1z), l2 = Math.hypot(t2x, t2z);
      if (!l1) { t1x = t2x; t1z = t2z; l1 = l2; } if (!l2) { t2x = t1x; t2z = t1z; l2 = l1; }
      t1x /= l1 || 1; t1z /= l1 || 1; t2x /= l2 || 1; t2z /= l2 || 1;
      let tx = t1x + t2x, tz = t1z + t2z; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
      const m = Math.min(miter, 1 / Math.max(0.2, tx * t2x + tz * t2z));
      if (k) len += Math.hypot(x - pts[2 * k - 2], z - pts[2 * k - 1]);
      const v = tile ? len / tile : 0;
      this.v(x - tz * hw * m, y, z + tx * hw * m, 0, v, c); this.v(x + tz * hw * m, y, z - tx * hw * m, 1, v, c);
    }
    for (let k = 0; k < n - 1; k++) { const a = a0 + 2 * k; this.t(a, a + 2, a + 3); this.t(a, a + 3, a + 1); }
  }
  // vertical sides under an elevated ribbon
  skirt(pts, w, y0, y1, c) {
    const n = pts.length / 2, hw = w / 2, L = [], R = [];
    for (let k = 0; k < n; k++) {
      const pa = Math.max(0, k - 1), pb = Math.min(n - 1, k + 1);
      let tx = pts[2 * pb] - pts[2 * pa], tz = pts[2 * pb + 1] - pts[2 * pa + 1]; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
      L.push(pts[2 * k] - tz * hw, pts[2 * k + 1] + tx * hw); R.push(pts[2 * k] + tz * hw, pts[2 * k + 1] - tx * hw);
    }
    const side = (S, flip) => {
      const a0 = this.nv;
      for (let k = 0; k < n; k++) { this.v(S[2 * k], y0, S[2 * k + 1], 0, 0, c, 0.8); this.v(S[2 * k], y1, S[2 * k + 1], 0, 0, c, 1); }
      for (let k = 0; k < n - 1; k++) { const a = a0 + 2 * k; if (flip) { this.t(a, a + 3, a + 2); this.t(a, a + 1, a + 3); } else { this.t(a, a + 2, a + 3); this.t(a, a + 3, a + 1); } }
    };
    side(L, false); side(R, true);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.p.slice(0, this.nv * 3), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(this.u.slice(0, this.nv * 2), 2));
    g.setAttribute('color', new THREE.BufferAttribute(this.c.slice(0, this.nv * 4), 4, true));
    g.setIndex(new THREE.BufferAttribute(this.i.slice(0, this.ni), 1));
    // Lighting uses screen-space (flat) normals; this attribute only feeds three.js's shadow normal bias, which
    // turns NaN without it. Straight up is a good enough bias direction for walls and roofs alike.
    const nrm = new Int8Array(this.nv * 4); for (let k = 1; k < nrm.length; k += 4) nrm[k] = 127;
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 4, true));
    g.computeBoundingSphere(); g.computeBoundingBox();
    this.p = this.u = this.c = this.i = null; // free the build buffers
    return g;
  }
  get tris() { return this.ni / 3; }
}

function convex4(r) {
  let s = 0;
  for (let k = 0; k < 4; k++) {
    const a = k * 2, b = ((k + 1) % 4) * 2, c = ((k + 2) % 4) * 2;
    const cr = (r[b] - r[a]) * (r[c + 1] - r[b + 1]) - (r[b + 1] - r[a + 1]) * (r[c] - r[b]);
    if (s && Math.sign(cr) !== s) return false; s = Math.sign(cr) || s;
  }
  return true;
}
function rect(cx, cz, w, d, rot) {
  const c = Math.cos(rot), s = Math.sin(rot), hw = w / 2, hd = d / 2, X = [-hw, hw, hw, -hw], Z = [hd, hd, -hd, -hd], r = [];
  for (let k = 0; k < 4; k++) r.push(cx + X[k] * c - Z[k] * s, cz + X[k] * s + Z[k] * c);
  return r; // CCW seen from +y (x right, z down on screen = clockwise on paper)
}
// signed area in (x, z): positive = counter-clockwise when viewed from above (+y), with z pointing south
function area2(r) { let a = 0; for (let i = 0, n = r.length / 2; i < n; i++) { const j = (i + 1) % n; a += r[2 * i + 1] * r[2 * j] - r[2 * i] * r[2 * j + 1]; } return a / 2; }
function reverse(r) { const o = new Float32Array(r.length); for (let i = 0, n = r.length / 2; i < n; i++) { o[2 * i] = r[2 * (n - 1 - i)]; o[2 * i + 1] = r[2 * (n - 1 - i) + 1]; } return o; }

class Chunks {
  constructor(b, nx = 10, nz = 7) { this.B = b; this.nx = nx; this.nz = nz; this.b = []; }
  at(x, z) {
    const { B, nx, nz } = this;
    const i = Math.min(nx - 1, Math.max(0, Math.floor(((x - B.minX) / (B.maxX - B.minX)) * nx)));
    const j = Math.min(nz - 1, Math.max(0, Math.floor(((z - B.minZ) / (B.maxZ - B.minZ)) * nz)));
    return (this.b[j * nx + i] ||= new GBuf(8192));
  }
  geometries() { return this.b.filter((b) => b && b.nv).map((b) => b.geometry()); }
  get tris() { return this.b.reduce((s, b) => s + (b ? b.tris : 0), 0); }
}

function pathOf(pts, y, w) {
  const n = pts.length / 2, P = [], cum = [0];
  for (let k = 0; k < n; k++) P.push({ x: pts[2 * k], z: pts[2 * k + 1] });
  for (let k = 1; k < n; k++) cum.push(cum[k - 1] + Math.hypot(P[k].x - P[k - 1].x, P[k].z - P[k - 1].z));
  return { pts: P, cum, len: cum[n - 1], y, w };
}

// ---------------------------------------------------------------- main build
export function buildCity({ head, S }, { mobile = false } = {}) {
  const q = 1 / (head.q * 10); // stored half-metres -> world units
  const [X0, X1, Z0, Z1] = head.bounds;
  const B = { minX: X0 / 10, maxX: X1 / 10, minZ: Z0 / 10, maxZ: Z1 / 10 };
  const W = B.maxX - B.minX, H = B.maxZ - B.minZ;

  const ringOf = (V, a, b) => { const r = new Float32Array((b - a) * 2); for (let k = a; k < b; k++) { r[2 * (k - a)] = V[2 * k] * q; r[2 * (k - a) + 1] = V[2 * k + 1] * q; } return r; };
  const polysOf = (pre) => {
    const V = S[pre + 'V'], R = S[pre + 'R'], P = S[pre + 'P'], out = [];
    for (let i = 0; i + 1 < P.length; i++) {
      const rings = [];
      for (let j = P[i]; j < P[i + 1]; j++) {
        let r = ringOf(V, R[j], R[j + 1]);
        const a = area2(r);
        if ((j === P[i]) !== (a > 0)) r = reverse(r); // outer CCW (from above), holes CW
        rings.push(r);
      }
      out.push(rings);
    }
    return out;
  };
  const linesOf = (pre) => {
    const V = S[pre + 'V'], St = S[pre + 'S'], out = [];
    for (let i = 0; i + 1 < St.length; i++) out.push(ringOf(V, St[i], St[i + 1]));
    return out;
  };

  const glass = new Chunks(B), office = new Chunks(B), resi = new Chunks(B), plain = new Chunks(B);
  const flat = new GBuf(1 << 16), roadBuf = new GBuf(1 << 16), elevBuf = new GBuf(1 << 14), water = new GBuf(1 << 14), infra = new GBuf(1 << 14), minor = new GBuf(1 << 17);

  // ---------- areas ----------
  const greens = polysOf('g'), gK = S.gK, waters = polysOf('w');
  const GCOL = { 1: '#7fae55', 2: '#5d8f45', 3: '#86b35a', 4: '#c26a44', 5: '#7a9e4c' };
  greens.forEach((rings, i) => flat.cap(rings, 0.02 + (gK[i] === 4 ? 0.004 : 0), col3(GCOL[gK[i]] || '#7fae55')));
  waters.forEach((rings) => { water.cap(rings, 0.04, [1, 1, 1]); });

  // ---------- roads ----------
  const RW = [2.3, 2.1, 1.7, 1.35, 1.1, 0.75, 0.6, 0.42, 0.45, 0.2]; // units (10 m)
  const RY = [0.075, 0.074, 0.072, 0.07, 0.068, 0.066, 0.062, 0.06, 0.058, 0.056];
  const roads = linesOf('r'), rC = S.rC, rF = S.rF, carPaths = [];
  const MINC = col3('#5a5d62'), SVC = col3('#6f7276'), PED = col3('#c9c1b2'), FOOT = col3('#d8d0bf'), CONC = col3('#c4c0b6');
  roads.forEach((pts, i) => {
    const c = rC[i], f = rF[i], layer = f >> 1, bridge = f & 1;
    let len = 0; for (let k = 2; k < pts.length; k += 2) len += Math.hypot(pts[k] - pts[k - 2], pts[k + 1] - pts[k - 1]);
    const elev = bridge && (c <= 1 || c === 5 ? layer >= 1 || len > 15 : layer >= 2 || len > 25);
    if (elev) {
      const y = 0.9 + 0.45 * Math.max(1, Math.min(layer, 4));
      elevBuf.ribbon(pts, RW[c], y, [1, 1, 1], 4);
      infra.skirt(pts, RW[c] + 0.05, y - 0.3, y + 0.02, CONC);
      let acc = 0;
      for (let k = 2; k < pts.length; k += 2) {
        acc += Math.hypot(pts[k] - pts[k - 2], pts[k + 1] - pts[k - 1]);
        if (acc > 3.5) { acc = 0; infra.box(pts[k], pts[k + 1], 0.32, 0.32, 0, 0, y - 0.3, sh(CONC, 0.9), sh(CONC, 0.9), null, 0.7); }
      }
      if (len > 30) carPaths.push(pathOf(pts, y + 0.01, RW[c]));
    } else if (c <= 5) {
      roadBuf.ribbon(pts, RW[c], RY[c], [1, 1, 1], c <= 2 ? 4 : 3);
      if (c <= 4 && len > 30) carPaths.push(pathOf(pts, RY[c] + 0.01, RW[c]));
    } else {
      minor.ribbon(pts, RW[c], RY[c], c === 6 ? MINC : c === 7 ? SVC : c === 8 ? PED : FOOT);
    }
  });

  // ---------- rails ----------
  const rails = linesOf('t'), tC = S.tC, tF = S.tF, btsPaths = [];
  const BTS = col3('#cfcbc2');
  rails.forEach((pts, i) => {
    const c = tC[i], elev = tF[i] & 1;
    let len = 0; for (let k = 2; k < pts.length; k += 2) len += Math.hypot(pts[k] - pts[k - 2], pts[k + 1] - pts[k - 1]);
    if (elev) {
      const y = c === 0 ? 1.4 : 1.75;
      infra.ribbon(pts, 0.95, y, BTS); infra.ribbon(pts, 0.42, y + 0.01, col3('#8d8a84'));
      infra.skirt(pts, 0.95, y - 0.28, y, col3('#bdb9b0'));
      let acc = 0;
      for (let k = 2; k < pts.length; k += 2) {
        acc += Math.hypot(pts[k] - pts[k - 2], pts[k + 1] - pts[k - 1]);
        if (acc > 3) { acc = 0; infra.box(pts[k], pts[k + 1], 0.28, 0.28, 0, 0, y - 0.28, sh(CONC, 0.9), sh(CONC, 0.9), null, 0.7); }
      }
      if (len > 40) btsPaths.push({ ...pathOf(pts, y + 0.02, 1), col: c === 1 ? '#6fae3c' : '#c94b3a' });
    } else {
      flat.ribbon(pts, 0.6, 0.05, col3('#8c8377')); flat.ribbon(pts, 0.22, 0.055, col3('#5d5850'));
      if (len > 60 && c !== 2) btsPaths.push({ ...pathOf(pts, 0.06, 1), col: '#d9d4c6' });
    }
  });

  // ---------- buildings ----------
  const bV = S.bV, bR = S.bR, bP = S.bP, bH = S.bH, bM = S.bM, bK = S.bK, nB = bH.length;
  const dots = [];
  let nTall = 0;
  for (let i = 0; i < nB; i++) {
    const rings = [];
    for (let j = bP[i]; j < bP[i + 1]; j++) {
      let r = ringOf(bV, bR[j], bR[j + 1]);
      if ((j === bP[i]) !== (area2(r) > 0)) r = reverse(r);
      rings.push(r);
    }
    const out = rings[0], n = out.length / 2;
    let cx = 0, cz = 0; for (let k = 0; k < n; k++) { cx += out[2 * k]; cz += out[2 * k + 1]; } cx /= n; cz /= n;
    const h = bH[i] / 100, m = bM[i] / 100, kind = bK[i], r1 = hash(i), r2 = hash(i + 7e6), r3 = hash(i + 3e7);
    const area = Math.abs(area2(out));
    const pick = (a, r = r1) => a[(r * a.length) | 0];
    const pl = plain.at(cx, cz);

    if (h > 6) { dots.push(cx, cz, h); nTall++; }

    if (kind === K.TEMPLE) {
      plain.at(cx, cz).walls(out, m, h * 0.6, WHITE, null, 0.82);
      for (const hr of rings.slice(1)) pl.walls(hr, m, h * 0.6, WHITE, null, 0.82);
      roofOver(pl, rings, h * 0.6, h * 0.4, col3('#c9552b'), true, area);
      continue;
    }
    if (kind === K.ROOF) { pl.walls(out, m, h, sh(pick(ROOF), 0.9), null, 1); pl.cap(rings, h, pick(INDUS, r2)); continue; }

    let mat, tex, wall;
    const tall = h >= 40;
    if (tall && (kind !== K.RESI || r2 < 0.45) && kind !== K.CIVIC) { mat = glass; tex = TEX.glass; wall = sh(pick(GLASS), 0.94 + r3 * 0.12); }
    else if (kind === K.INDUS) { mat = plain; tex = null; wall = pick(INDUS); }
    else if (kind === K.OFFICE || kind === K.COMM || kind === K.CIVIC || (kind === K.GENERIC && h > 14 && r2 < 0.5)) { mat = office; tex = TEX.office; wall = pick(WALL); }
    else { mat = resi; tex = TEX.resi; wall = kind === K.HOUSE || h < 11 ? pick(HOUSE) : pick(WALL); }
    const bk = mat.at(cx, cz);
    bk.walls(out, m, h, wall, tex, m > 0 ? 0.95 : 0.78);
    for (const hr of rings.slice(1)) bk.walls(hr, m, h, wall, tex, 0.7);

    // roofs
    const lowHouse = h < 12 && area < 6 && kind !== K.INDUS && kind !== K.COMM && kind !== K.OFFICE;
    if (lowHouse && r3 < (kind === K.HOUSE ? 0.85 : 0.55) && roofOver(pl, rings, h, 0.25 + 0.012 * Math.sqrt(area * 100) * 0.4, pick(TILE, r3), false, area)) continue;
    const green = r2 < (tall ? 0.18 : 0.28);
    pl.cap(rings, h, green ? pick(GREENR, r3) : kind === K.INDUS ? pick(INDUS, r3) : pick(ROOF, r3));
    if (area > 2.5 && (tall || r3 < 0.35)) {
      // rooftop plant rooms / water tanks
      const ob = obb(out), mw = ob.w * (0.25 + r1 * 0.25), md = ob.d * (0.25 + r2 * 0.25);
      pl.box(ob.cx, ob.cz, mw, md, ob.rot, h, h + 0.25 + r3 * (tall ? 0.9 : 0.35), pick(ROOF, r2), pick(ROOF, r1));
      if (tall && r1 < 0.15 && ob.w > 2.5) pl.cone(ob.cx + ob.w * 0.25 * Math.cos(ob.rot), ob.cz + ob.w * 0.25 * Math.sin(ob.rot), h, h + 0.05, Math.min(ob.w, ob.d) * 0.22, Math.min(ob.w, ob.d) * 0.22, 14, col3('#d8d4c8'));
    }
  }

  // temples and houses: hipped roof over the polygon's oriented bounding box when it is box-like
  function roofOver(buf, rings, y, rh, c, temple, area) {
    const ob = obb(rings[0]);
    const thin = Math.min(ob.w, ob.d) < 0.35 || Math.max(ob.w, ob.d) > 4 * Math.min(ob.w, ob.d);
    if (rings.length > 1 || thin || area / (ob.w * ob.d) < 0.78 || ob.w * ob.d > (temple ? 30 : 6)) {
      buf.cap(rings, y, c);
      if (temple && area > 1) buf.cone(ob.cx, ob.cz, y, y + rh * 1.6, 0.12, 0, 6, GOLD);
      return !temple ? false : true;
    }
    if (temple) {
      buf.hip(ob.cx, ob.cz, ob.w + 0.1, ob.d + 0.1, ob.rot, y, rh * 0.55, c);
      buf.hip(ob.cx, ob.cz, ob.w * 0.72, ob.d * 0.6, ob.rot, y + rh * 0.45, rh * 0.6, sh(c, 1.08));
      buf.cone(ob.cx, ob.cz, y + rh * 0.9, y + rh * 1.7, 0.08, 0, 6, GOLD);
    } else buf.hip(ob.cx, ob.cz, ob.w + 0.06, ob.d + 0.06, ob.rot, y, Math.min(rh, Math.min(ob.w, ob.d) * 0.45), c);
    return true;
  }

  // ---------- placement mask (1 px = 1 unit): R road/building, G green, B water ----------
  const MS = mobile ? 1 : 1, MW = Math.ceil(W * MS), MH = Math.ceil(H * MS);
  const mc = document.createElement('canvas'); mc.width = MW; mc.height = MH;
  const mx = mc.getContext('2d', { willReadFrequently: true });
  mx.setTransform(MS, 0, 0, MS, -B.minX * MS, -B.minZ * MS);
  const fillRings = (ctx, rings) => { ctx.beginPath(); for (const r of rings) { for (let k = 0; k < r.length; k += 2) k ? ctx.lineTo(r[k], r[k + 1]) : ctx.moveTo(r[k], r[k + 1]); ctx.closePath(); } ctx.fill('evenodd'); };
  const strokeLine = (ctx, pts, w) => { ctx.lineWidth = w; ctx.beginPath(); for (let k = 0; k < pts.length; k += 2) k ? ctx.lineTo(pts[k], pts[k + 1]) : ctx.moveTo(pts[k], pts[k + 1]); ctx.stroke(); };
  mx.fillStyle = '#000'; mx.fillRect(B.minX, B.minZ, W, H);
  mx.globalCompositeOperation = 'lighter';
  mx.fillStyle = '#00ff00'; for (const g of greens) fillRings(mx, g);
  mx.fillStyle = '#0000ff'; for (const w of waters) fillRings(mx, w);
  mx.strokeStyle = '#ff0000'; mx.lineCap = 'round'; roads.forEach((p, i) => rC[i] < 9 && strokeLine(mx, p, RW[rC[i]] + 0.5));
  mx.fillStyle = '#ff0000';
  for (let i = 0; i < nB; i++) { mx.beginPath(); for (let k = bR[bP[i]]; k < bR[bP[i] + 1]; k++) { const x = bV[2 * k] * q, z = bV[2 * k + 1] * q; k === bR[bP[i]] ? mx.moveTo(x, z) : mx.lineTo(x, z); } mx.fill(); }
  const img = mx.getImageData(0, 0, MW, MH).data;
  const M = (x, z) => {
    const px = ((x - B.minX) * MS) | 0, pz = ((z - B.minZ) * MS) | 0;
    if (px < 0 || pz < 0 || px >= MW || pz >= MH) return 4;
    const o = (pz * MW + px) * 4; return (img[o] > 90 ? 1 : 0) | (img[o + 1] > 90 ? 2 : 0) | (img[o + 2] > 90 ? 4 : 0);
  };

  // ---------- trees ----------
  const trees = [], tf = mobile ? 0.45 : 1;
  let seed = 99; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const addTree = (x, z, s, wild) => { const c = rnd() < (wild ? 0.015 : 0.05) ? BLOOM[(rnd() * 4) | 0] : sh(TREES[(rnd() * TREES.length) | 0], 0.9 + rnd() * 0.2); trees.push(x, z, s, c[0], c[1], c[2]); };
  const DENS = { 1: 0.16, 2: 0.3, 3: 0, 4: 0, 5: 0.18 };
  greens.forEach((rings, i) => {
    const d = (DENS[gK[i]] ?? 0.12) * tf; if (!d) return;
    const r = rings[0]; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let k = 0; k < r.length; k += 2) { x0 = Math.min(x0, r[k]); x1 = Math.max(x1, r[k]); z0 = Math.min(z0, r[k + 1]); z1 = Math.max(z1, r[k + 1]); }
    const n = Math.min(20000, Math.abs(area2(r)) * d);
    for (let k = 0; k < n; k++) { const x = x0 + rnd() * (x1 - x0), z = z0 + rnd() * (z1 - z0); if (M(x, z) === 2) addTree(x, z, 0.3 + rnd() * 0.35, gK[i] === 2); }
  });
  const T = S.tree; for (let k = 0; k + 1 < T.length; k += 2) { const x = T[k] * q, z = T[k + 1] * q; if (!(M(x, z) & 5)) addTree(x, z, 0.28 + rnd() * 0.2, false); }
  roads.forEach((pts, i) => {
    if (rC[i] > 4 || rF[i] & 1) return; const w = RW[rC[i]];
    let acc = 0;
    for (let k = 2; k < pts.length; k += 2) {
      const dx = pts[k] - pts[k - 2], dz = pts[k + 1] - pts[k - 1], l = Math.hypot(dx, dz); if (!l) continue;
      for (let s = acc; s < l; s += 1.3 / tf) {
        const t = s / l, x = pts[k - 2] + dx * t, z = pts[k - 1] + dz * t;
        for (const sd of [-1, 1]) { const ox = x - (dz / l) * sd * (w / 2 + 0.35), oz = z + (dx / l) * sd * (w / 2 + 0.35); if (rnd() < 0.6 && M(ox, oz) === 0) addTree(ox, oz, 0.2 + rnd() * 0.1, false); }
      }
      acc = Math.max(0, acc - l);
    }
  });

  // ---------- ground texture: land use tint + hazy edges ----------
  const GW = 1400, GH = Math.round((GW * H) / W), gc = document.createElement('canvas'); gc.width = GW; gc.height = GH;
  const gx = gc.getContext('2d'), gs = GW / W;
  gx.setTransform(gs, 0, 0, gs, -B.minX * gs, -B.minZ * gs);
  gx.fillStyle = '#cbc6b8'; gx.fillRect(B.minX, B.minZ, W, H);
  const LUC = { 1: '#d3cdbf', 2: '#d6cdc4', 3: '#c3c2bc', 4: '#d7d0bd', 5: '#dcd2bc', 6: '#cdbfa6' };
  const lus = polysOf('l'), lK = S.lK;
  lus.forEach((rings, i) => { gx.fillStyle = LUC[lK[i]] || '#d0cabc'; fillRings(gx, rings); });
  gx.setTransform(1, 0, 0, 1, 0, 0);
  const haze = (x0, y0, x1, y1) => { const g = gx.createLinearGradient(x0, y0, x1, y1); g.addColorStop(0, 'rgba(206,212,204,1)'); g.addColorStop(1, 'rgba(206,212,204,0)'); return g; };
  const e = 90 * gs;
  gx.fillStyle = haze(0, 0, e, 0); gx.fillRect(0, 0, e, GH); gx.fillStyle = haze(GW, 0, GW - e, 0); gx.fillRect(GW - e, 0, e, GH);
  gx.fillStyle = haze(0, 0, 0, e); gx.fillRect(0, 0, GW, e); gx.fillStyle = haze(0, GH, 0, GH - e); gx.fillRect(0, GH - e, GW, e);

  // ---------- minimap ----------
  function paintMinimap(canvas) {
    const s = canvas.width / W, ctx = canvas.getContext('2d');
    ctx.setTransform(s, 0, 0, s, -B.minX * s, -B.minZ * s);
    ctx.fillStyle = '#d6cfbf'; ctx.fillRect(B.minX, B.minZ, W, H);
    ctx.fillStyle = '#86b35e'; for (const g of greens) fillRings(ctx, g);
    ctx.fillStyle = '#5c9aa0'; for (const w of waters) fillRings(ctx, w);
    ctx.fillStyle = 'rgba(70,80,90,.35)';
    for (let i = 0; i < nB; i += 2) { const k = bR[bP[i]]; ctx.fillRect(bV[2 * k] * q - 0.8, bV[2 * k + 1] * q - 0.8, 1.6, 1.6); }
    ctx.strokeStyle = '#9b7a5a'; ctx.lineCap = 'round'; roads.forEach((p, i) => rC[i] <= 2 && strokeLine(ctx, p, 2.2 / s * 0.6));
    ctx.fillStyle = '#2f5d78'; for (let k = 0; k < dots.length; k += 3) if (dots[k + 2] > 9) ctx.fillRect(dots[k] - 1.5, dots[k + 1] - 1.5, 3, 3);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  const rivers = linesOf('v').sort((a, b) => b.length - a.length);
  const riverPath = rivers.length ? pathOf(rivers[0], 0.05, 30) : null;

  // roads at grade go in roadBuf (textured); minor streets are colour-only
  return {
    bounds: B, glass, office, resi, plain, flat, roadBuf, minor, elevBuf, water, infra,
    trees: new Float32Array(trees), cables: new Float32Array(0), groundCanvas: gc, paintMinimap,
    carPaths, btsPaths, riverPath, riverPaths: rivers.slice(0, 3).map((r) => pathOf(r, 0.05, 30)),
    stats: { buildings: nB, trees: trees.length / 6, tall: nTall },
  };
}

// oriented bounding box from the polygon's longest edge
function obb(r) {
  const n = r.length / 2; let best = 0, rot = 0;
  for (let k = 0; k < n; k++) {
    const j = (k + 1) % n, dx = r[2 * j] - r[2 * k], dz = r[2 * j + 1] - r[2 * k + 1], l = dx * dx + dz * dz;
    if (l > best) { best = l; rot = Math.atan2(dz, dx); }
  }
  const c = Math.cos(rot), s = Math.sin(rot); let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
  for (let k = 0; k < n; k++) { const x = r[2 * k], z = r[2 * k + 1], u = x * c + z * s, v = -x * s + z * c; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
  const uc = (u0 + u1) / 2, vc = (v0 + v1) / 2;
  return { cx: uc * c - vc * s, cz: uc * s + vc * c, w: u1 - u0, d: v1 - v0, rot };
}
