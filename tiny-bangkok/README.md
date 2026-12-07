# Tiny Bangkok

A miniature 3D model of central Bangkok in the browser, built from real OpenStreetMap data: pan, zoom, rotate, search landmarks, and switch between day, dusk and night.

It covers 14 × 9.5 km around Siam at true scale: 117,437 building footprints, every mapped road, rail line, canal and park. Heights come from OSM `height` or `building:levels` where mappers recorded them (about 16% of buildings); the rest are estimated from building type, so most low-rise heights are approximate. Colours, windows, roofs and trees are stylised.

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the Open Database License (ODbL). The credit is shown on the page and must stay there.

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
| `data/city.bin` | Packed OSM data: buildings, roads, rails, water, green, land use, trees (5.2 MB, 3.1 MB gzipped) |
| `js/osm.js` | Loads `city.bin` and builds merged, textured geometry |
| `js/places.js` | Labels and search targets, positioned from named OSM features |
| `tools/extract_osm.py` | Builds `data/city.bin` from an OSM PBF extract |
| `js/textures.js` | Canvas-drawn facade, window-light and road textures |
| `js/main.js` | Renderer, lighting modes, camera, input, labels, minimap, search |
| `vendor/` | three.js r170 (MIT) |

## Refreshing the map data

```sh
pip install osmium shapely numpy
curl -O https://download.bbbike.org/osm/bbbike/Bangkok/Bangkok.osm.pbf
python3 tools/extract_osm.py Bangkok.osm.pbf data/city.bin
```

The current file was built from the BBBike Bangkok extract of 5 Dec 2026 (md5 `71a580a03b047e4b7e12a3409e1dba45`). The window and origin are set at the top of the script; if you change the bounds, change `B` in `js/main.js` to match.

## Controls

Drag to pan · scroll or pinch to zoom · right-drag, shift-drag or two-finger twist to rotate · Q/E rotate · arrows pan · `/` search. The URL hash stores the view, so links are shareable.
