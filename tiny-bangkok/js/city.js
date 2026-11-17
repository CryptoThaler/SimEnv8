import * as THREE from 'three';
import { Buf, Chunks, C, shade } from './geom.js';
import * as D from './data.js';

const B = D.BOUNDS;
const W = B.maxX - B.minX, H = B.maxZ - B.minZ;

// window cell sizes (world units) and cells per texture, shared with textures.js
export const TEX = {
  glass: { cw: 0.55, ch: 0.42, tc: 4, tr: 8 },
  office: { cw: 0.6, ch: 0.4, tc: 4, tr: 4 },
  resi: { cw: 0.55, ch: 0.4, tc: 4, tr: 4 },
};

function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const K = (x, y) => ({ x: x * 100, z: -y * 100 });

function smooth(km, step = 3, closed = false) {
  const v = km.map(([x, y]) => new THREE.Vector3(x * 100, 0, -y * 100));
  const cv = new THREE.CatmullRomCurve3(v, closed, 'centripetal');
  const n = Math.max(2, Math.ceil(cv.getLength() / step));
  const pts = cv.getSpacedPoints(n).map((p) => ({ x: p.x, z: p.z }));
  if (closed) pts.pop();
  return pts;
}

function blob([cx, cy, rx, ry, irr], n = 28) {
  const out = [], ph = cx * 7.3 + cy * 3.1;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    const r = 1 + irr * (0.6 * Math.sin(3 * a + ph) + 0.4 * Math.sin(5 * a + ph * 1.7));
    out.push({ x: (cx + Math.cos(a) * rx * r) * 100, z: -(cy + Math.sin(a) * ry * r) * 100 });
  }
  return out;
}
const outline = (o) => (o.blob ? blob(o.blob) : o.poly.map(([x, y]) => K(x, y)));

function ring([cx, cy, rx, ry], n = 40) {
  const out = [];
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    out.push({ x: (cx + Math.cos(a) * rx) * 100, z: -(cy + Math.sin(a) * ry) * 100 });
  }
  return out;
}

function pathOf(pts, y, w) {
  const cum = [0];
  for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(pts[k].x - pts[k - 1].x, pts[k].z - pts[k - 1].z));
  return { pts, cum, len: cum[cum.length - 1], y, w };
}

// which side of the Chao Phraya (upper reach only)
function riverX(y) {
  const p = D.RIVER.pts;
  for (let k = 0; k < 7; k++) {
    if (y <= p[k][1] && y >= p[k + 1][1]) {
      const t = (p[k][1] - y) / (p[k][1] - p[k + 1][1]);
      return p[k][0] + (p[k + 1][0] - p[k][0]) * t;
    }
  }
  return y > 0 ? p[0][0] : -2.7;
}

export function zone(x, y) {
  let q = 1;
  for (const [cx, cy, s, a] of D.CBD) q *= 1 - a * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (s * s));
  let c = 1 - q;
  const west = x < riverX(y) && y > -4.4;
  const old = !west && x < -3.55 && y > -1.0 && y < 1.55;
  const china = Math.hypot(x + 3.2, y + 0.9) < 0.7;
  const port = x > 2.4 && x < 4.8 && y < -3.5 && y > -4.4;
  let urban = 0.28 + 0.62 * Math.exp(-(((x + 0.3) / 6) ** 2 + ((y + 0.4) / 4.4) ** 2)) + c * 0.5;
  if (west) urban -= 0.14;
  if (old) c = Math.min(c, 0.08);
  return { c, west, old, china, port, urban: Math.min(1, Math.max(0, urban)) };
}

const hexes = (a) => a.map(C);
const GLASS = hexes(['#2f8f8a', '#3aa39b', '#3b7fb5', '#5aa7d6', '#24577d', '#2c3f4f', '#79bfd0', '#2d7a70', '#4c93a8', '#8fb8c8']);
const WALLS = hexes(['#f1eee6', '#e3e0d8', '#d2d0cb', '#cfc5b0', '#e8dcc2', '#e9c9c3', '#c9d7e4', '#efe2a8', '#bfc7cf', '#d9b8a0', '#b9c9b5', '#a9b3bd']);
const SHOP = hexes(['#f0ead8', '#e6d3b3', '#e8c4b8', '#cddbe3', '#f2e3a2', '#d8e2c8', '#d6c0d6', '#c9c4bb', '#f4f1ea', '#e0b89a']);
const TILE = hexes(['#c8603a', '#d2703f', '#b9532f', '#cc7a52', '#a8482c', '#d98a5a']);
const FLAT = hexes(['#b8b6b0', '#a5a7a8', '#c9c6bd', '#8f989c', '#9c8a7c', '#7d9690', '#b0a898']);
const ROOF = hexes(['#9a9c9e', '#b3b1ab', '#85898d', '#a8a59c']);
const GREEN = hexes(['#6f9c4a', '#7daa52', '#5f8f47']);
const TREES = hexes(['#3f7d3a', '#4b8f3f', '#5a9e45', '#356b34', '#6aa84a', '#2f6331', '#7ab356']);
const BLOOM = hexes(['#e9b6c8', '#f0c84a', '#e58a3c', '#f2d9e6']);
const CONT = hexes(['#c0392b', '#2e6da4', '#e08a2c', '#3c8d5a', '#8a8f94', '#d9c23a', '#7a4a2a']);
const GOLD = C('#e2b235'), WHITE = C('#efe9dc'), CONC = C('#c4c0b6'), DARK = C('#3c4046');

