"""Packs the whole Earth into public/data/world.bin.

Usage: python3 tools/build_world.py <raw-data-folder> public/data/world.bin
See tools/README.md for where each raw file comes from.

Everything is measured at real-world scale here; the game shrinks distances by
SCALE when it loads the data. Airports keep their real size.
"""
import csv, gzip, json, math, re, struct, sys
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage
from scipy.cluster.vq import kmeans2

Image.MAX_IMAGE_PIXELS = None
RAW, OUT = sys.argv[1], sys.argv[2]
W, H = 5400, 2700              # 1/15 degree cells
CH = 300                       # chunk = 20 degrees
SCALE = 15.0
R = 6371000.0 / SCALE          # radius of the shrunken Earth, metres
SDF_STEP = 15                  # SDF units per cell

def load(name):
    return json.load(open(f"{RAW}/{name}.geojson", encoding="utf8"))["features"]

def polys(geom):
    if geom is None: return []
    return [geom["coordinates"]] if geom["type"] == "Polygon" else geom["coordinates"]

# ---------------------------------------------------------------- elevation
def elevation():
    n = 32 * 256
    merc = np.zeros((n, n), np.float32)
    for x in range(32):
        for y in range(32):
            a = np.asarray(Image.open(f"{RAW}/t5/{x}_{y}.png").convert("RGB")).astype(np.float32)
            merc[y*256:y*256+256, x*256:x*256+256] = a[..., 0]*256 + a[..., 1] + a[..., 2]/256 - 32768
    lat = np.radians(90 - (np.arange(H) + .5) * 180 / H)
    lat = np.clip(lat, -math.radians(85.0), math.radians(85.0))
    my = (1 - np.arcsinh(np.tan(lat)) / math.pi) / 2 * n - .5
    mx = (np.arange(W) + .5) / W * n - .5
    yy, xx = np.meshgrid(my, mx, indexing="ij")
    return ndimage.map_coordinates(merc, [yy, xx], order=1, mode="nearest")

# ---------------------------------------------------------------- rasters
def raster(features, w, h, value=lambda i, f: 1, img=None, mode="L"):
    img = img or Image.new(mode, (w, h), 0)
    d = ImageDraw.Draw(img)
    for i, f in enumerate(features):
        v = value(i, f)
        if v is None: continue
        for poly in polys(f["geometry"]):
            ring = [((p[0] + 180) / 360 * w, (90 - p[1]) / 180 * h) for p in poly[0]]
            d.polygon(ring, fill=v)
    return img

def land_mask():
    w, h = W * 2, H * 2
    img = raster(load("ne_10m_land"), w, h)
    # interior rings (the Caspian Sea is one)
    d = ImageDraw.Draw(img)
    for f in load("ne_10m_land"):
        for poly in polys(f["geometry"]):
            for hole in poly[1:]:
                d.polygon([((p[0] + 180) / 360 * w, (90 - p[1]) / 180 * h) for p in hole], fill=0)
    return np.asarray(img) > 0

print("elevation"); elev = elevation()
print("land"); land2 = land_mask()

print("lakes")
lake_features = [f for f in load("ne_10m_lakes") if f["properties"]["scalerank"] <= 7 and f["properties"]["name"] != "Caspian Sea"]
lake_id = np.asarray(raster(lake_features, W * 2, H * 2, lambda i, f: i + 1, mode="I"))
lake_level = [0.0]
for f in lake_features:
    zs = []
    for poly in polys(f["geometry"]):
        for p in poly[0]:
            zs.append(elev[min(H-1, int((90-p[1])/180*H)), min(W-1, int((p[0]+180)/360*W))])
    lake_level.append(max(1.0, float(np.percentile(zs, 25)) if zs else 1.0))
