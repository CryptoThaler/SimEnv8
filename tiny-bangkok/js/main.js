import * as THREE from 'three';
import { fetchCity, buildCity } from './osm.js';
import { makeTextures, makeSkyScene } from './textures.js';
import { PLACES } from './places.js';

// must match the bounds in tools/extract_osm.py (metres / 10)
const B = { minX: -700, maxX: 700, minZ: -500, maxZ: 450 };

const $ = (s) => document.querySelector(s);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const mobile = matchMedia('(pointer: coarse)').matches || innerWidth < 700;
const W = B.maxX - B.minX, H = B.maxZ - B.minZ;
const EL = (40 * Math.PI) / 180, SIN = Math.sin(EL), COS = Math.cos(EL), DIST = 1600;

const canvas = $('#view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
renderer.setSize(innerWidth, innerHeight, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;

const scene = new THREE.Scene();
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 5000);
const hemi = new THREE.HemisphereLight(0xffffff, 0x888888, 1);
const sun = new THREE.DirectionalLight(0xffffff, 3);
sun.castShadow = true;
sun.shadow.mapSize.set(mobile ? 2048 : 4096, mobile ? 2048 : 4096);
sun.shadow.bias = -0.0005;
scene.add(hemi, sun, sun.target);

// ---------- look presets ----------
const MODES = {
  day: { sun: [-0.5, 0.62, -0.6], sunCol: '#fff1dc', sunI: 3.4, sky: '#d9e8ff', gnd: '#a3988a', hemiI: 0.95, env: 0.45, emis: 0, exp: 0.95, bg: '#c9d0c8' },
  dusk: { sun: [-0.82, 0.3, -0.45], sunCol: '#ff9a58', sunI: 3.0, sky: '#a7a4dc', gnd: '#6e5c5a', hemiI: 0.75, env: 0.4, emis: 1.0, exp: 0.95, bg: '#c9a898' },
  night: { sun: [0.4, 0.72, -0.5], sunCol: '#8fb0ff', sunI: 0.5, sky: '#3a4f86', gnd: '#161a26', hemiI: 0.7, env: 0.1, emis: 2.4, exp: 1.0, bg: '#0d1422' },
};
const ORDER = ['day', 'dusk', 'night'];
let modeName = 'day';
const look = {
  sun: new THREE.Vector3(), sunCol: new THREE.Color(), sky: new THREE.Color(), gnd: new THREE.Color(), bg: new THREE.Color(),
  sunI: 0, hemiI: 0, env: 0, emis: 0, exp: 1,
};
const lookTo = { sun: new THREE.Vector3(), sunCol: new THREE.Color(), sky: new THREE.Color(), gnd: new THREE.Color(), bg: new THREE.Color() };
function setMode(name, instant = false) {
  modeName = name; const m = MODES[name];
  lookTo.sun.set(...m.sun).normalize(); lookTo.sunCol.set(m.sunCol); lookTo.sky.set(m.sky); lookTo.gnd.set(m.gnd); lookTo.bg.set(m.bg);
  Object.assign(lookTo, { sunI: m.sunI, hemiI: m.hemiI, env: m.env, emis: m.emis, exp: m.exp });
  document.body.dataset.mode = name === 'night' ? 'night' : 'day';
  if (instant) stepLook(1);
}
let mats = null;
function stepLook(k) {
  const before = look.sunI + look.emis + look.sun.x;
  look.sun.lerp(lookTo.sun, k).normalize();
  for (const c of ['sunCol', 'sky', 'gnd', 'bg']) look[c].lerp(lookTo[c], k);
  for (const n of ['sunI', 'hemiI', 'env', 'emis', 'exp']) look[n] += (lookTo[n] - look[n]) * k;
  sun.color.copy(look.sunCol); sun.intensity = look.sunI;
  hemi.color.copy(look.sky); hemi.groundColor.copy(look.gnd); hemi.intensity = look.hemiI;
  scene.background = look.bg; scene.environmentIntensity = look.env; renderer.toneMappingExposure = look.exp;
  if (mats) {
    mats.glass.emissiveIntensity = look.emis * 0.8; mats.office.emissiveIntensity = look.emis; mats.resi.emissiveIntensity = look.emis;
    mats.road.emissiveIntensity = look.emis * 0.035; mats.car.emissiveIntensity = look.emis * 0.25;
  }
  if (Math.abs(look.sunI + look.emis + look.sun.x - before) > 1e-4) dirty = true;
}

// ---------- camera ----------
const cam = { x: 10, z: 120, h: mobile ? 250 : 330, az: 0.6 };
let dirty = true, anim = null;
{
  const m = location.hash.match(/^#(-?[\d.]+),(-?[\d.]+),([\d.]+),(-?[\d.]+)$/);
  if (m) { cam.x = +m[1] * 100; cam.z = -m[2] * 100; cam.h = +m[3]; cam.az = (+m[4] * Math.PI) / 180; }
}
function applyCamera() {
  cam.h = clamp(cam.h, 30, 1200); cam.x = clamp(cam.x, B.minX + 20, B.maxX - 20); cam.z = clamp(cam.z, B.minZ + 20, B.maxZ - 20);
  const a = innerWidth / innerHeight, fx = Math.sin(cam.az), fz = -Math.cos(cam.az);
  camera.top = cam.h / 2; camera.bottom = -cam.h / 2; camera.right = (cam.h / 2) * a; camera.left = -camera.right;
  camera.position.set(cam.x - fx * COS * DIST, SIN * DIST, cam.z - fz * COS * DIST);
  camera.lookAt(cam.x, 0, cam.z);
  camera.updateProjectionMatrix(); camera.updateMatrixWorld();
  dirty = true;
}
const _v = new THREE.Vector3(), _d = new THREE.Vector3();
function groundAt(px, py) {
  _v.set((px / innerWidth) * 2 - 1, -(py / innerHeight) * 2 + 1, -1).unproject(camera);
  camera.getWorldDirection(_d);
  const t = -_v.y / _d.y;
  return { x: _v.x + _d.x * t, z: _v.z + _d.z * t };
}
function pan(dx, dy) {
  const u = cam.h / innerHeight, rx = Math.cos(cam.az), rz = Math.sin(cam.az), fx = Math.sin(cam.az), fz = -Math.cos(cam.az);
  cam.x += (-rx * dx + (fx * dy) / SIN) * u; cam.z += (-rz * dx + (fz * dy) / SIN) * u;
  applyCamera();
}
function around(px, py, fn) {
  const g0 = groundAt(px, py); fn(); applyCamera();
  const g1 = groundAt(px, py); cam.x += g0.x - g1.x; cam.z += g0.z - g1.z; applyCamera();
}
function flyTo(to, dur = 900) {
  const from = { ...cam }, t = { ...cam, ...to };
  let da = (t.az - from.az) % (Math.PI * 2);
  if (da > Math.PI) da -= Math.PI * 2; if (da < -Math.PI) da += Math.PI * 2;
  t.az = from.az + da;
  anim = { from, to: t, t0: performance.now(), dur };
}

// ---------- build ----------
let city, cars, trains, boats, labels = [], miniBase;
async function build() {
  const data = await fetchCity('data/city.bin', (f) => { $('#loader p').textContent = `Loading OpenStreetMap data… ${Math.round(f * 100)}%`; });
  $('#loader p').textContent = 'Building the city…';
  await new Promise((r) => setTimeout(r, 30));
  city = buildCity(data, { mobile });
  const tx = makeTextures(renderer.capabilities.getMaxAnisotropy());

  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(makeSkyScene(), 0.03).texture;
  pm.dispose();

  const std = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, ...o });
  mats = {
    glass: std({ map: tx.glass, emissiveMap: tx.glassE, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.25, metalness: 0.3 }),
    office: std({ map: tx.office, emissiveMap: tx.officeE, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.82, metalness: 0.02 }),
    resi: std({ map: tx.resi, emissiveMap: tx.resiE, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.88, metalness: 0 }),
    plain: std({ roughness: 0.85, metalness: 0 }),
    flat: std({ roughness: 0.95, metalness: 0 }),
    road: std({ map: tx.road, roughness: 0.9, metalness: 0, emissive: 0xffb060, emissiveIntensity: 0 }),
    water: new THREE.MeshStandardMaterial({ color: '#3f837d', roughness: 0.1, metalness: 0.35, flatShading: true }),
    tree: new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }),
    car: new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.1, emissive: 0xffffff, emissiveIntensity: 0 }),
  };
  const add = (geo, mat, cast, recv) => {
    const m = new THREE.Mesh(geo, mat); m.castShadow = cast; m.receiveShadow = recv; m.matrixAutoUpdate = false; scene.add(m); return m;
  };
  for (const k of ['glass', 'office', 'resi', 'plain']) for (const g of city[k].geometries()) add(g, mats[k], true, true);
  add(city.flat.geometry(), mats.flat, false, true);
  add(city.minor.geometry(), mats.flat, false, true);
  add(city.roadBuf.geometry(), mats.road, false, true);
  add(city.elevBuf.geometry(), mats.road, true, true);
  add(city.infra.geometry(), mats.plain, true, true);
  add(city.water.geometry(), mats.water, false, true);

  const gt = new THREE.CanvasTexture(city.groundCanvas); gt.colorSpace = THREE.SRGBColorSpace;
  const ground = add(new THREE.PlaneGeometry(W, H).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: gt, roughness: 1 }), false, true);
  ground.position.set((B.minX + B.maxX) / 2, 0, (B.minZ + B.maxZ) / 2); ground.updateMatrix();
  const far = add(new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#c6cdc4', roughness: 1 }), false, true);
  far.position.y = -0.08; far.updateMatrix();

  // trees
  const T = city.trees, nT = T.length / 6;
  const tg = new THREE.IcosahedronGeometry(1, 0); tg.scale(1, 0.85, 1);
  const tm = new THREE.InstancedMesh(tg, mats.tree, nT), M4 = new THREE.Matrix4(), col = new THREE.Color();
  const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3();
  for (let k = 0; k < nT; k++) {
    const sz = T[k * 6 + 2] * 1.15;
    q.setFromAxisAngle(up, k * 2.399); p.set(T[k * 6], sz * 0.8, T[k * 6 + 1]); s.set(sz, sz * (0.9 + (k % 5) * 0.06), sz);
    tm.setMatrixAt(k, M4.compose(p, q, s)); tm.setColorAt(k, col.setRGB(T[k * 6 + 3], T[k * 6 + 4], T[k * 6 + 5]));
  }
  tm.castShadow = true; tm.receiveShadow = true; tm.frustumCulled = false; scene.add(tm);

  if (city.cables.length) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(city.cables, 3));
    scene.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#e9cf7a' })));
  }

  // moving things
  const unit = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const inst = (n, mat) => { const m = new THREE.InstancedMesh(unit, mat, n); m.frustumCulled = false; m.receiveShadow = true; scene.add(m); return m; };
  const rnd = (() => { let a = 5; return () => ((a = (a * 16807) % 2147483647) / 2147483647); })();
  const CARC = ['#f4f4f2', '#f4f4f2', '#d9dadc', '#8b9096', '#2b2e33', '#b3261e', '#ff4fa3', '#f2c230', '#2f9e5b', '#3b6fb5'];
  const total = city.carPaths.reduce((a, pth) => a + pth.len, 0), nC = mobile ? 500 : 1200;
  cars = { mesh: inst(nC, mats.car), list: [] };
  for (let k = 0; k < nC; k++) {
    let r = rnd() * total, pi = 0;
    while (r > city.carPaths[pi].len && pi < city.carPaths.length - 1) { r -= city.carPaths[pi].len; pi++; }
    const pth = city.carPaths[pi], dir = rnd() < 0.5 ? 1 : -1, bus = rnd() < 0.07;
    cars.list.push({ pth, s: rnd() * pth.len, dir, off: pth.w * (rnd() < 0.5 ? 0.14 : 0.36), v: (pth.y > 1 ? 5 : 2.6) * (0.75 + rnd() * 0.5), len: bus ? 1.1 : 0.46, wd: bus ? 0.26 : 0.2, ht: bus ? 0.32 : 0.17 });
    cars.mesh.setColorAt(k, col.set(bus ? (rnd() < 0.5 ? '#e8772e' : '#3b6fb5') : CARC[(rnd() * CARC.length) | 0]));
  }
  const tl = [];
  city.btsPaths.forEach((pth) => { const n = Math.max(1, Math.round(pth.len / 160)); for (let k = 0; k < n; k++) tl.push({ pth, s: (pth.len * (k + 0.3)) / n, dir: k & 1 ? 1 : -1 }); });
  trains = { mesh: inst(tl.length * 4, mats.car), list: tl };
  for (let k = 0; k < trains.mesh.count; k++) trains.mesh.setColorAt(k, col.set(k % 4 === 0 ? '#e9ecee' : '#f6f7f5'));
  trains.mesh.castShadow = true;
  const nB = city.riverPath ? 34 : 0; boats = { mesh: inst(Math.max(1, nB), mats.car), list: [] };
  for (let k = 0; k < nB; k++) {
    const big = rnd() < 0.25;
    boats.list.push({ pth: city.riverPath, s: rnd() * city.riverPath.len, dir: rnd() < 0.5 ? 1 : -1, off: 2 + rnd() * 9, v: big ? 0.9 : 1.6 + rnd(), len: big ? 3.2 : 1.5, wd: big ? 0.7 : 0.28, ht: big ? 0.45 : 0.18 });
    boats.mesh.setColorAt(k, col.set(big ? '#f1ede2' : ['#8a5a36', '#c9a36a', '#e9e2d0', '#3b6fb5'][(rnd() * 4) | 0]));
  }

  // labels
  const host = $('#labels');
  for (const pl of PLACES) {
    const el = document.createElement('div'); el.className = `lb t${pl.t} off`; el.textContent = pl.n;
    el.onclick = () => flyTo({ x: pl.x / 10, z: pl.z / 10, h: pl.t === 1 ? 240 : 110 });
    host.appendChild(el);
    labels.push({ el, pos: new THREE.Vector3(pl.x / 10, (pl.h || 5) / 10, pl.z / 10), t: pl.t, on: false });
  }

  // minimap
  const mini = $('#mini'); mini.height = Math.round((mini.width * H) / W);
  miniBase = document.createElement('canvas'); miniBase.width = mini.width; miniBase.height = mini.height;
  city.paintMinimap(miniBase);

  const tris = ['glass', 'office', 'resi', 'plain'].reduce((a, k) => a + city[k].tris, 0);
  $('#stats').textContent = `${city.stats.buildings.toLocaleString()} buildings · ${city.stats.trees.toLocaleString()} trees · ${(tris / 1e6).toFixed(1)}M building triangles`;
}

