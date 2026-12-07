#!/usr/bin/env python3
"""Extract central Bangkok from an OpenStreetMap PBF into tiny-bangkok/data/city.bin.

Usage:  python3 tools/extract_osm.py Bangkok.osm.pbf data/city.bin

Data: (c) OpenStreetMap contributors, ODbL 1.0. https://www.openstreetmap.org/copyright
Source used for the published file: https://download.bbbike.org/osm/bbbike/Bangkok/

Coordinates are local metres from Siam (east = +x, south = +z), stored as int16 half-metres.

File layout: "TBK1" | uint32 header length | JSON header | pad to 4 | sections.
The header lists each section's name, dtype, offset and length.
"""
import json, math, re, struct, sys, zlib
import numpy as np
import osmium
from shapely import wkb, affinity
from shapely.geometry import box, Polygon, MultiPolygon, LineString, MultiLineString, GeometryCollection
from shapely.ops import unary_union
from shapely.strtree import STRtree

LAT0, LON0 = 13.7456, 100.5340           # Siam
KX = 111320.0 * math.cos(math.radians(LAT0))
KY = 110574.0
XMIN, XMAX, ZMIN, ZMAX = -7000, 7000, -5000, 4500   # metres (north is -z)
CLIP = box(XMIN, ZMIN, XMAX, ZMAX)
Q = 2.0                                   # quantisation: 1 unit = 0.5 m

wkbf = osmium.geom.WKBFactory()


def proj(g):
    return affinity.affine_transform(g, [KX, 0, 0, -KY, -LON0 * KX, LAT0 * KY])


def num(v):
    if v is None:
        return None
    m = re.match(r'\s*([0-9]+(?:[.,][0-9]+)?)', v)
    return float(m.group(1).replace(',', '.')) if m else None


# building kind codes, read by js/osm.js
K_GENERIC, K_HOUSE, K_RESI, K_COMM, K_OFFICE, K_INDUS, K_TEMPLE, K_CIVIC, K_ROOF, K_PART = range(10)

def building_kind(t):
    b = t.get('building', t.get('building:part', 'yes'))
    if t.get('amenity') == 'place_of_worship' or b in ('temple', 'church', 'mosque', 'shrine', 'monastery', 'cathedral', 'chapel'):
        return K_TEMPLE
    if b in ('house', 'detached', 'terrace', 'semidetached_house', 'bungalow', 'hut', 'shed', 'garage', 'garages'):
        return K_HOUSE
    if b in ('apartments', 'residential', 'dormitory', 'hotel', 'condominium'):
        return K_RESI
    if b in ('commercial', 'retail', 'shop', 'mall', 'supermarket', 'kiosk', 'market'):
        return K_COMM
    if b in ('office',):
        return K_OFFICE
    if b in ('industrial', 'warehouse', 'factory', 'manufacture', 'storage_tank', 'hangar', 'service'):
        return K_INDUS
    if b in ('school', 'university', 'college', 'hospital', 'government', 'public', 'civic', 'train_station',
             'transportation', 'palace', 'museum', 'stadium', 'grandstand', 'sports_hall', 'pavilion'):
        return K_CIVIC
    if b in ('roof', 'carport', 'canopy'):
        return K_ROOF
    return K_GENERIC


WATER_AREA = lambda t: t.get('natural') == 'water' or t.get('waterway') in ('riverbank', 'dock', 'canal') or t.get('landuse') in ('reservoir', 'basin')
GREEN = {
    'leisure': {'park': 1, 'garden': 1, 'golf_course': 2, 'pitch': 3, 'stadium': 0, 'track': 4, 'nature_reserve': 2, 'playground': 1},
    'landuse': {'grass': 1, 'forest': 2, 'recreation_ground': 1, 'cemetery': 1, 'meadow': 2, 'orchard': 5, 'farmland': 5,
                'village_green': 1, 'plant_nursery': 5, 'allotments': 5},
    'natural': {'wood': 2, 'scrub': 2, 'grassland': 2, 'wetland': 2},
}
# landuse tint for the ground texture
LANDUSE = {'residential': 1, 'commercial': 2, 'retail': 2, 'industrial': 3, 'railway': 3, 'port': 3, 'military': 4,
           'education': 4, 'religious': 5, 'construction': 6, 'brownfield': 6}

ROAD = {'motorway': 0, 'trunk': 1, 'primary': 2, 'secondary': 3, 'tertiary': 4, 'motorway_link': 5, 'trunk_link': 5,
        'primary_link': 5, 'secondary_link': 5, 'tertiary_link': 5, 'unclassified': 6, 'residential': 6,
        'living_street': 7, 'service': 7, 'pedestrian': 8, 'footway': 9, 'path': 9, 'cycleway': 9, 'steps': 9}