lake_level = np.array(lake_level, np.float32)
islands = np.zeros_like(land2)
img = Image.fromarray(np.zeros((H*2, W*2), np.uint8)); d = ImageDraw.Draw(img)
for f in lake_features:
    for poly in polys(f["geometry"]):
        for hole in poly[1:]:
            d.polygon([((p[0]+180)/360*W*2, (90-p[1])/180*H*2) for p in hole], fill=1)
is_lake = (lake_id > 0) & (np.asarray(img) == 0) & land2
dry = land2 & ~is_lake

print("distance to coast")
pad = 40
def signed(mask):
    m = np.pad(mask, ((pad, pad), (pad, pad)), mode="wrap")
    m[:pad] = m[pad]; m[-pad:] = m[-pad-1]
    din = ndimage.distance_transform_edt(m); dout = ndimage.distance_transform_edt(~m)
    return ((din - dout) - np.sign(din - dout) * .5)[pad:-pad, pad:-pad]
sd = signed(dry).reshape(H, 2, W, 2).mean((1, 3)) / 2       # in cells, + on land
sdf = np.clip(np.round(128 + sd * SDF_STEP), 1, 255).astype(np.uint8)

level = np.where(is_lake, lake_level[lake_id], 0).reshape(H, 2, W, 2).max((1, 3))
near_lake = ndimage.maximum_filter(level, 3)
hreal = np.where(sd > 0, np.maximum(elev, 1), 0)
hreal = np.where((sd > 0) & (near_lake > 0), np.maximum(hreal, near_lake + 4), hreal)
hreal = np.where((sd <= 0) & (near_lake > 0), near_lake, hreal)
hq = np.clip(np.round(np.sqrt(np.maximum(hreal, 0)) * 2.7), 0, 255).astype(np.uint8)

# ---------------------------------------------------------------- colours
print("colours")
W2, H2 = W // 2, H // 2
def bm(n): return np.asarray(Image.open(f"{RAW}/{n}.jpg").convert("RGB").resize((W2, H2), Image.BOX)).astype(np.float32)
jul, jan = bm("bm07"), bm("bm01")
lat2 = (90 - (np.arange(H2) + .5) * 180 / H2)[:, None, None]
# summer in both hemispheres, so farmland and forests stay green
wj = np.clip((lat2 + 25) / 50, 0, 1)
col = jul * wj + jan * (1 - wj)
col = np.stack([ndimage.median_filter(col[..., i], 3) for i in range(3)], -1)
land_small = ndimage.maximum_filter(sd.reshape(H2, 2, W2, 2).mean((1, 3)), 3) > 0
# fill sea pixels with the nearest land colour so shorelines don't go blue
solid = (sd.reshape(H2, 2, W2, 2).mean((1, 3)) > .4) & ~((col[..., 2] > col[..., 0] * 1.25) & (col.sum(-1) < 160))
idx = ndimage.distance_transform_edt(~solid, return_distances=False, return_indices=True)
col = col[idx[0], idx[1]]
sample = col[solid][::7]
rng = np.random.default_rng(4)
K = 40
cent, _ = kmeans2(sample[rng.choice(len(sample), 60000)], K, seed=4, minit="++", iter=25)
order = np.argsort(cent.sum(1)); cent = cent[order]
pal = np.zeros((H2, W2), np.uint8)
for y in range(0, H2, 90):
    blk = col[y:y+90]
    pal[y:y+90] = ((blk[:, :, None, :] - cent[None, None]) ** 2).sum(-1).argmin(-1)
pal = np.where(land_small, ndimage.median_filter(pal, 3), 0).astype(np.uint8)

# ---------------------------------------------------------------- countries
print("countries")
W4, H4 = W // 4, H // 4
cf = load("ne_10m_admin_0_countries_ind")
countries = [dict(name="International waters", iso="", cont="")]
def add(i, f):
    p = f["properties"]
    iso = p["ISO_A2_EH"] if p.get("ISO_A2_EH", "-99") != "-99" else (p["ISO_A2"] if p["ISO_A2"] != "-99" else "")
    countries.append(dict(name=p["NAME_LONG"] if "NAME_LONG" in p else p["NAME"], iso=iso, cont=p.get("CONTINENT", ""), sub=p.get("SUBREGION", "")))
    return len(countries) - 1