// ---------- per-frame helpers ----------
const pos = { x: 0, z: 0, tx: 1, tz: 0 };
function onPath(pth, s) {
  const c = pth.cum; let lo = 0, hi = c.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c[m] <= s) lo = m; else hi = m; }
  const a = pth.pts[lo], b = pth.pts[hi], l = c[hi] - c[lo] || 1, t = (s - c[lo]) / l;
  pos.x = a.x + (b.x - a.x) * t; pos.z = a.z + (b.z - a.z) * t; pos.tx = (b.x - a.x) / l; pos.tz = (b.z - a.z) / l;
}
function put(arr, i, x, y, z, hx, hz, sx, sy, sz) {
  const o = i * 16;
  arr[o] = hx * sx; arr[o + 1] = 0; arr[o + 2] = hz * sx; arr[o + 3] = 0;
  arr[o + 4] = 0; arr[o + 5] = sy; arr[o + 6] = 0; arr[o + 7] = 0;
  arr[o + 8] = -hz * sz; arr[o + 9] = 0; arr[o + 10] = hx * sz; arr[o + 11] = 0;
  arr[o + 12] = x; arr[o + 13] = y; arr[o + 14] = z; arr[o + 15] = 1;
}
function moveThings(dt) {
  const show = cam.h < 620;
  cars.mesh.visible = show; boats.mesh.visible = cam.h < 900;
  if (show) {
    const arr = cars.mesh.instanceMatrix.array;
    cars.list.forEach((c, i) => {
      c.s += c.v * c.dir * dt; if (c.s > c.pth.len) c.s -= c.pth.len; if (c.s < 0) c.s += c.pth.len;
      onPath(c.pth, c.s);
      put(arr, i, pos.x + pos.tz * c.dir * c.off, c.pth.y, pos.z - pos.tx * c.dir * c.off, pos.tx, pos.tz, c.len, c.ht, c.wd);
    });
    cars.mesh.instanceMatrix.needsUpdate = true;
  }
  const ta = trains.mesh.instanceMatrix.array;
  trains.list.forEach((t, i) => {
    t.s += 7 * t.dir * dt;
    if (t.s > t.pth.len - 6) { t.s = t.pth.len - 6; t.dir = -1; } if (t.s < 6) { t.s = 6; t.dir = 1; }
    for (let k = 0; k < 4; k++) {
      onPath(t.pth, clamp(t.s + (k - 1.5) * 2.3, 0, t.pth.len));
      put(ta, i * 4 + k, pos.x + pos.tz * t.dir * 0.24, t.pth.y, pos.z - pos.tx * t.dir * 0.24, pos.tx, pos.tz, 2.15, 0.36, 0.3);
    }
  });
  trains.mesh.instanceMatrix.needsUpdate = true;
  if (boats.mesh.visible) {
    const ba = boats.mesh.instanceMatrix.array;
    boats.list.forEach((b, i) => {
      b.s += b.v * b.dir * dt; if (b.s > b.pth.len) b.s -= b.pth.len; if (b.s < 0) b.s += b.pth.len;
      onPath(b.pth, b.s);
      put(ba, i, pos.x + pos.tz * b.dir * b.off, b.pth.y, pos.z - pos.tx * b.dir * b.off, pos.tx, pos.tz, b.len, b.ht, b.wd);
    });
    boats.mesh.instanceMatrix.needsUpdate = true;
  }
}

