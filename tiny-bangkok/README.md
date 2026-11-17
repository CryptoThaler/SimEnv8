# Tiny Bangkok

A miniature, stylised 3D model of central Bangkok in the browser: pan, zoom, rotate, search landmarks, and switch between day, dusk and night.

It is a toy, not a survey. Rivers, canals, parks, main roads, BTS lines and landmarks are placed by hand (approximately); side streets and ordinary buildings are generated procedurally from a fixed seed, so every visitor sees the same city.

## Run locally

Any static file server works (ES modules need http, not `file://`):

```sh
cd tiny-bangkok
python3 -m http.server 8000
# open http://localhost:8000
```

## Deploy to Cloudflare Pages

No build step: the folder is the site. three.js is vendored in `vendor/`, so nothing loads from a CDN.

- **Dashboard:** Workers & Pages → Create → Pages → connect this repo. Build command: *(none)*. Build output directory: `tiny-bangkok`.
- **CLI:** `npx wrangler pages deploy tiny-bangkok --project-name tiny-bangkok`

`_headers` sets long caching for the vendored library.

## Files

| Path | Purpose |
| --- | --- |
| `index.html`, `style.css` | Page, UI chrome, tilt-shift bands |
| `js/data.js` | Hand-placed geography (km from Siam) |
| `js/city.js` | Procedural city generator → merged geometry |
| `js/geom.js` | Geometry builders and spatial chunks |
| `js/textures.js` | Canvas-drawn facade, window-light and road textures |
| `js/main.js` | Renderer, lighting modes, camera, input, labels, minimap, search |
| `vendor/` | three.js r170 (MIT) |

## Controls

Drag to pan · scroll or pinch to zoom · right-drag, shift-drag or two-finger twist to rotate · Q/E rotate · arrows pan · `/` search. The URL hash stores the view, so links are shareable.