export function buildCity({ mobile = false } = {}) {
  const rnd = mulberry32(20261117);
  const pick = (a) => a[(rnd() * a.length) | 0];
  const jit = (c, amt = 0.08) => shade(c, 1 + (rnd() - 0.5) * 2 * amt);

  // ---------- linear + area features in world space ----------
  const river = smooth(D.RIVER.pts, 5);
  const canals = D.CANALS.map((c) => ({ w: c.w, closed: !!c.closed, pts: smooth(c.pts, 3, !!c.closed) }));
  const roads = D.ROADS.map((r) => ({ ...r, pts: smooth(r.pts, 3) }));
  const express = D.EXPRESSWAYS.map((r) => ({ w: 2.6, pts: smooth(r.pts, 3) }));
  const rails = D.RAILS.map((r) => ({ pts: smooth(r.pts, 3) }));
  const bts = D.BTS.map((r) => ({ ...r, pts: smooth(r.pts, 2.5) }));
  const parks = D.PARKS.map((p) => ({ ...p, pts: outline(p), lakePts: (p.lakes || []).map(outline) }));
  const rings = D.RINGS.map((r) => ({ pts: ring(r), w: r[4], col: r[5], road: r[6] }));
  const reserved = []; // landmark footprints: [x, z, radius]

  // ---------- 2D painter: used for the placement mask and for the minimap ----------
  function paint(ctx, S, pal, mask) {
    ctx.setTransform(S, 0, 0, S, -B.minX * S, -B.minZ * S);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.fillStyle = pal.land; ctx.fillRect(B.minX, B.minZ, W, H);
    const line = (pts, w, col, closed) => {
      ctx.beginPath(); pts.forEach((p, k) => (k ? ctx.lineTo(p.x, p.z) : ctx.moveTo(p.x, p.z)));
      if (closed) ctx.closePath();
      ctx.strokeStyle = col; ctx.lineWidth = w; ctx.stroke();
    };
    const fill = (pts, col) => {
      ctx.beginPath(); pts.forEach((p, k) => (k ? ctx.lineTo(p.x, p.z) : ctx.moveTo(p.x, p.z)));
      ctx.closePath(); ctx.fillStyle = col; ctx.fill();
    };
    for (const p of parks) fill(p.pts, p.lawn ? pal.lawn : pal.park);
    line(river, D.RIVER.w + (mask ? 3 : 0), pal.water);
    for (const c of canals) line(c.pts, c.w + (mask ? 1.4 : 0.6), pal.water, c.closed);
    for (const p of parks) for (const l of p.lakePts) fill(l, pal.water);
    for (const r of rings) line(r.pts, r.w + (mask ? 0.6 : 0), r.road || mask ? pal.road : pal.lawn, true);
    for (const r of rails) line(r.pts, mask ? 2 : 0.8, pal.road);
    for (const r of roads) line(r.pts, r.w + (mask ? 1.0 : 0), pal.road);
    for (const r of express) line(r.pts, r.w + (mask ? 1.0 : 0.6), mask ? pal.road : pal.express);
    if (mask) {
      for (const b of bts) line(b.pts, 1.6, pal.road);
      for (const [x, z, r] of reserved) { ctx.beginPath(); ctx.arc(x, z, r, 0, 7); ctx.fillStyle = pal.road; ctx.fill(); }
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  // ---------- geometry buckets ----------
  const glass = new Chunks(B), office = new Chunks(B), resi = new Chunks(B), plain = new Chunks(B);
  const flat = new Buf(), roadBuf = new Buf(), elevBuf = new Buf(), water = new Buf(), infra = new Buf();
  const trees = []; // x, z, size, colour
  const dots = []; // tall buildings, for the minimap
  const cables = [];
  let nBuildings = 0;

  const addTree = (x, z, s, wild) => {
    const c = rnd() < (wild ? 0.015 : 0.05) ? pick(BLOOM) : jit(pick(TREES), 0.1);
    trees.push(x, z, s, c[0], c[1], c[2]);
  };

  // ---------- landmarks reserve their plots before anything else is placed ----------
  const LM = {
    palace: K(-4.85, 0.25), watPho: K(-4.83, -0.14), watArun: K(-5.52, -0.05), mount: K(-3.4, 0.72), swing: K(-4.12, 0.55),
    victory: K(0.5, 2.2), baiyoke: K(0.62, 1.18), maha: K(-0.87, -2.42), state: K(-2.05, -2.95), icon: K(-3.58, -2.45),
    cworld: K(0.92, 0.16), paragon: K(0.08, 0.16), mbk: K(-0.42, -0.12), stadium: K(-0.78, 0.3), hua: K(-2.0, -0.72),
    ananta: K(-2.42, 3.0),
  };
  const R = { palace: 13, watPho: 7, watArun: 6.5, mount: 6.5, swing: 2.5, victory: 2.2, baiyoke: 4.5, maha: 4.5, state: 4.2,
    icon: 7.5, cworld: 7.5, paragon: 6.5, mbk: 5.5, stadium: 6.5, hua: 5, ananta: 5 };
  for (const k in LM) reserved.push([LM[k].x, LM[k].z, R[k]]);

  // ---------- placement mask ----------
  const S = 2, MW = W * S, MH = H * S;
  const mc = document.createElement('canvas'); mc.width = MW; mc.height = MH;
  const mctx = mc.getContext('2d', { willReadFrequently: true });
  paint(mctx, S, { land: '#000', park: '#00ff00', lawn: '#ffff00', water: '#0000ff', road: '#ff0000' }, true);
  const img = mctx.getImageData(0, 0, MW, MH).data;
  // bits: 1 road/reserved, 2 park, 4 water. Outside the map counts as water.
  const M = (x, z) => {
    const px = ((x - B.minX) * S) | 0, pz = ((z - B.minZ) * S) | 0;
    if (px < 0 || pz < 0 || px >= MW || pz >= MH) return 4;
    const k = (pz * MW + px) * 4;
    return (img[k] > 90 ? 1 : 0) | (img[k + 1] > 90 ? 2 : 0) | (img[k + 2] > 90 ? 4 : 0);
  };
  const lotOK = (cx, cz, w, d, rot) => {
    const c = Math.cos(rot), s = Math.sin(rot), hw = w / 2, hd = d / 2;
    const nx = Math.max(1, Math.ceil(w / 2.5)), nz = Math.max(1, Math.ceil(d / 2.5));
    for (let a = 0; a <= nx; a++) for (let b = 0; b <= nz; b++) {
      const x = -hw + (w * a) / nx, z = -hd + (d * b) / nz;
      if (M(cx + x * c - z * s, cz + x * s + z * c)) return false;
    }
    return true;
  };

  // ---------- ground layers ----------
  for (const p of parks) flat.poly(p.pts, 0.02, C(p.lawn ? '#86b35a' : p.wild ? '#5f8f45' : '#74a651'));
  flat.ribbon(river, D.RIVER.w + 3, 0.03, C('#a8a493'));
  water.ribbon(river, D.RIVER.w, 0.045, C('#ffffff'));
  for (const c of canals) {
    flat.ribbon(c.pts, c.w + 0.8, 0.03, C('#a8a493'), 0, c.closed);
    water.ribbon(c.pts, c.w, 0.045, C('#ffffff'), 0, c.closed);
  }
  for (const p of parks) for (const l of p.lakePts) water.poly(l, 0.045, C('#ffffff'));
  for (const r of rings) {
    if (r.road) roadBuf.ribbon(r.pts, r.w, 0.065, C('#ffffff'), 4, true);
    else flat.ribbon(r.pts, r.w, 0.035, C(r.col), 0, true);
  }
  for (const r of rails) { flat.ribbon(r.pts, 1.3, 0.05, C('#8c8377')); flat.ribbon(r.pts, 0.5, 0.055, C('#5d5850')); }
  for (const r of roads) roadBuf.ribbon(r.pts, r.w, 0.06, C('#ffffff'), 4);
  for (const r of express) {
    elevBuf.ribbon(r.pts, r.w, 1.3, C('#ffffff'), 4);
    infra.skirt(r.pts, r.w + 0.1, 0.95, 1.38, CONC);
    for (let k = 4; k < r.pts.length - 2; k += 4) infra.walls(r.pts[k].x, r.pts[k].z, 0.5, 0.5, 0, 0, 0.95, shade(CONC, 0.9), null, 0.7);
  }
  for (const b of bts) {
    infra.ribbon(b.pts, 1.0, 1.75, C('#cfcbc2'));
    infra.ribbon(b.pts, 0.5, 1.76, C('#8d8a84'));
    infra.skirt(b.pts, 1.0, 1.45, 1.75, C('#bdb9b0'));
    for (let k = 3; k < b.pts.length - 2; k += 4) infra.walls(b.pts[k].x, b.pts[k].z, 0.4, 0.4, 0, 0, 1.45, shade(CONC, 0.9), null, 0.7);
    const p = pathOf(b.pts, 1.78, 1);
    for (const [sx, sy] of b.stations) {
      const s = K(sx, sy); let best = 0, bd = 1e9;
      b.pts.forEach((q, k) => { const d = Math.hypot(q.x - s.x, q.z - s.z); if (d < bd) { bd = d; best = k; } });
      const a = b.pts[Math.max(0, best - 1)], c = b.pts[Math.min(b.pts.length - 1, best + 1)], q = b.pts[best];
      const rot = Math.atan2(c.z - a.z, c.x - a.x);
      infra.box(q.x, q.z, 3.4, 1.7, rot, 1.4, 1.74, C('#c9c5bb'));
      infra.box(q.x, q.z, 3.6, 1.9, rot, 2.25, 2.4, C('#e9e6df'), C('#dfe5e6'));
      infra.walls(q.x, q.z, 3.2, 0.12, rot, 1.74, 2.25, C(b.col), null, 1);
    }
    b.path = p;
  }

  // ---------- building kit ----------
  const roofTop = (pl, cx, cz, w, d, rot, y, tall) => {
    const green = rnd() < 0.3;
    pl.top(cx, cz, w, d, rot, y, green ? jit(pick(GREEN)) : jit(pick(ROOF)));
    if (green && w > 1.6 && d > 1.6) pl.box(cx, cz, w * 0.45, d * 0.45, rot, y, y + 0.12, pick(ROOF));
    if (rnd() < (tall ? 0.8 : 0.35) && w > 1.4 && d > 1.4) {
      const mw = w * (0.25 + rnd() * 0.25), md = d * (0.25 + rnd() * 0.25), c = Math.cos(rot), s = Math.sin(rot);
      const ox = (rnd() - 0.5) * (w - mw) * 0.7, oz = (rnd() - 0.5) * (d - md) * 0.7;
      pl.box(cx + ox * c - oz * s, cz + ox * s + oz * c, mw, md, rot, y, y + 0.25 + rnd() * (tall ? 0.9 : 0.4), jit(pick(ROOF)));
    }
    if (tall && rnd() < 0.12) pl.cyl(cx, cz, y, y + 0.06, Math.min(w, d) * 0.3, Math.min(w, d) * 0.3, 14, C('#d8d4c8'), C('#d8d4c8'));
  };

  const tower = (cx, cz, w, d, rot, h) => {
    const g = glass.at(cx, cz), pl = plain.at(cx, cz), tint = jit(pick(GLASS), 0.07), st = rnd();
    nBuildings++; dots.push(cx, cz, h);
    if (st < 0.3) { // podium + slab
      const ph = 1.2 + rnd() * 1.6, o = office.at(cx, cz);
      o.walls(cx, cz, w, d, rot, 0, ph, jit(pick(WALLS)), TEX.office);
      pl.top(cx, cz, w, d, rot, ph, jit(pick(rnd() < 0.5 ? GREEN : ROOF)));
      const tw = w * (0.55 + rnd() * 0.2), td = d * (0.55 + rnd() * 0.2);
      g.walls(cx, cz, tw, td, rot, ph, h, tint, TEX.glass, 0.9);
      roofTop(pl, cx, cz, tw, td, rot, h, true);
    } else if (st < 0.58) { // setbacks
      let y = 0; const f = [1, 0.8, 0.58], hs = [0.58, 0.28, 0.14];
      for (let k = 0; k < 3; k++) {
        const tw = w * 0.86 * f[k], td = d * 0.86 * f[k], y1 = y + h * hs[k];
        g.walls(cx, cz, tw, td, rot, y, y1, tint, TEX.glass, k ? 0.95 : 0.78);
        if (k < 2) pl.top(cx, cz, tw, td, rot, y1, jit(pick(ROOF))); else roofTop(pl, cx, cz, tw, td, rot, y1, true);
        y = y1;
      }
    } else if (st < 0.7) { // round
      const r = Math.min(w, d) * 0.42;
      g.cyl(cx, cz, 0, h, r, r, 18, tint, jit(pick(ROOF)), TEX.glass, 0.78);
      pl.cyl(cx, cz, h, h + 0.5, r * 0.5, r * 0.45, 12, pick(ROOF));
    } else if (st < 0.85) { // slab with crown
      const tw = w * 0.8, td = d * 0.8;
      g.walls(cx, cz, tw, td, rot, 0, h, tint, TEX.glass);
      pl.top(cx, cz, tw, td, rot, h, jit(pick(ROOF)));
      g.walls(cx, cz, tw * 0.6, td * 0.6, rot, h, h + 1.2 + rnd() * 1.5, shade(tint, 0.85), TEX.glass, 1);
      pl.top(cx, cz, tw * 0.6, td * 0.6, rot, h + 2.7, pick(ROOF));
      pl.box(cx, cz, tw * 0.62, td * 0.62, rot, h + 1.2, h + 2.7, shade(tint, 0.8));
    } else { // concrete condo tower
      const o = resi.at(cx, cz), tw = w * 0.74, td = d * 0.74;
      o.walls(cx, cz, tw, td, rot, 0, h * 0.85, jit(pick(WALLS)), TEX.resi);
      roofTop(pl, cx, cz, tw, td, rot, h * 0.85, true);
    }
  };

  const midrise = (cx, cz, w, d, rot, h) => {
    const useOffice = rnd() < 0.5, bk = (useOffice ? office : resi).at(cx, cz), tex = useOffice ? TEX.office : TEX.resi;
    const pl = plain.at(cx, cz), tint = jit(pick(WALLS), 0.06);
    nBuildings++; if (h > 6) dots.push(cx, cz, h);
    if (rnd() < 0.28 && w > 3.2) { // main block with a lower wing
      const c = Math.cos(rot), s = Math.sin(rot), mw = w * 0.58, aw = w - mw - 0.1;
      const ox = -(w - mw) / 2, ax = (w - aw) / 2, ah = Math.max(0.8, h * (0.35 + rnd() * 0.3));
      bk.walls(cx + ox * c, cz + ox * s, mw, d, rot, 0, h, tint, tex);
      roofTop(pl, cx + ox * c, cz + ox * s, mw, d, rot, h, false);
      bk.walls(cx + ax * c, cz + ax * s, aw, d * 0.85, rot, 0, ah, tint, tex);
      pl.top(cx + ax * c, cz + ax * s, aw, d * 0.85, rot, ah, jit(pick(rnd() < 0.4 ? GREEN : ROOF)));
    } else {
      bk.walls(cx, cz, w, d, rot, 0, h, tint, tex);
      roofTop(pl, cx, cz, w, d, rot, h, false);
    }
  };

  const rowHouse = (cx, cz, len, dp, rot, h, old) => {
    const bk = resi.at(cx, cz), pl = plain.at(cx, cz);
    nBuildings++;
    bk.walls(cx, cz, len, dp, rot, 0, h, jit(pick(SHOP), 0.06), TEX.resi, 0.8);
    if (rnd() < (old ? 0.78 : 0.3)) pl.hip(cx, cz, len + 0.15, dp + 0.15, rot, h, 0.35 + rnd() * 0.35, jit(pick(TILE)));
    else pl.top(cx, cz, len, dp, rot, h, jit(pick(FLAT)));
  };

  const chedi = (pl, x, z, s, col = GOLD) => {
    pl.cyl(x, z, 0, 0.5 * s, 1.0 * s, 0.9 * s, 10, WHITE);
    pl.cyl(x, z, 0.5 * s, 1.3 * s, 0.85 * s, 0.4 * s, 10, col);
    pl.cyl(x, z, 1.3 * s, 3.4 * s, 0.32 * s, 0, 8, col, null);
  };

  const temple = (cx, cz, rot, s) => {
    const pl = plain.at(cx, cz), c = Math.cos(rot), sn = Math.sin(rot);
    nBuildings++;
    pl.box(cx, cz, 3.4 * s, 1.7 * s, rot, 0, 0.8 * s, WHITE, C('#d9d2c2'));
    pl.hip(cx, cz, 3.8 * s, 2.1 * s, rot, 0.8 * s, 0.6 * s, C('#c9552b'));
    pl.box(cx, cz, 2.6 * s, 1.2 * s, rot, 1.05 * s, 1.3 * s, C('#2f6b4a'));
    pl.hip(cx, cz, 2.9 * s, 1.5 * s, rot, 1.3 * s, 0.6 * s, C('#d4642f'));
    pl.cyl(cx, cz, 1.8 * s, 3.0 * s, 0.12 * s, 0, 6, GOLD, null);
    chedi(pl, cx + 2.9 * s * c, cz + 2.9 * s * sn, 0.55 * s);
  };

  const treeClump = (cx, cz, r, n, wild) => {
    for (let k = 0; k < n; k++) {
      const a = rnd() * 6.283, q = Math.sqrt(rnd()) * r, x = cx + Math.cos(a) * q, z = cz + Math.sin(a) * q;
      if (!(M(x, z) & 5)) addTree(x, z, 0.5 + rnd() * 0.5, wild);
    }
  };

  // ---------- warped street grid ----------
  const xs = [], zs = [];
  for (let x = B.minX - 20; x < B.maxX + 20; x += 15 + rnd() * 7) xs.push(x);
  for (let z = B.minZ - 20; z < B.maxZ + 20; z += 15 + rnd() * 7) zs.push(z);
  const node = (i, j) => {
    const x = xs[i], z = zs[j];
    return {
      x: x + 9 * Math.sin(z * 0.013 + 0.7) + 7 * Math.sin((x + z) * 0.006 + 2.1),
      z: z + 9 * Math.sin(x * 0.011 + 1.9) + 7 * Math.sin((x - z) * 0.007 + 0.3),
    };
  };
  const N = xs.map((_, i) => zs.map((_, j) => node(i, j)));
  const STREET = C('#55585c');
  const street = (a, b) => {
    const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
    if ((M(mx, mz) & 6) || (M(a.x, a.z) & 4) || (M(b.x, b.z) & 4)) return;
    const e = Math.min(mx - B.minX, B.maxX - mx, mz - B.minZ, B.maxZ - mz);
    if (e < 8) return;
    flat.ribbon([a, { x: mx, z: mz }, b], 1.0, 0.04, STREET);
  };
  for (let i = 0; i < xs.length; i++) for (let j = 0; j < zs.length; j++) {
    if (i + 1 < xs.length) street(N[i][j], N[i + 1][j]);
    if (j + 1 < zs.length) street(N[i][j], N[i][j + 1]);
  }

  // ---------- fill the blocks ----------
  const VEX = 1.15, MG = 1.5;
  for (let i = 0; i + 1 < xs.length; i++) for (let j = 0; j + 1 < zs.length; j++) {
    const a = N[i][j], b = N[i + 1][j], c = N[i + 1][j + 1], d = N[i][j + 1];
    const cx = (a.x + b.x + c.x + d.x) / 4, cz = (a.z + b.z + c.z + d.z) / 4;
    const edge = Math.min(cx - B.minX, B.maxX - cx, cz - B.minZ, B.maxZ - cz);
    if (edge < 6 || (M(cx, cz) & 4)) continue;
    const zn = zone(cx / 100, -cz / 100);
    const keep = Math.min(1, edge / 110);
    if (rnd() > keep * (0.35 + 0.65 * zn.urban) + 0.12) { if (rnd() < 0.7) treeClump(cx, cz, 6, 5, true); continue; }
    const w = Math.hypot(b.x - a.x, b.z - a.z), dd = Math.hypot(d.x - a.x, d.z - a.z), rot = Math.atan2(b.z - a.z, b.x - a.x);
    const P = (u, v) => ({
      x: (a.x * (1 - u) + b.x * u) * (1 - v) + (d.x * (1 - u) + c.x * u) * v,
      z: (a.z * (1 - u) + b.z * u) * (1 - v) + (d.z * (1 - u) + c.z * u) * v,
    });
    const mu = MG / w, mv = MG / dd;
    const lots = (nu, nv, fn) => {
      const lw = (w - 2 * MG) / nu, ld = (dd - 2 * MG) / nv;
      for (let p = 0; p < nu; p++) for (let q = 0; q < nv; q++) {
        const pt = P(mu + (1 - 2 * mu) * ((p + 0.5) / nu), mv + (1 - 2 * mv) * ((q + 0.5) / nv));
        fn(pt.x, pt.z, lw, ld);
      }
    };

    if (zn.port) {
      lots(3, 3, (x, z, lw, ld) => {
        if (!lotOK(x, z, lw - 0.6, ld - 0.6, rot)) return;
        const pl = plain.at(x, z), r = rnd();
        if (r < 0.4) { nBuildings++; pl.box(x, z, lw - 0.8, ld - 0.8, rot, 0, 0.8 + rnd() * 0.6, jit(C('#aab4bd')), jit(C('#d5d8d6'))); }
        else if (r < 0.85) {
          const cs = Math.cos(rot), sn = Math.sin(rot), rows = Math.floor((ld - 0.8) / 0.55);
          for (let k = 0; k < rows; k++) {
            const oz = -ld / 2 + 0.6 + k * 0.55, len = (lw - 1) * (0.5 + rnd() * 0.5), ox = (rnd() - 0.5) * (lw - 1 - len);
            pl.box(x + ox * cs - oz * sn, z + ox * sn + oz * cs, len, 0.36, rot, 0, 0.26 * (1 + ((rnd() * 3) | 0)), pick(CONT));
          }
        }
      });
      continue;
    }

    if (zn.c > 0.5) {
      const pT = Math.min(0.92, (zn.c - 0.38) * 1.7);
      lots(w > 16.5 ? 2 : 1, dd > 16.5 ? 2 : 1, (x, z, lw, ld) => {
        if (!lotOK(x, z, lw - 0.6, ld - 0.6, rot)) { if (rnd() < 0.3) treeClump(x, z, 2, 3); return; }
        if (rnd() < pT) tower(x, z, Math.min(lw - 1, 7.5), Math.min(ld - 1, 7.5), rot, (8 + zn.c * zn.c * 25 * (0.3 + 0.7 * rnd())) * VEX);
        else if (lw > 6.5 && rnd() < 0.7) { // split the lot between two mid-rises
          const cs = Math.cos(rot), sn = Math.sin(rot), o = lw / 4;
          midrise(x - o * cs, z - o * sn, lw / 2 - 0.5, ld - 1, rot, 2.4 + rnd() * 7);
          midrise(x + o * cs, z + o * sn, lw / 2 - 0.5, ld - 1, rot, 2.4 + rnd() * 7);
        } else midrise(x, z, lw - 0.9, ld - 0.9, rot, 2.4 + rnd() * 7);
      });
      continue;
    }

    if (!zn.old && (zn.c > 0.2 || rnd() < 0.1 * zn.urban)) {
      lots(Math.max(1, Math.round((w - 2 * MG) / 5.2)), Math.max(1, Math.round((dd - 2 * MG) / 5.2)), (x, z, lw, ld) => {
        if (rnd() < 0.1) { if (rnd() < 0.6) treeClump(x, z, 1.6, 3); return; }
        if (!lotOK(x, z, lw - 0.4, ld - 0.4, rot)) return;
        if (zn.c > 0.32 && rnd() < 0.1) tower(x, z, lw - 0.6, ld - 0.6, rot, (7 + rnd() * 9) * VEX);
        else midrise(x, z, lw - 0.7, ld - 0.7, rot, 1.6 + rnd() * rnd() * (4 + 15 * zn.c));
      });
      continue;
    }

    // low-rise: shophouse rows around the block edge, something quieter in the middle
    const corners = [a, b, c, d];
    const dp = Math.min(2.4 + rnd() * 1.2, Math.min(w, dd) / 2 - 2.2);
    if (dp > 1.6) {
      const pSeg = 0.5 + 0.5 * zn.urban;
      for (let k = 0; k < 4; k++) {
        const e0 = corners[k], e1 = corners[(k + 1) & 3];
        let ex = e1.x - e0.x, ez = e1.z - e0.z; const el = Math.hypot(ex, ez); ex /= el; ez /= el;
        let nx = -ez, nz = ex;
        if ((cx - e0.x) * nx + (cz - e0.z) * nz < 0) { nx = -nx; nz = -nz; }
        const s0 = MG + (k & 1 ? dp + 0.3 : 0), rotE = Math.atan2(ez, ex);
        let t = s0;
        while (el - s0 - t > 2.6) {
          const sl = Math.min(el - s0 - t, 3.5 + rnd() * 5.5), m = t + sl / 2;
          const x = e0.x + ex * m + nx * (MG + dp / 2), z = e0.z + ez * m + nz * (MG + dp / 2);
          if (rnd() < pSeg && lotOK(x, z, sl, dp, rotE)) {
            const fl = zn.old ? 2 + ((rnd() * 2) | 0) : zn.china ? 3 + ((rnd() * 4) | 0) : 2 + ((rnd() * rnd() * 5) | 0);
            rowHouse(x, z, sl - 0.15, dp, rotE, fl * 0.4, zn.old || zn.west);
          }
          t += sl;
        }
      }
      const iw = w - 2 * (MG + dp) - 1.4, id = dd - 2 * (MG + dp) - 1.4;
      if (iw > 3 && id > 3 && lotOK(cx, cz, iw, id, rot)) {
        const r = rnd();
        if (r < (zn.old ? 0.22 : zn.west ? 0.1 : 0.04) && iw > 5 && id > 4) temple(cx, cz, rot, Math.min(1.25, iw / 6.5));
        else if (r < 0.42) treeClump(cx, cz, Math.min(iw, id) / 2, 3 + ((rnd() * 5) | 0));
        else if (r < 0.75) midrise(cx, cz, iw * (0.5 + rnd() * 0.4), id * (0.5 + rnd() * 0.4), rot, 0.8 + rnd() * (zn.old ? 0.8 : 2.4));
      }
    }
  }

  // ---------- trees: parks, then street trees ----------
  const tf = mobile ? 0.6 : 1;
  for (const p of parks) {
    if (p.lawn) {
      for (let k = 0; k < p.pts.length; k++) if (rnd() < 0.9) addTree(p.pts[k].x, p.pts[k].z, 0.6, false);
      continue;
    }
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const q of p.pts) { x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); z0 = Math.min(z0, q.z); z1 = Math.max(z1, q.z); }
    x0 = Math.max(x0, B.minX); x1 = Math.min(x1, B.maxX); z0 = Math.max(z0, B.minZ); z1 = Math.min(z1, B.maxZ);
    const n = Math.max(0, (x1 - x0) * (z1 - z0) * (p.dens || 0.15) * tf);
    for (let k = 0; k < n; k++) {
      const x = x0 + rnd() * (x1 - x0), z = z0 + rnd() * (z1 - z0);
      if (M(x, z) === 2) addTree(x, z, (p.wild ? 0.8 : 0.6) + rnd() * 0.7, p.wild);
    }
  }
  for (const r of roads) {
    for (let k = 1; k < r.pts.length - 1; k++) {
      const q = r.pts[k], a = r.pts[k - 1], b = r.pts[k + 1];
      let tx = b.x - a.x, tz = b.z - a.z; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
      for (const sd of [-1, 1]) {
        if (rnd() > 0.42 * tf) continue;
        const x = q.x - tz * sd * (r.w / 2 + 0.75), z = q.z + tx * sd * (r.w / 2 + 0.75);
        if (!(M(x, z) & 4) && M(q.x, q.z) === 1) addTree(x, z, 0.34 + rnd() * 0.16, false);
      }
    }
  }

  // ---------- landmarks ----------
  {
    const { palace, watPho, watArun, mount, swing, victory, baiyoke, maha, state, icon, cworld, paragon, mbk, stadium, hua, ananta } = LM;
    let pl = plain.at(palace.x, palace.z);
    for (const [ox, oz, w, d] of [[0, -9.5, 22, 0.5], [0, 9.5, 22, 0.5], [-11, 0, 0.5, 19], [11, 0, 0.5, 19]]) pl.box(palace.x + ox, palace.z + oz, w, d, 0, 0, 0.6, WHITE);
    flat.poly([[-11, -9.5], [11, -9.5], [11, 9.5], [-11, 9.5]].map(([x, z]) => ({ x: palace.x + x, z: palace.z + z })), 0.03, C('#d8d2c0'));
    temple(palace.x - 4, palace.z - 4, 0, 1.7); temple(palace.x + 3, palace.z + 4, Math.PI / 2, 1.5); temple(palace.x - 5, palace.z + 4.5, 0, 1.2);
    chedi(pl, palace.x + 5, palace.z - 5, 1.5); chedi(pl, palace.x + 7.5, palace.z + 0.5, 0.8, C('#3f8f7a')); chedi(pl, palace.x - 8, palace.z - 1, 0.8, C('#c96a3a'));
    for (let k = 0; k < 14; k++) addTree(palace.x - 9 + rnd() * 18, palace.z - 8 + rnd() * 16, 0.45, false);

    temple(watPho.x, watPho.z, 0, 1.4);
    pl = plain.at(watPho.x, watPho.z);
    [['#3f8f7a', -4, -3], ['#e2b235', -4, 3], ['#c96a3a', 4.6, 3.4], ['#4a7fb5', 1, -4.4]].forEach(([c, x, z]) => chedi(pl, watPho.x + x, watPho.z + z, 0.7, C(c)));

    pl = plain.at(watArun.x, watArun.z);
    const PR = C('#ebe6da');
    pl.cyl(watArun.x, watArun.z, 0, 0.5, 4.2, 4.2, 8, C('#d6d0c2'));
    [[0, 1.4, 2.5, 1.9], [1.4, 3.6, 1.8, 1.05], [3.6, 6.6, 1.0, 0.5], [6.6, 8.6, 0.48, 0]].forEach(([y0, y1, r0, r1]) => pl.cyl(watArun.x, watArun.z, y0 + 0.5, y1 + 0.5, r0, r1, 8, PR, r1 ? PR : null));
    for (const [x, z] of [[-3, -3], [3, -3], [3, 3], [-3, 3]]) { pl.cyl(watArun.x + x, watArun.z + z, 0.5, 1.6, 0.75, 0.5, 8, PR); pl.cyl(watArun.x + x, watArun.z + z, 1.6, 3.6, 0.48, 0, 8, PR, null); }

    pl = plain.at(mount.x, mount.z);
    pl.cyl(mount.x, mount.z, 0, 2.6, 5.4, 3.2, 18, C('#5f8f4a'), C('#e9e4d6'));
    pl.cyl(mount.x, mount.z, 2.6, 3.3, 2.7, 2.6, 16, WHITE);
    pl.cyl(mount.x, mount.z, 3.3, 4.3, 1.4, 0.7, 12, GOLD); pl.cyl(mount.x, mount.z, 4.3, 6.9, 0.65, 0, 10, GOLD, null);
    for (let k = 0; k < 18; k++) { const a = rnd() * 6.283; addTree(mount.x + Math.cos(a) * 5.6, mount.z + Math.sin(a) * 5.6, 0.5, false); }

    pl = plain.at(swing.x, swing.z);
    const RED = C('#b5281e');
    pl.box(swing.x - 0.55, swing.z, 0.2, 0.2, 0, 0, 3.2, RED); pl.box(swing.x + 0.55, swing.z, 0.2, 0.2, 0, 0, 3.2, RED);
    pl.box(swing.x, swing.z, 1.6, 0.26, 0, 3.0, 3.3, RED); pl.cyl(swing.x, swing.z, 0, 0.12, 1.5, 1.5, 12, C('#d8d2c0'));

    const dm = K(-3.9, 1.0); pl = plain.at(dm.x, dm.z);
    pl.cyl(dm.x, dm.z, 0.07, 0.3, 1.5, 1.5, 16, C('#d8d2c0')); pl.cyl(dm.x, dm.z, 0.3, 1.3, 0.45, 0.35, 10, C('#c9b98f'));
    for (const [x, z] of [[-0.85, -0.85], [0.85, -0.85], [0.85, 0.85], [-0.85, 0.85]]) pl.box(dm.x + x, dm.z + z, 0.3, 0.3, 0.78, 0.3, 2.6, C('#e6dfcc'));

    pl = plain.at(victory.x, victory.z);
    pl.cyl(victory.x, victory.z, 0.07, 0.35, 2.6, 2.6, 20, C('#7fa857'), C('#86b35a'));
    pl.cyl(victory.x, victory.z, 0.35, 0.9, 1.1, 0.9, 6, C('#b9b4a8')); pl.box(victory.x, victory.z, 0.6, 0.6, 0.4, 0.9, 5.4, C('#c9c4b8'));

    office.at(baiyoke.x, baiyoke.z).walls(baiyoke.x, baiyoke.z, 4.6, 4.6, 0.1, 0, 24, C('#d2a07c'), TEX.office);
    office.at(baiyoke.x, baiyoke.z).walls(baiyoke.x, baiyoke.z, 3.6, 3.6, 0.1, 24, 29, C('#c98f6b'), TEX.office, 1);
    pl = plain.at(baiyoke.x, baiyoke.z);
    pl.top(baiyoke.x, baiyoke.z, 4.6, 4.6, 0.1, 24, C('#9a9c9e')); pl.top(baiyoke.x, baiyoke.z, 3.6, 3.6, 0.1, 29, C('#9a9c9e'));
    pl.cyl(baiyoke.x, baiyoke.z, 29, 31.4, 1.6, 1.6, 16, C('#d8b56a')); pl.cyl(baiyoke.x, baiyoke.z, 31.4, 36, 0.16, 0.05, 6, C('#c0392b'));
    dots.push(baiyoke.x, baiyoke.z, 30);

    glass.at(maha.x, maha.z).walls(maha.x, maha.z, 4.2, 4.2, 0.2, 0, 31.4, C('#a8c9d2'), TEX.glass);
    pl = plain.at(maha.x, maha.z); pl.top(maha.x, maha.z, 4.2, 4.2, 0.2, 31.4, C('#8f989c'));
    { // pixelated ribbon spiralling up the tower
      const cs = Math.cos(0.2), sn = Math.sin(0.2), PX = C('#2f434d');
      for (let s = 0; s < 44; s++) {
        const f = Math.floor(s / 11) % 4, u = ((s % 11) / 10 - 0.5) * 4.2, y = 3 + s * 0.62;
        for (let q = 0; q < 3; q++) {
          const uu = Math.max(-1.8, Math.min(1.8, u + (rnd() - 0.5) * 1.6)), yy = y + (rnd() - 0.5) * 1.6, o = 2.1 + 0.02;
          const lx = f === 0 ? uu : f === 1 ? o : f === 2 ? -uu : -o, lz = f === 0 ? -o : f === 1 ? uu : f === 2 ? o : -uu;
          pl.box(maha.x + lx * cs - lz * sn, maha.z + lx * sn + lz * cs, 0.6, 0.6, 0.2, yy, yy + 0.7, PX, PX, 1);
        }
      }
      for (let q = 0; q < 7; q++) pl.box(maha.x + (rnd() - 0.5) * 3, maha.z + (rnd() - 0.5) * 3, 0.9, 0.9, 0.2, 31.4, 31.8 + rnd() * 1.6, C('#9fc0ca'));
    }
    dots.push(maha.x, maha.z, 32);

    office.at(state.x, state.z).walls(state.x, state.z, 5, 3.6, -0.35, 0, 22, C('#efe6cf'), TEX.office);
    pl = plain.at(state.x, state.z); pl.top(state.x, state.z, 5, 3.6, -0.35, 22, C('#bdb6a4'));
    pl.cyl(state.x, state.z, 22, 22.6, 1.5, 1.4, 14, C('#e9e0c8')); pl.cyl(state.x, state.z, 22.6, 23.4, 1.3, 0.8, 14, GOLD); pl.cyl(state.x, state.z, 23.4, 24.2, 0.8, 0, 14, GOLD, null);
    dots.push(state.x, state.z, 22);

    glass.at(icon.x, icon.z).walls(icon.x, icon.z, 9.5, 5, -0.9, 0, 2.6, C('#b9d3d6'), TEX.glass);
    pl = plain.at(icon.x, icon.z); pl.top(icon.x, icon.z, 9.5, 5, -0.9, 2.6, C('#a9adb0'));
    glass.at(icon.x, icon.z).walls(icon.x - 4.2, icon.z - 3.2, 2.6, 2.6, -0.9, 0, 27, C('#6f9fb5'), TEX.glass);
    pl.top(icon.x - 4.2, icon.z - 3.2, 2.6, 2.6, -0.9, 27, C('#8f989c'));
    glass.at(icon.x, icon.z).cyl(icon.x + 3.6, icon.z + 4.6, 0, 31, 1.5, 1.5, 18, C('#8fb8c8'), C('#8f989c'), TEX.glass);
    dots.push(icon.x - 4.2, icon.z - 3.2, 27, icon.x + 3.6, icon.z + 4.6, 31);

    office.at(cworld.x, cworld.z).walls(cworld.x, cworld.z, 11, 6, 0, 0, 3, C('#eceae4'), TEX.office);
    pl = plain.at(cworld.x, cworld.z); pl.top(cworld.x, cworld.z, 11, 6, 0, 3, C('#b3b1ab'));
    pl.box(cworld.x - 2, cworld.z, 4, 3, 0, 3, 3.3, C('#7daa52'));
    glass.at(cworld.x, cworld.z).walls(cworld.x + 3.6, cworld.z - 0.6, 3.2, 3.2, 0, 3, 20, C('#5aa7d6'), TEX.glass, 0.95);
    pl.top(cworld.x + 3.6, cworld.z - 0.6, 3.2, 3.2, 0, 20, C('#8f989c'));
    dots.push(cworld.x + 3.6, cworld.z - 0.6, 20);

    glass.at(paragon.x, paragon.z).walls(paragon.x, paragon.z, 9, 5.5, 0.03, 0, 2.8, C('#c4d8dc'), TEX.glass);
    plain.at(paragon.x, paragon.z).top(paragon.x, paragon.z, 9, 5.5, 0.03, 2.8, C('#b3b1ab'));
    plain.at(paragon.x, paragon.z).box(paragon.x + 1, paragon.z, 3.5, 2.5, 0.03, 2.8, 3.1, C('#7daa52'));
    office.at(mbk.x, mbk.z).walls(mbk.x, mbk.z, 8, 4, 0.06, 0, 3, C('#d9d6cd'), TEX.office);
    plain.at(mbk.x, mbk.z).top(mbk.x, mbk.z, 8, 4, 0.06, 3, C('#a5a7a8'));

    pl = plain.at(stadium.x, stadium.z);
    pl.cyl(stadium.x, stadium.z, 0, 1.5, 5.2, 5.5, 28, C('#c9c6bd'), C('#b9b6ad'));
    pl.cyl(stadium.x, stadium.z, 1.5, 1.52, 4.2, 4.2, 28, C('#c26a44'), C('#c26a44'));
    pl.cyl(stadium.x, stadium.z, 1.52, 1.54, 3.3, 3.3, 28, C('#6fa84a'), C('#6fa84a'));

    pl = plain.at(hua.x, hua.z);
    pl.box(hua.x, hua.z, 6.4, 3.4, 0.3, 0, 1.3, C('#efe4c8')); pl.hip(hua.x, hua.z, 6.6, 3.6, 0.3, 1.3, 1.1, C('#9fb0a8'));

    pl = plain.at(ananta.x, ananta.z);
    pl.box(ananta.x, ananta.z, 2.8, 5.2, 0.1, 0, 1.6, C('#efeadf'), C('#d9d4c6'));
    pl.cyl(ananta.x, ananta.z, 1.6, 2.1, 1.15, 1.1, 14, C('#efeadf')); pl.cyl(ananta.x, ananta.z, 2.1, 2.8, 1.05, 0.6, 14, C('#7fa08c')); pl.cyl(ananta.x, ananta.z, 2.8, 3.3, 0.6, 0, 14, C('#7fa08c'), null);

    // Rama VIII bridge: single pylon with a fan of cables
    const py = K(-6.08, 2.36); pl = plain.at(py.x, py.z);
    pl.box(py.x, py.z + 1.6, 0.6, 0.6, 0, 0, 15, C('#dcb650')); pl.box(py.x, py.z - 1.6, 0.6, 0.6, 0, 0, 15, C('#dcb650'));
    pl.box(py.x, py.z, 0.7, 3.8, 0, 13.6, 15.6, C('#dcb650'));
    const br = roads.find((r) => r.n === 'Rama VIII').pts;
    for (const q of br) if (q.x > py.x + 2 && q.x < py.x + 34) for (const s of [-1.1, 1.1]) cables.push(py.x, 14.4, py.z + s, q.x, 0.15, q.z + s);

    // port cranes on the Khlong Toei quay
    for (let k = 0; k < 6; k++) {
      const q = K(2.75 + k * 0.28, -4.12 + k * 0.058 + (k > 3 ? 0.03 : 0));
      if (M(q.x, q.z) & 4) continue;
      pl = plain.at(q.x, q.z); const cc = C(k & 1 ? '#c0392b' : '#2e6da4');
      pl.box(q.x - 0.7, q.z, 0.18, 0.18, 0, 0, 3.4, cc); pl.box(q.x + 0.7, q.z, 0.18, 0.18, 0, 0, 3.4, cc);
      pl.box(q.x, q.z + 1.2, 1.7, 4.2, 0, 3.4, 3.7, cc);
    }
  }

  // ---------- ground colour texture (soft land-use tint, hazy edges) ----------
  const GW = 700, GH = 475, gc = document.createElement('canvas'); gc.width = GW; gc.height = GH;
  const gctx = gc.getContext('2d'), gim = gctx.createImageData(GW, GH), gd = gim.data, grnd = mulberry32(7);
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
    const x = B.minX + ((i + 0.5) / GW) * W, z = B.minZ + ((j + 0.5) / GH) * H;
    const zn = zone(x / 100, -z / 100), e = Math.min(x - B.minX, B.maxX - x, z - B.minZ, B.maxZ - z);
    let t = Math.min(1, Math.max(0, (zn.urban - 0.3) / 0.45)); t = t * t * (3 - 2 * t);
    const h = Math.min(1, e / 110), hz = 1 - h * h * (3 - 2 * h), n = 0.96 + grnd() * 0.08;
    const r = (132 + (208 - 132) * t) * n, g = (160 + (201 - 160) * t) * n, b = (98 + (188 - 98) * t) * n, k = (j * GW + i) * 4;
    gd[k] = r + (198 - r) * hz; gd[k + 1] = g + (205 - g) * hz; gd[k + 2] = b + (196 - b) * hz; gd[k + 3] = 255;
  }
  gctx.putImageData(gim, 0, 0);

  // ---------- minimap ----------
  function paintMinimap(canvas) {
    const s = canvas.width / W, ctx = canvas.getContext('2d');
    paint(ctx, s, { land: '#d6cfbf', park: '#7fae5a', lawn: '#a3c777', water: '#5c9aa0', road: '#a39c8e', express: '#857e72' }, false);
    ctx.fillStyle = '#2f5d78';
    for (let k = 0; k < dots.length; k += 3) {
      const r = dots[k + 2] > 18 ? 1.6 : 1;
      ctx.fillRect((dots[k] - B.minX) * s - r / 2, (dots[k + 1] - B.minZ) * s - r / 2, r, r);
    }
  }

  const carPaths = [...roads.map((r) => pathOf(r.pts, 0.07, r.w)), ...express.map((r) => pathOf(r.pts, 1.31, r.w))];
  return {
    glass, office, resi, plain, flat, roadBuf, elevBuf, water, infra,
    trees: new Float32Array(trees), cables: new Float32Array(cables), groundCanvas: gc, paintMinimap,
    carPaths, btsPaths: bts.map((b) => ({ ...b.path, col: b.col })), riverPath: pathOf(river, 0.05, D.RIVER.w),
    stats: { buildings: nBuildings, trees: trees.length / 6 },
  };
}