function updateShadow() {
  const a = innerWidth / innerHeight;
  let S = Math.max(cam.h * a, cam.h / SIN) * 0.62 + 30;
  S = clamp(Math.pow(1.25, Math.ceil(Math.log(S) / Math.log(1.25))), 60, 900);
  const sc = sun.shadow.camera, texel = (2 * S) / sun.shadow.mapSize.x, g = texel * 16;
  const tx = Math.round(cam.x / g) * g, tz = Math.round(cam.z / g) * g;
  sun.target.position.set(tx, 0, tz); sun.target.updateMatrixWorld();
  sun.position.set(tx + look.sun.x * 1800, look.sun.y * 1800, tz + look.sun.z * 1800);
  if (sc.right !== S) { sc.left = -S; sc.right = S; sc.top = S; sc.bottom = -S; sc.near = 100; sc.far = 3600; sc.updateProjectionMatrix(); }
  sun.shadow.normalBias = texel * 1.2;
  renderer.shadowMap.needsUpdate = true;
}

function updateLabels() {
  const w = innerWidth, h = innerHeight;
  for (const l of labels) {
    _v.copy(l.pos).project(camera);
    const x = (_v.x * 0.5 + 0.5) * w, y = (-_v.y * 0.5 + 0.5) * h;
    const on = (l.t === 1 ? cam.h > 190 : cam.h < 400) && x > -60 && x < w + 60 && y > 40 && y < h + 20;
    if (on !== l.on) { l.on = on; l.el.classList.toggle('off', !on); }
    if (on) l.el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,${l.t === 1 ? '-50%' : '-100%'})`;
  }
}

function updateMini() {
  const mini = $('#mini'), ctx = mini.getContext('2d'), s = mini.width / W;
  ctx.drawImage(miniBase, 0, 0);
  const c = [[0, 0], [innerWidth, 0], [innerWidth, innerHeight], [0, innerHeight]].map(([x, y]) => groundAt(x, y));
  ctx.beginPath(); c.forEach((p, k) => (k ? ctx.lineTo((p.x - B.minX) * s, (p.z - B.minZ) * s) : ctx.moveTo((p.x - B.minX) * s, (p.z - B.minZ) * s)));
  ctx.closePath(); ctx.fillStyle = 'rgba(224,87,47,.18)'; ctx.fill(); ctx.strokeStyle = '#e0572f'; ctx.lineWidth = 2; ctx.stroke();
}

let hashTimer = 0;
function saveHash() {
  clearTimeout(hashTimer);
  hashTimer = setTimeout(() => {
    const deg = ((((cam.az * 180) / Math.PI) % 360) + 360) % 360;
    history.replaceState(null, '', `#${(cam.x / 100).toFixed(2)},${(-cam.z / 100).toFixed(2)},${cam.h.toFixed(0)},${deg.toFixed(0)}`);
  }, 400);
}

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (anim) {
    const t = clamp((now - anim.t0) / anim.dur, 0, 1), e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    for (const k of ['x', 'z', 'az']) cam[k] = anim.from[k] + (anim.to[k] - anim.from[k]) * e;
    cam.h = Math.exp(Math.log(anim.from.h) + (Math.log(anim.to.h) - Math.log(anim.from.h)) * e);
    if (t >= 1) anim = null;
    applyCamera();
  }
  stepLook(1 - Math.exp(-dt * 3.5));
  moveThings(dt);
  if (dirty) {
    dirty = false;
    updateShadow(); updateLabels(); updateMini(); saveHash();
    $('#needle').style.transform = `rotate(${(-cam.az * 180) / Math.PI}deg)`;
  }
  renderer.render(scene, camera);
}