cid = np.asarray(raster(cf, W4, H4, add)).astype(np.uint8)
assert len(countries) < 256, len(countries)
# grow countries a little over the sea so coastal airports still know where they are
gi = ndimage.distance_transform_edt(cid == 0, return_distances=True, return_indices=True)
cid = np.where((cid == 0) & (gi[0] < 3), cid[gi[1][0], gi[1][1]], cid).astype(np.uint8)

def simplify(pts, tol):
    pts = np.asarray(pts, float)
    keep = np.zeros(len(pts), bool); keep[[0, -1]] = True
    st = [(0, len(pts) - 1)]
    while st:
        a, b = st.pop()
        if b - a < 2: continue
        s, e = pts[a], pts[b]; seg = e - s; L = math.hypot(*seg)
        q = pts[a+1:b] - s
        dist = np.hypot(q[:, 0], q[:, 1]) if L < 1e-9 else np.abs(q[:, 0]*seg[1] - q[:, 1]*seg[0]) / L
        k = int(dist.argmax())
        if dist[k] > tol: keep[a+1+k] = True; st += [(a, a+1+k), (a+1+k, b)]
    return pts[keep]

def pack_lines(lines):
    """uint16 count, then int16 lon/lat pairs in 1/180 degree steps"""
    out = [struct.pack("<I", len(lines))]
    for extra, pts in lines:
        q = np.clip(np.round(np.asarray(pts) * 180), -32767, 32767).astype("<i2")
        out.append(struct.pack("<HH", len(q), extra)); out.append(q.tobytes())
    return b"".join(out)

borders = []
for f in cf:
    for poly in polys(f["geometry"]):
        r = np.asarray(poly[0], float)
        if (np.ptp(r[:, 0]) + np.ptp(r[:, 1])) < 1.0: continue
        s = simplify(r, .08)
        if len(s) > 3: borders.append((0, s))
rivers = []
for f in load("ne_50m_rivers_lake_centerlines"):
    g = f["geometry"]; p = f["properties"]
    if g is None or "Lake" in p["featurecla"]: continue
    for ln in ([g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]):
        s = simplify([c[:2] for c in ln], .012)
        if len(s) > 1: rivers.append((int(p["scalerank"]), s))
print("  border lines", len(borders), "river lines", len(rivers))

# ---------------------------------------------------------------- airports
print("airports")
cos = lambda la: max(.05, math.cos(math.radians(la)))
rows = list(csv.DictReader(open(f"{RAW}/airports.csv", encoding="utf8")))
rw = {}
for r in csv.DictReader(open(f"{RAW}/runways.csv", encoding="utf8")):
    if r["closed"] != "1": rw.setdefault(r["airport_ident"], []).append(r)
rank = {}
for f in load("ne_10m_airports"):
    p = f["properties"]
    if p["iata_code"]: rank[p["iata_code"]] = p["scalerank"]
hubs = """DEL BOM BLR MAA HYD CCU COK AMD GOI PNQ JAI LKO GAU TRV IXC SXR IXL ATQ VNS PAT BBI NAG IDR IXZ UDR JDH IXB DED LHR CDG FRA AMS MAD FCO IST SVO DXB DOH AUH
JFK LAX ORD ATL DFW DEN SFO SEA MIA BOS IAD YYZ YVR YUL MEX GRU GIG EZE SCL BOG LIM HND ICN PEK PVG CAN HKG TPE SIN KUL BKK CGK MNL SYD MEL BNE PER AKL
JNB CPT CAI NBO ADD LOS CMN CMB KTM DAC ISB KHI LHE KBL THR RUH JED ZRH VIE MUC CPH OSL ARN HEL DUB LIS ATH BRU WAW PRG BUD HNL KEF LAS PHX MSP ANC SGN HAN PBH MLE LUA GIB NCE INN GVA""".split()