RAIL = {'rail': 0, 'light_rail': 1, 'subway': 2, 'monorail': 3, 'narrow_gauge': 0}


class Handler(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.buildings, self.water, self.green, self.landuse = [], [], [], []
        self.roads, self.rails, self.waterways, self.trees, self.names = [], [], [], [], []
        self.rivers = []
        self.bad = 0

    def node(self, n):
        t = n.tags
        if not n.location.valid():
            return
        lon, lat = n.location.lon, n.location.lat
        x, z = (lon - LON0) * KX, -(lat - LAT0) * KY
        if not (XMIN < x < XMAX and ZMIN < z < ZMAX):
            return
        if t.get('natural') == 'tree':
            self.trees.append((x, z))
        if 'name:en' in t or 'name' in t:
            kind = t.get('place') or t.get('tourism') or t.get('railway') or t.get('public_transport') or t.get('amenity')
            if kind:
                self.names.append({'n': t.get('name:en') or t.get('name'), 'th': t.get('name', ''), 'x': round(x), 'z': round(z), 'k': kind})

    def way(self, w):
        t = w.tags
        hw, rw, ww = t.get('highway'), t.get('railway'), t.get('waterway')
        if hw not in ROAD and rw not in RAIL and ww not in ('river', 'canal', 'stream', 'drain', 'ditch'):
            return
        if t.get('area') == 'yes':
            return
        try:
            g = proj(wkb.loads(wkbf.create_linestring(w), hex=True))
        except Exception:
            self.bad += 1
            return
        if not g.intersects(CLIP):
            return
        g = g.intersection(CLIP)
        layer = int(num(t.get('layer')) or 0) if (t.get('layer') or '0').lstrip('-').replace('.', '').isdigit() else 0
        if (t.get('layer') or '').startswith('-'):
            layer = -abs(layer)
        bridge = t.get('bridge') not in (None, 'no')
        tunnel = t.get('tunnel') not in (None, 'no') or t.get('location') == 'underground'
        if hw in ROAD:
            if tunnel:
                return
            self.roads.append((g, ROAD[hw], bridge, layer))
        elif rw in RAIL:
            if tunnel or t.get('usage') == 'industrial' and False:
                return
            self.rails.append((g, RAIL[rw], bridge or rw in ('light_rail', 'monorail'), layer))
        else:
            if tunnel:
                return
            w_m = num(t.get('width')) or {'river': 60, 'canal': 12, 'stream': 5, 'drain': 3, 'ditch': 2}[ww]
            self.waterways.append((g, min(w_m, 400)))
            if ww == 'river':
                self.rivers.append(g)

    def area(self, a):
        t = a.tags
        bld = 'building' in t and t.get('building') != 'no'
        part = 'building:part' in t and t.get('building:part') != 'no'
        water = WATER_AREA(t)
        green = next((GREEN[k][t[k]] for k in GREEN if t.get(k) in GREEN[k]), None)
        lu = LANDUSE.get(t.get('landuse')) or (4 if t.get('amenity') in ('school', 'university', 'hospital', 'college') else None)
        named = t.get('name') and (bld or green is not None or t.get('tourism') or t.get('historic')
                                   or t.get('amenity') in ('place_of_worship', 'university') or t.get('leisure') or t.get('place'))
        if not (bld or part or water or green is not None or lu or named):
            return
        try:
            g = proj(wkb.loads(wkbf.create_multipolygon(a), hex=True))
        except Exception:
            self.bad += 1
            return
        if not g.intersects(CLIP):
            return
        if not g.within(CLIP):
            g = g.intersection(CLIP)
        if g.is_empty:
            return
        if named:
            c = g.representative_point()
            self.names.append({'n': t.get('name:en') or t.get('name'), 'th': t.get('name', ''), 'x': round(c.x), 'z': round(c.y),
                               'k': t.get('tourism') or t.get('historic') or t.get('amenity') or t.get('leisure') or t.get('place')
                               or ('building' if bld else 'area'), 'a': round(g.area)})
        if bld or part:
            h = num(t.get('height'))
            lv = num(t.get('building:levels'))
            mh = num(t.get('min_height'))
            ml = num(t.get('building:min_level'))
            kind = K_PART if part and not bld else building_kind(t)
            self.buildings.append({'g': g, 'h': h, 'lv': lv, 'mh': mh if mh is not None else (ml * 3.2 if ml else 0),
                                   'kind': building_kind(t) if part else kind, 'part': part and not bld,
                                   'name': t.get('name:en') or t.get('name')})
        elif water:
            self.water.append(g)
        elif green is not None:
            self.green.append((g, green))
        elif lu:
            self.landuse.append((g, lu))


def polys(g):
    if isinstance(g, Polygon):
        return [g]
    if isinstance(g, (MultiPolygon, GeometryCollection)):
        return [p for q in g.geoms for p in polys(q)]
    return []


def lines(g):
    if isinstance(g, LineString):
        return [g]
    if isinstance(g, (MultiLineString, GeometryCollection)):
        return [p for q in g.geoms for p in lines(q)]
    return []


def qring(coords, closed=True):
    a = np.round(np.asarray(coords)[:, :2] * Q).astype(np.int32)
    if closed and len(a) > 1 and (a[0] == a[-1]).all():
        a = a[:-1]
    keep = np.ones(len(a), bool)
    keep[1:] = (a[1:] != a[:-1]).any(1)
    return a[keep]


class PolyPack:
    """rings of polygons; each polygon = outer + holes"""
    def __init__(self):
        self.v, self.ring, self.poly = [], [], []
        self.n = 0
    def add(self, p, tol):
        p = p.simplify(tol, preserve_topology=True)
        if p.is_empty or not isinstance(p, Polygon):
            return False
        rings = [p.exterior] + list(p.interiors)
        qs = [qring(r.coords) for r in rings]
        if len(qs[0]) < 3:
            return False
        self.poly.append(len(self.ring))
        for q in qs:
            if len(q) < 3:
                continue
            self.ring.append(self.n)
            self.v.append(q)
            self.n += len(q)
        return True
    def arrays(self, prefix):
        v = np.concatenate(self.v) if self.v else np.zeros((0, 2), np.int32)
        return {f'{prefix}V': v.astype(np.int16).ravel(),
                f'{prefix}R': np.array(self.ring + [self.n], np.uint32),
                f'{prefix}P': np.array(self.poly + [len(self.ring)], np.uint32)}


class LinePack:
    def __init__(self):
        self.v, self.start, self.n = [], [], 0
    def add(self, ls, tol):
        ls = ls.simplify(tol)
        q = qring(ls.coords, closed=False)
        if len(q) < 2:
            return False
        self.start.append(self.n); self.v.append(q); self.n += len(q)
        return True
    def arrays(self, prefix):
        v = np.concatenate(self.v) if self.v else np.zeros((0, 2), np.int32)
        return {f'{prefix}V': v.astype(np.int16).ravel(), f'{prefix}S': np.array(self.start + [self.n], np.uint32)}


def main(src, out):
    h = Handler()
    h.apply_file(src, locations=True, idx='flex_mem')
    print(f'read: {len(h.buildings)} buildings, {len(h.roads)} roads, {len(h.rails)} rails, {len(h.water)} water, '
          f'{len(h.waterways)} waterways, {len(h.green)} green, {len(h.landuse)} landuse, {len(h.trees)} trees, '
          f'{len(h.names)} names, {h.bad} bad geometries', file=sys.stderr)

    # ---- buildings: drop outlines that are replaced by building:parts ----
    parts = [b for b in h.buildings if b['part']]
    tree = STRtree([b['g'] for b in parts]) if parts else None
    rng = np.random.default_rng(1117)
    out_b = []
    for b in h.buildings:
        if not b['part'] and tree is not None:
            cand = tree.query(b['g'], predicate='intersects')
            cover = sum(parts[i]['g'].intersection(b['g']).area for i in cand) if len(cand) else 0
            if cover > 0.5 * b['g'].area:
                continue
        out_b.append(b)

    bp = PolyPack()
    heights, minh, kinds, src_h = [], [], [], []
    for b in out_b:
        for p in polys(b['g']):
            if p.area < 10:
                continue
            if b['h']:
                hh, sh = b['h'], 2
            elif b['lv']:
                hh, sh = b['lv'] * 3.3 + 0.6, 1
            else:
                k = b['kind']
                base = {K_HOUSE: 7, K_RESI: 14, K_COMM: 10, K_OFFICE: 22, K_INDUS: 8, K_TEMPLE: 11,
                        K_CIVIC: 12, K_ROOF: 4}.get(k, 8)
                hh, sh = base * (0.75 + 0.5 * rng.random()), 0
                if p.area < 60:
                    hh = min(hh, 7)
            hh = max(2.5, min(hh, 400))
            mh = min(b['mh'] or 0, hh - 1)
            if b['kind'] == K_ROOF and not b['mh']:
                mh = max(0, hh - 0.6)
            if bp.add(p, 0.35):
                heights.append(round(hh * 10)); minh.append(round(mh * 10)); kinds.append(b['kind']); src_h.append(sh)

    # ---- areas ----
    def union_polys(gs):
        u = unary_union(gs) if gs else GeometryCollection()
        return polys(u)

    wp = PolyPack()
    water_all = union_polys(h.water + [l.buffer(w / 2, cap_style='flat') for g, w in h.waterways for l in lines(g)])
    for p in water_all:
        if p.area > 20:
            wp.add(p, 1.0)

    gp = PolyPack(); gk = []
    for kind in sorted({k for _, k in h.green}):
        for p in union_polys([g for g, k in h.green if k == kind]):
            if p.area > 40 and gp.add(p, 1.0):
                gk.append(kind)

    lp = PolyPack(); lk = []
    for kind in sorted({k for _, k in h.landuse}):
        for p in union_polys([g for g, k in h.landuse if k == kind]):
            if p.area > 400 and lp.add(p, 2.0):
                lk.append(kind)

    rp = LinePack(); rc, rf = [], []
    for g, cls, bridge, layer in h.roads:
        for l in lines(g):
            if l.length > 1 and rp.add(l, 0.6):
                rc.append(cls); rf.append((1 if bridge else 0) | (max(0, min(layer, 5)) << 1))

    tp = LinePack(); tc, tf = [], []
    for g, cls, elev, layer in h.rails:
        for l in lines(g):
            if l.length > 1 and tp.add(l, 0.6):
                tc.append(cls); tf.append((1 if elev else 0) | (max(0, min(layer, 5)) << 1))

    vp = LinePack()
    for g in h.rivers:
        for l in lines(g):
            if l.length > 300:
                vp.add(l, 2.0)

    trees = np.round(np.array(h.trees or [(0, 0)]) * Q).astype(np.int16).ravel()

    sec = {}
    sec.update(bp.arrays('b'))
    sec['bH'] = np.array(heights, np.uint16); sec['bM'] = np.array(minh, np.uint16)
    sec['bK'] = np.array(kinds, np.uint8); sec['bS'] = np.array(src_h, np.uint8)
    sec.update(wp.arrays('w'))
    sec.update(gp.arrays('g')); sec['gK'] = np.array(gk, np.uint8)
    sec.update(lp.arrays('l')); sec['lK'] = np.array(lk, np.uint8)
    sec.update(rp.arrays('r')); sec['rC'] = np.array(rc, np.uint8); sec['rF'] = np.array(rf, np.uint8)
    sec.update(tp.arrays('t')); sec['tC'] = np.array(tc, np.uint8); sec['tF'] = np.array(tf, np.uint8)
    sec.update(vp.arrays('v'))
    sec['tree'] = trees

    header = {'v': 1, 'q': Q, 'origin': [LAT0, LON0], 'bounds': [XMIN, XMAX, ZMIN, ZMAX],
              'source': 'OpenStreetMap contributors (ODbL), BBBike extract', 'sections': []}
    body, off = [], 0
    for name, arr in sec.items():
        arr = np.ascontiguousarray(arr)
        b = arr.tobytes()
        pad = (-len(b)) % 4
        header['sections'].append({'n': name, 't': arr.dtype.name, 'o': off, 'c': int(arr.size)})
        body.append(b + b'\0' * pad); off += len(b) + pad
    hj = json.dumps(header, separators=(',', ':')).encode()
    hj += b' ' * ((-len(hj) - 8) % 4)
    with open(out, 'wb') as f:
        f.write(b'TBK1' + struct.pack('<I', len(hj)) + hj + b''.join(body))
    total = 8 + len(hj) + off
    gz = len(zlib.compress(open(out, 'rb').read(), 9))
    print(f'wrote {out}: {total/1e6:.2f} MB ({gz/1e6:.2f} MB gzip) | buildings {len(heights)} '
          f'(tagged height {src_h.count(2)}, levels {src_h.count(1)}, estimated {src_h.count(0)}) | '
          f'roads {len(rc)} | rails {len(tc)} | water {len(wp.poly)} | green {len(gk)} | landuse {len(lk)}', file=sys.stderr)

    # names for search, written next to the binary
    with open(out.rsplit('.', 1)[0] + '-names.json', 'w') as f:
        json.dump(h.names, f, ensure_ascii=False, separators=(',', ':'))


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