// ---------- input ----------
const ptrs = new Map(); let dragMode = 'pan';
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (ptrs.size === 1) dragMode = e.button === 2 || e.shiftKey || e.ctrlKey ? 'rot' : 'pan';
  anim = null; canvas.classList.add('drag'); $('#hits').hidden = true;
});
canvas.addEventListener('pointermove', (e) => {
  const p = ptrs.get(e.pointerId); if (!p) return;
  if (ptrs.size === 1) {
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    if (dragMode === 'pan') pan(dx, dy); else around(innerWidth / 2, innerHeight / 2, () => { cam.az -= dx * 0.006; });
  } else if (ptrs.size === 2) {
    const o = [...ptrs.entries()].find(([id]) => id !== e.pointerId)[1];
    const d0 = Math.hypot(p.x - o.x, p.y - o.y), a0 = Math.atan2(p.y - o.y, p.x - o.x), m0x = (p.x + o.x) / 2, m0y = (p.y + o.y) / 2;
    const d1 = Math.hypot(e.clientX - o.x, e.clientY - o.y), a1 = Math.atan2(e.clientY - o.y, e.clientX - o.x), m1x = (e.clientX + o.x) / 2, m1y = (e.clientY + o.y) / 2;
    pan(m1x - m0x, m1y - m0y);
    let da = a1 - a0; if (da > Math.PI) da -= Math.PI * 2; if (da < -Math.PI) da += Math.PI * 2;
    around(m1x, m1y, () => { cam.h *= d0 / Math.max(1, d1); cam.az -= da; });
  }
  p.x = e.clientX; p.y = e.clientY;
});
const release = (e) => { ptrs.delete(e.pointerId); if (!ptrs.size) canvas.classList.remove('drag'); };
canvas.addEventListener('pointerup', release); canvas.addEventListener('pointercancel', release);
canvas.addEventListener('wheel', (e) => {
  e.preventDefault(); anim = null;
  around(e.clientX, e.clientY, () => { cam.h *= Math.exp(e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)); });
}, { passive: false });
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  const k = e.key.toLowerCase();
  if (k === 'arrowleft') pan(70, 0); else if (k === 'arrowright') pan(-70, 0); else if (k === 'arrowup') pan(0, 70); else if (k === 'arrowdown') pan(0, -70);
  else if (k === 'q') flyTo({ az: cam.az - Math.PI / 4 }, 500); else if (k === 'e') flyTo({ az: cam.az + Math.PI / 4 }, 500);
  else if (k === '+' || k === '=') flyTo({ h: cam.h / 1.5 }, 350); else if (k === '-') flyTo({ h: cam.h * 1.5 }, 350);
  else if (k === '/') { e.preventDefault(); $('#q').focus(); }
});
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight, false); applyCamera(); });