def num(s):
    try: return float(s)
    except ValueError: return None

apts = []
for a in rows:
    if a["type"] not in ("large_airport", "medium_airport") and a["iata_code"] not in hubs: continue
    if a["type"] == "medium_airport" and a["scheduled_service"] != "yes" and a["iata_code"] not in hubs: continue
    la, lo = float(a["latitude_deg"]), float(a["longitude_deg"])
    if abs(la) > 80: continue
    rs = []
    for r in rw.get(a["ident"], []):
        L = (num(r["length_ft"]) or 0) * .3048
        if L < 700 or "H1" in r["le_ident"]: continue
        c = [num(r[k]) for k in ("le_latitude_deg", "le_longitude_deg", "he_latitude_deg", "he_longitude_deg")]
        if None in c or r["surface"].upper().startswith(("WAT", "TURF", "GRS", "GRASS")):
            if r["surface"].upper().startswith(("WAT", "TURF", "GRS", "GRASS")): continue
            m = re.match(r"(\d+)", r["le_ident"] or "")
            hd = num(r["le_heading_degT"]) or (float(m.group(1)) * 10 if m else None)
            if hd is None: continue
            if rs: continue                       # position unknown; only safe for a lone runway
            dx, dy = math.sin(math.radians(hd)) * L / 2, math.cos(math.radians(hd)) * L / 2
            e = [-dx, -dy, dx, dy]; exact = False
        else:
            e = []
            for y, x in ((c[0], c[1]), (c[2], c[3])):
                e += [math.radians(x - lo) * 6371000 * cos(la), math.radians(y - la) * 6371000]
            exact = True
        got = math.hypot(e[2]-e[0], e[3]-e[1])
        if got < 600 or got > 6000 or max(map(abs, e)) > 9000: continue
        wd = (num(r["width_ft"]) or 148) * .3048
        rs.append((got, exact, [round(v) for v in e] + [round(min(80, max(23, wd))), r["le_ident"], r["he_ident"]]))
    exact = [r for r in rs if r[1]]
    rs = exact or rs[:1]
    if not rs: continue
    rs.sort(key=lambda r: -r[0])
    longest = rs[0][0]
    if longest < 1500 and a["iata_code"] not in hubs: continue
    rs = [r[2] for r in rs if r[0] > longest * .45][:5]
    # drop runways that repeat one already kept
    uniq = []
    for r in rs:
        if all(math.hypot(r[0]-q[0], r[1]-q[1]) > 90 or math.hypot(r[2]-q[2], r[3]-q[3]) > 90 for q in uniq): uniq.append(r)
    # recentre on the runways
    xs = [v for r in uniq for v in (r[0], r[2])]; ys = [v for r in uniq for v in (r[1], r[3])]
    cx, cy = (min(xs)+max(xs))/2, (min(ys)+max(ys))/2
    la += math.degrees(cy / 6371000); lo += math.degrees(cx / (6371000 * cos(la)))
    uniq = [[round(r[0]-cx), round(r[1]-cy), round(r[2]-cx), round(r[3]-cy)] + r[4:] for r in uniq]
    rad = max(math.hypot(x, y) for r in uniq for x, y in ((r[0], r[1]), (r[2], r[3])))
    code = a["iata_code"] or a["ident"]
    s = hubs.index(code) / 200 - 5 if code in hubs else rank.get(code, 10 if a["type"] == "large_airport" else 12) - longest / 10000
    apts.append(dict(code=code, icao=a["ident"], name=a["name"], city=a["municipality"], iso=a["iso_country"], lat=la, lon=lo, ft=num(a["elevation_ft"]) or 0, rw=uniq, rad=rad, score=s))
apts.sort(key=lambda a: a["score"])

def gamedist(a, b):
    dlon = (a["lon"] - b["lon"] + 540) % 360 - 180
    return math.hypot(math.radians(dlon) * cos((a["lat"]+b["lat"])/2), math.radians(a["lat"]-b["lat"])) * R
