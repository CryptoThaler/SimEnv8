import * as THREE from 'three';

function rng(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas(w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}

function tex(c, aniso, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Each facade comes as a tint-able colour map plus a matching map of lit windows for night.
export function makeTextures(aniso) {
  const r = rng(99);
  const out = {};

  { // curtain wall: 4 x 8 panels
    const [c, g] = canvas(256, 512), [e, eg] = canvas(256, 512);
    eg.fillStyle = '#000'; eg.fillRect(0, 0, 256, 512);
    for (let j = 0; j < 8; j++) for (let i = 0; i < 4; i++) {
      const x = i * 64, y = j * 64, l = 196 + r() * 44;
      const gr = g.createLinearGradient(0, y, 0, y + 64);
      gr.addColorStop(0, `rgb(${l + 12},${l + 14},${l + 16})`); gr.addColorStop(1, `rgb(${l - 26},${l - 20},${l - 14})`);
      g.fillStyle = gr; g.fillRect(x, y, 64, 64);
      g.fillStyle = 'rgba(40,52,60,.55)'; g.fillRect(x, y + 54, 64, 10);
      g.fillStyle = 'rgba(30,40,48,.7)'; g.fillRect(x, y, 3, 64);
      if (r() < 0.26) {
        eg.fillStyle = r() < 0.75 ? `rgba(255,222,160,${0.5 + r() * 0.5})` : `rgba(205,228,255,${0.5 + r() * 0.4})`;
        eg.fillRect(x + 4, y + 2, 59, 50);
      }
    }
    out.glass = tex(c, aniso); out.glassE = tex(e, aniso);
  }

  const grid = (draw) => {
    const [c, g] = canvas(256, 256), [e, eg] = canvas(256, 256);
    eg.fillStyle = '#000'; eg.fillRect(0, 0, 256, 256);
    g.fillStyle = '#ecebe8'; g.fillRect(0, 0, 256, 256);
    for (let k = 0; k < 2600; k++) { g.fillStyle = `rgba(0,0,0,${r() * 0.05})`; g.fillRect(r() * 256, r() * 256, 2, 2); }
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) draw(g, eg, i * 64, j * 64);
    return [tex(c, aniso), tex(e, aniso)];
  };

  [out.office, out.officeE] = grid((g, eg, x, y) => {
    g.fillStyle = '#4c6276'; g.fillRect(x + 9, y + 12, 46, 34);
    g.fillStyle = '#7f98ab'; g.fillRect(x + 9, y + 12, 46, 7);
    g.fillStyle = '#2f3f4d'; g.fillRect(x + 31, y + 12, 2, 34);
    g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect(x, y + 58, 64, 3);
    g.fillStyle = 'rgba(255,255,255,.5)'; g.fillRect(x, y + 61, 64, 3);
    if (r() < 0.38) { eg.fillStyle = `rgba(255,${205 + r() * 40},${130 + r() * 60},${0.55 + r() * 0.45})`; eg.fillRect(x + 9, y + 12, 46, 34); }
  });

  [out.resi, out.resiE] = grid((g, eg, x, y) => {
    g.fillStyle = '#51606c'; g.fillRect(x + 12, y + 8, 26, 34);
    g.fillStyle = '#8496a3'; g.fillRect(x + 12, y + 8, 26, 5);
    g.fillStyle = '#d9d7d1'; g.fillRect(x + 44, y + 28, 12, 10);
    g.fillStyle = 'rgba(0,0,0,.26)'; g.fillRect(x, y + 44, 64, 4);
    g.fillStyle = 'rgba(0,0,0,.1)'; g.fillRect(x, y + 48, 64, 12);
    g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(x + 62, y, 2, 64);
    if (r() < 0.42) { eg.fillStyle = `rgba(255,${200 + r() * 45},${120 + r() * 70},${0.55 + r() * 0.45})`; eg.fillRect(x + 12, y + 8, 26, 34); }
  });

  { // road: u across the carriageway, v along it
    const [c, g] = canvas(128, 256);
    g.fillStyle = '#44474d'; g.fillRect(0, 0, 128, 256);
    for (let k = 0; k < 3000; k++) { g.fillStyle = `rgba(${r() < 0.5 ? 255 : 0},${r() < 0.5 ? 255 : 0},${r() < 0.5 ? 255 : 0},${r() * 0.05})`; g.fillRect(r() * 128, r() * 256, 2, 3); }
    g.fillStyle = '#b9b4a6'; g.fillRect(0, 0, 7, 256); g.fillRect(121, 0, 7, 256);
    g.fillStyle = '#e8c648'; g.fillRect(61, 0, 2, 256); g.fillRect(65, 0, 2, 256);
    g.fillStyle = '#e9e7e0';
    for (const x of [34, 92]) { g.fillRect(x, 0, 2, 70); g.fillRect(x, 128, 2, 70); }
    out.road = tex(c, aniso);
  }
  return out;
}

// small gradient sky used only as a reflection environment
export function makeSkyScene() {
  const scene = new THREE.Scene();
  const geo = new THREE.SphereGeometry(50, 32, 16);
  const col = [], top = new THREE.Color('#7fb2e8'), hor = new THREE.Color('#f3efe6'), gnd = new THREE.Color('#8f8a7c'), c = new THREE.Color();
  const p = geo.attributes.position;
  for (let k = 0; k < p.count; k++) {
    const y = p.getY(k) / 50;
    if (y >= 0) c.copy(hor).lerp(top, Math.pow(y, 0.55)); else c.copy(hor).lerp(gnd, Math.min(1, -y * 4));
    col.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  scene.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const sun = new THREE.Mesh(new THREE.SphereGeometry(7, 16, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 5.4, 4.4) }));
  sun.position.set(-30, 34, 14); scene.add(sun);
  return scene;
}