$('#compass').onclick = () => flyTo({ az: 0 }, 600);
$('#zin').onclick = () => flyTo({ h: cam.h / 1.6 }, 400);
$('#zout').onclick = () => flyTo({ h: cam.h * 1.6 }, 400);
$('#rot').onclick = () => flyTo({ az: cam.az + Math.PI / 4 }, 600);
$('#mode').onclick = () => setMode(ORDER[(ORDER.indexOf(modeName) + 1) % ORDER.length]);
$('#info').onclick = () => $('#about').showModal();
$('.mark').onclick = (e) => { e.preventDefault(); flyTo({ x: 10, z: 120, h: mobile ? 250 : 330, az: 0.6 }); };
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 1800); }
$('#share').onclick = async () => {
  clearTimeout(hashTimer);
  try { await navigator.clipboard.writeText(location.href); toast('Link to this view copied'); } catch { toast('Copy the address bar to share this view'); }
};

{ // minimap navigation
  const mini = $('#mini'); let down = false;
  const go = (e) => {
    const r = mini.getBoundingClientRect();
    cam.x = B.minX + ((e.clientX - r.left) / r.width) * W; cam.z = B.minZ + ((e.clientY - r.top) / r.height) * H; anim = null; applyCamera();
  };
  mini.addEventListener('pointerdown', (e) => { down = true; mini.setPointerCapture(e.pointerId); go(e); });
  mini.addEventListener('pointermove', (e) => down && go(e));
  mini.addEventListener('pointerup', () => (down = false)); mini.addEventListener('pointercancel', () => (down = false));
}