kept, cells = [], {}
for a in apts:
    k = (int(a["lat"] // 4), int(a["lon"] // 8)); ok = True
    span = range(-1, 2) if abs(a["lat"]) < 60 else range(-4, 5)
    for i in range(-1, 2):
        for j in span:
            for b in cells.get((k[0]+i, k[1]+j), []):
                if gamedist(a, b) < a["rad"] + b["rad"] + 1500: ok = False; break
            if not ok: break
        if not ok: break
    if ok: kept.append(a); cells.setdefault(k, []).append(a)
print("  kept", len(kept), "of", len(apts), "India", sum(a["iso"] == "IN" for a in kept), "countries", len({a["iso"] for a in kept}))
missing = [h for h in hubs if h not in {a["code"] for a in kept}]
print("  hubs left out:", missing)

# ---------------------------------------------------------------- cities
print("cities")
places = []
for f in load("ne_10m_populated_places_simple"):
    p = f["properties"]
    if p["pop_max"] < 60000 and not p["adm0cap"]: continue
    places.append(p)
places.sort(key=lambda p: -p["pop_max"])
def sample_sdf(la, lo):
    x = ((lo + 180) / 360 * W - .5) % W; y = np.clip((90 - la) / 180 * H - .5, 0, H - 1.001)
    x0 = np.floor(x).astype(int); y0 = np.floor(y).astype(int); fx, fy = x - x0, y - y0; x1 = (x0 + 1) % W
    return (sd[y0, x0]*(1-fx) + sd[y0, x1]*fx)*(1-fy) + (sd[y0+1, x0]*(1-fx) + sd[y0+1, x1]*fx)*fy
ga = np.arange(60) * 2.399963; gr = np.sqrt((np.arange(60) + .5) / 60)
disc = np.stack([np.cos(ga) * gr, np.sin(ga) * gr], 1)
cand = [(0, 0)] + [(math.cos(t) * r, math.sin(t) * r) for r in (.6, 1.1, 1.7, 2.4, 3.2, 4.2, 5.4) for t in np.arange(0, 6.28, .524)]
cities = []
for p in places:
    pop = max(p["pop_max"], 30000)
    rad = min(3000, 320 + 560 * math.sqrt(pop / 1e6))
    la0, lo0 = p["latitude"], p["longitude"]
    near = [a for i in range(-1, 2) for j in range(-1, 2) for a in cells.get((int(la0 // 4)+i, int(lo0 // 8)+j), []) if gamedist(a, dict(lat=la0, lon=lo0)) < 16000]
    best = None
    for cx, cy in cand:
        ox, oy = cx * max(rad, 900), cy * max(rad, 900)
        la = la0 + math.degrees(oy / R); lo = lo0 + math.degrees(ox / (R * cos(la0)))
        px, py = disc[:, 0] * rad, disc[:, 1] * rad
        lac = la + np.degrees(py / R); loc = lo + np.degrees(px / (R * cos(la)))
        bad = sample_sdf(lac, loc) < .12
        for a in near:
            ax = math.radians((lo - a["lon"] + 540) % 360 - 180) * R * cos(la) + px; ay = math.radians(la - a["lat"]) * R + py
            for r in a["rw"]:
                L = math.hypot(r[2]-r[0], r[3]-r[1]); ux, uy = (r[2]-r[0])/L, (r[3]-r[1])/L
                s = (ax-r[0])*ux + (ay-r[1])*uy; t = np.abs((ax-r[0])*uy - (ay-r[1])*ux)
                bad |= (s > -700) & (s < L+700) & (t < 1000)
                bad |= (s > -4500) & (s < L+4500) & (t < 450)
        cost = bad.mean() * 5 + math.hypot(ox, oy) / 5000
        if best is None or cost < best[0]: best = (cost, la, lo, bad.mean())
        if best[0] < .02: break
    cities.append(dict(n=p["name"], la=best[1], lo=best[2], r=rad, p=pop, iso=p["iso_a2"], cap=int(p["adm0cap"]), bad=best[3]))
print("  cities", len(cities), "mostly clear", sum(c["bad"] < .35 for c in cities))
for n in ("New Delhi", "Delhi", "Mumbai", "Agra", "Paris", "Dubai", "New York", "Singapore"):
    c = next((c for c in cities if c["n"] == n), None); print("   ", n, c and (round(c["la"], 3), round(c["lo"], 3), round(c["r"]), round(c["bad"], 2)))

iso_index = {c["iso"]: i for i, c in enumerate(countries) if c["iso"]}
meta = dict(
    w=W, h=H, chunk=CH, scale=SCALE, sdfStep=SDF_STEP,
    palette=[[int(round(v)) for v in c] for c in cent],
    countries=[[c["name"], c["iso"], c["cont"], c.get("sub", "")] for c in countries],
    airports=[[a["code"], a["name"], a["city"], iso_index.get(a["iso"], 0), round(a["lat"], 5), round(a["lon"], 5), round(a["ft"]), a["rw"]] for a in kept],
    cities=[[c["n"], round(c["la"], 4), round(c["lo"], 4), round(c["r"]), c["p"], iso_index.get(c["iso"], 0), c["cap"]] for c in cities],
)

# ---------------------------------------------------------------- pack
print("pack")
def filt(a):                   # horizontal delta: much smaller after gzip
    b = a.astype(np.int16); b[:, 1:] -= a[:, :-1].astype(np.int16); return (b & 255).astype(np.uint8).tobytes()
blobs, index = [], []
def put(b): blobs.append(b); return len(b)
sizes = {}
gz = lambda b: gzip.compress(b, 9, mtime=0)
sizes["meta"] = put(gz(json.dumps(meta, ensure_ascii=False, separators=(",", ":")).encode()))
sizes["borders"] = put(gz(pack_lines(borders)))
sizes["rivers"] = put(gz(pack_lines(rivers)))
# coarse map for the globe and mini-map: height, sdf sign and colour at 1/3 degree
gw, gh = 1080, 540
gx = (np.arange(gw) * W // gw + W // gw // 2); gy = (np.arange(gh) * H // gh + H // gh // 2)
sizes["globe"] = put(gz(filt(hq[np.ix_(gy, gx)]) + filt(np.where(sd > 0, 255, 0).astype(np.uint8)[np.ix_(gy, gx)]) + filt(pal[np.ix_(gy // 2, gx // 2)])))
chunks = []
for cy in range(H // CH):
    for cx in range(W // CH):
        s = np.s_[cy*CH:(cy+1)*CH, cx*CH:(cx+1)*CH]
        if sdf[s].max() <= 1 and hq[s].max() == 0: chunks.append(0); continue
        h2, h4 = CH // 2, CH // 4
        c = cid[cy*h4:(cy+1)*h4, cx*h4:(cx+1)*h4]
        chunks.append(put(gz(filt(hq[s]) + filt(sdf[s]) + filt(pal[cy*h2:(cy+1)*h2, cx*h2:(cx+1)*h2]) + filt(c))))
head = json.dumps(dict(sizes=sizes, globe=[gw, gh], chunks=chunks), separators=(",", ":")).encode()
with open(OUT, "wb") as f:
    f.write(b"RWFS" + struct.pack("<I", len(head)) + head + b"".join(blobs))
print("total MB", sum(map(len, blobs)) / 1e6, sizes, "chunk MB", sum(chunks) / 1e6, "empty", chunks.count(0))
if len(sys.argv) > 3:          # preview picture
    p = np.asarray(meta["palette"], np.uint8)[pal]; p[~(sd.reshape(H2, 2, W2, 2).mean((1, 3)) > 0)] = (30, 60, 110)
    Image.fromarray(p).save(sys.argv[3])
