import * as THREE from 'three';

// hex -> linear [r,g,b], cached
export const C = (() => {
  const m = new Map(), t = new THREE.Color();
  return (h) => {
    let a = m.get(h);
    if (!a) { t.set(h); a = [t.r, t.g, t.b]; m.set(h, a); }
    return a;
  };
})();

export const shade = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

// Growable merged-geometry builder: position / normal / uv / colour / index.
export class Buf {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.i = []; this.count = 0; }

  v(x, y, z, nx, ny, nz, u, v, c, k = 1) {
    this.p.push(x, y, z); this.n.push(nx, ny, nz); this.u.push(u, v);
    this.c.push(c[0] * k, c[1] * k, c[2] * k);
    return this.count++;
  }

  // flat-shaded triangle / quad, counter-clockwise seen from outside
  tri(a, b, c, col) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const i = this.v(a[0], a[1], a[2], nx, ny, nz, 0, 0, col);
    this.v(b[0], b[1], b[2], nx, ny, nz, 0, 0, col); this.v(c[0], c[1], c[2], nx, ny, nz, 0, 0, col);
    this.i.push(i, i + 1, i + 2);
  }
  quad(a, b, c, d, col) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const i = this.v(a[0], a[1], a[2], nx, ny, nz, 0, 0, col);
    this.v(b[0], b[1], b[2], nx, ny, nz, 0, 0, col); this.v(c[0], c[1], c[2], nx, ny, nz, 0, 0, col);
    this.v(d[0], d[1], d[2], nx, ny, nz, 0, 0, col);
    this.i.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }

  // four walls of a rotated box. tex = {cw, ch, tc, tr}: window cell size and cells per texture.
  walls(cx, cz, w, d, rot, y0, y1, col, tex = null, ao = 0.78) {
    const c = Math.cos(rot), s = Math.sin(rot), hw = w / 2, hd = d / 2;
    const X = [-hw, hw, hw, -hw], Z = [-hd, -hd, hd, hd], px = [], pz = [];
    for (let k = 0; k < 4; k++) { px[k] = cx + X[k] * c - Z[k] * s; pz[k] = cz + X[k] * s + Z[k] * c; }
    const vv = tex ? Math.max(1, Math.round((y1 - y0) / tex.ch)) / tex.tr : 0;
    for (let k = 0; k < 4; k++) {
      const k2 = (k + 1) & 3, ax = px[k], az = pz[k], bx = px[k2], bz = pz[k2];
      const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz) || 1, nx = dz / len, nz = -dx / len;
      const uu = tex ? Math.max(1, Math.round(len / tex.cw)) / tex.tc : 0;
      const i0 = this.v(ax, y0, az, nx, 0, nz, 0, 0, col, ao);
      this.v(ax, y1, az, nx, 0, nz, 0, vv, col); this.v(bx, y1, bz, nx, 0, nz, uu, vv, col);
      this.v(bx, y0, bz, nx, 0, nz, uu, 0, col, ao);
      this.i.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3);
    }
  }

  top(cx, cz, w, d, rot, y, col) {
    const c = Math.cos(rot), s = Math.sin(rot), hw = w / 2, hd = d / 2;
    const X = [-hw, hw, hw, -hw], Z = [-hd, -hd, hd, hd];
    const i0 = this.count;
    for (let k = 0; k < 4; k++) this.v(cx + X[k] * c - Z[k] * s, y, cz + X[k] * s + Z[k] * c, 0, 1, 0, 0, 0, col);
    this.i.push(i0, i0 + 3, i0 + 2, i0, i0 + 2, i0 + 1);
  }

  box(cx, cz, w, d, rot, y0, y1, col, topCol = col, ao = 0.8) {
    this.walls(cx, cz, w, d, rot, y0, y1, col, null, ao); this.top(cx, cz, w, d, rot, y1, topCol);
  }

  // hipped roof, ridge along the longer side
  hip(cx, cz, w, d, rot, y, h, col) {
    if (d > w) { const t = w; w = d; d = t; rot += Math.PI / 2; }
    const c = Math.cos(rot), s = Math.sin(rot), hw = w / 2, hd = d / 2, rx = Math.max(0.02, hw - hd * 0.98);
    const P = (x, z, yy) => [cx + x * c - z * s, yy, cz + x * s + z * c];
    const p0 = P(-hw, -hd, y), p1 = P(hw, -hd, y), p2 = P(hw, hd, y), p3 = P(-hw, hd, y);
    const r0 = P(-rx, 0, y + h), r1 = P(rx, 0, y + h);
    const dk = shade(col, 0.86);
    this.quad(p0, r0, r1, p1, col); this.tri(p1, r1, p2, dk); this.quad(p2, r1, r0, p3, col); this.tri(p3, r0, p0, dk);
  }

  // n-sided frustum / cylinder / cone with smooth normals
  cyl(cx, cz, y0, y1, r0, r1, n, col, capCol = col, tex = null, ao = 0.85) {
    const h = y1 - y0, sl = (r0 - r1) / h, nl = Math.hypot(1, sl);
    const vv = tex ? Math.max(1, Math.round(h / tex.ch)) / tex.tr : 0;
    const uu = tex ? Math.max(1, Math.round((2 * Math.PI * r0) / tex.cw / n)) / tex.tc : 0;
    const base = this.count;
    for (let k = 0; k <= n; k++) {
      const a = (k / n) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      this.v(cx + ca * r0, y0, cz + sa * r0, ca / nl, sl / nl, sa / nl, k * uu, 0, col, ao);
      this.v(cx + ca * r1, y1, cz + sa * r1, ca / nl, sl / nl, sa / nl, k * uu, vv, col);
    }
    for (let k = 0; k < n; k++) {
      const a0 = base + k * 2, a1 = a0 + 1, b0 = a0 + 2, b1 = a0 + 3;
      this.i.push(a0, a1, b1, a0, b1, b0);
    }
    if (r1 > 0.01 && capCol) {
      const ci = this.v(cx, y1, cz, 0, 1, 0, 0, 0, capCol), rb = this.count;
      for (let k = 0; k <= n; k++) {
        const a = (k / n) * Math.PI * 2;
        this.v(cx + Math.cos(a) * r1, y1, cz + Math.sin(a) * r1, 0, 1, 0, 0, 0, capCol);
      }
      for (let k = 0; k < n; k++) this.i.push(ci, rb + k + 1, rb + k);
    }
  }

  // flat polygon at height y. pts: [{x,z}]
  poly(pts, y, col) {
    const contour = pts.map((p) => new THREE.Vector2(p.x, p.z));
    const tris = THREE.ShapeUtils.triangulateShape(contour, []);
    const base = this.count;
    for (const p of pts) this.v(p.x, y, p.z, 0, 1, 0, p.x * 0.05, p.z * 0.05, col);
    for (const [a, b, c] of tris) {
      const A = pts[a], B = pts[b], Cc = pts[c];
      const up = (B.z - A.z) * (Cc.x - A.x) - (B.x - A.x) * (Cc.z - A.z);
      if (up >= 0) this.i.push(base + a, base + b, base + c); else this.i.push(base + a, base + c, base + b);
    }
  }

  // flat strip along a polyline. tile > 0 adds repeating v coordinates.
  ribbon(pts, width, y, col, tile = 0, closed = false) {
    const n = pts.length, base = this.count, hw = width / 2;
    let len = 0;
    for (let k = 0; k < n; k++) {
      const a = pts[closed ? (k - 1 + n) % n : Math.max(0, k - 1)], b = pts[closed ? (k + 1) % n : Math.min(n - 1, k + 1)];
      let tx = b.x - a.x, tz = b.z - a.z; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
      if (k > 0) len += Math.hypot(pts[k].x - pts[k - 1].x, pts[k].z - pts[k - 1].z);
      const v = tile ? len / tile : 0;
      this.v(pts[k].x - tz * hw, y, pts[k].z + tx * hw, 0, 1, 0, 0, v, col);
      this.v(pts[k].x + tz * hw, y, pts[k].z - tx * hw, 0, 1, 0, 1, v, col);
    }
    const segs = closed ? n : n - 1;
    for (let k = 0; k < segs; k++) {
      const a = base + k * 2, b = base + ((k + 1) % n) * 2;
      this.i.push(a, b, b + 1, a, b + 1, a + 1);
    }
  }

  // vertical skirts on both sides of a polyline (for viaducts)
  skirt(pts, width, y0, y1, col) {
    const hw = width / 2, n = pts.length, L = [], R = [];
    for (let k = 0; k < n; k++) {
      const a = pts[Math.max(0, k - 1)], b = pts[Math.min(n - 1, k + 1)];
      let tx = b.x - a.x, tz = b.z - a.z; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
      L.push([pts[k].x - tz * hw, pts[k].z + tx * hw]); R.push([pts[k].x + tz * hw, pts[k].z - tx * hw]);
    }
    for (let k = 0; k < n - 1; k++) {
      const a = L[k], b = L[k + 1], c = R[k], d = R[k + 1];
      this.quad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], col);
      this.quad([c[0], y0, c[1]], [c[0], y1, c[1]], [d[0], y1, d[1]], [d[0], y0, d[1]], col);
    }
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.i);
    g.computeBoundingSphere();
    return g;
  }
}

// Spatial buckets of Bufs so the renderer can cull off-screen parts of the city.
export class Chunks {
  constructor(B, nx = 6, nz = 4) { this.B = B; this.nx = nx; this.nz = nz; this.b = []; }
  at(x, z) {
    const { B, nx, nz } = this;
    const i = Math.min(nx - 1, Math.max(0, Math.floor(((x - B.minX) / (B.maxX - B.minX)) * nx)));
    const j = Math.min(nz - 1, Math.max(0, Math.floor(((z - B.minZ) / (B.maxZ - B.minZ)) * nz)));
    return (this.b[j * nx + i] ||= new Buf());
  }
  geometries() { return this.b.filter((b) => b && b.count).map((b) => b.geometry()); }
  get tris() { return this.b.reduce((s, b) => s + (b ? b.i.length / 3 : 0), 0); }
}