{ // search
  const q = $('#q'), hits = $('#hits'); let list = [], sel = 0;
  const pick = (pl) => { flyTo({ x: pl.x / 10, z: pl.z / 10, h: pl.t === 1 ? 240 : 110 }, 1200); hits.hidden = true; q.value = pl.n; q.blur(); };
  const draw = () => {
    hits.replaceChildren(...list.map((pl, k) => {
      const li = document.createElement('li'); if (k === sel) li.className = 'on';
      const s = document.createElement('small'); s.lang = 'th'; s.textContent = pl.th; li.append(pl.n, s);
      li.onpointerdown = (e) => { e.preventDefault(); pick(pl); };
      return li;
    }));
    hits.hidden = !list.length;
  };
  q.addEventListener('input', () => {
    const s = q.value.trim().toLowerCase(); sel = 0;
    list = s ? PLACES.filter((pl) => pl.n.toLowerCase().includes(s) || pl.th.includes(s)).sort((a, b) => a.n.toLowerCase().indexOf(s) - b.n.toLowerCase().indexOf(s)).slice(0, 7) : [];
    draw();
  });
  q.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { sel = Math.min(list.length - 1, sel + 1); draw(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); draw(); e.preventDefault(); }
    else if (e.key === 'Enter' && list[sel]) pick(list[sel]);
    else if (e.key === 'Escape') { hits.hidden = true; q.blur(); }
  });
  q.addEventListener('blur', () => setTimeout(() => (hits.hidden = true), 150));
}

// ---------- go ----------
requestAnimationFrame(() => setTimeout(async () => {
  try {
    await build(); setMode('day', true); applyCamera();
    window.tinyBangkok = { cam, flyTo, setMode, apply: applyCamera, stats: city.stats };
    requestAnimationFrame(frame);
    $('#loader').classList.add('done');
  } catch (err) {
    console.error(err);
    $('#loader p').textContent = /webgl/i.test(String(err)) ? 'This browser could not start the 3D view (WebGL is required).' : `Could not load the city: ${err.message}`;
  }
}, 30));
