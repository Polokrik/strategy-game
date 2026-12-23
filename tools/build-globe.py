#!/usr/bin/env python3
"""
Génère src/data/world/monde.json : le théâtre « Monde entier » de la campagne Monde.

Fond : Natural Earth 1:50m « land » (domaine public, naturalearthdata.com). Comme pour le premier théâtre,
le découpage en régions est une ABSTRACTION DE JEU : des cellules de Voronoï autour de points posés à la main sur de
grands ensembles naturels, découpées par le trait de côte. Aucune frontière politique, ancienne ou moderne. Les noms
sont des toponymes géographiques actuels, employés comme repères ; ils ne désignent aucune société de l'époque jouée.

Projection de Miller : les latitudes tempérées, où se serrent le plus de régions, y restent assez grandes pour le doigt.

Usage : python3 tools/build-globe.py [ne_50m_land.geojson]   (télécharge le fichier s'il est absent)
Dépendance : shapely
"""
import json
import math
import os
import sys
import urllib.request

from shapely import affinity
from shapely.geometry import MultiPoint, Point, box, shape
from shapely.ops import polylabel, transform, unary_union, voronoi_diagram

URL = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_land.geojson"
HERE = os.path.dirname(__file__)
OUT = os.path.join(HERE, "..", "src", "data", "world", "monde.json")

WIDTH = 250.0
WEST = -169.5  # la carte se coupe au détroit de Béring
NORTH, SOUTH = 74.0, -56.0

# id -> (nom, longitude, latitude, continent, relief dominant)
SEEDS = {
    "alaska": ("Alaska", -153, 65, "am-nord", "froid"),
    "grand-nord": ("Grand Nord", -116, 65, "am-nord", "froid"),
    "cote-pacifique": ("Côte pacifique", -121, 46, "am-nord", "montagne"),
    "grandes-plaines": ("Grandes Plaines", -103, 47, "am-nord", "steppe"),
    "bouclier-canadien": ("Bouclier canadien", -83, 52, "am-nord", "froid"),
    "labrador": ("Labrador", -68, 55, "am-nord", "froid"),
    "appalaches": ("Appalaches", -79, 39, "am-nord", "foret"),
    "mississippi": ("Mississippi", -94, 35, "am-nord", "foret"),
    "plateau-mexicain": ("Plateau mexicain", -104, 25, "am-nord", "desert"),
    "isthme": ("Isthme", -88, 15, "am-nord", "jungle"),
    "groenland": ("Groenland", -42, 70, "am-nord", "froid"),
    "andes-du-nord": ("Andes du Nord", -75, 3, "am-sud", "montagne"),
    "orenoque": ("Orénoque", -63, 6, "am-sud", "jungle"),
    "amazonie": ("Amazonie", -60, -6, "am-sud", "jungle"),
    "nordeste": ("Nordeste", -42, -9, "am-sud", "steppe"),
    "altiplano": ("Altiplano", -71, -16, "am-sud", "montagne"),
    "plateau-bresilien": ("Plateau brésilien", -49, -20, "am-sud", "jungle"),
    "pampa": ("Pampa", -62, -32, "am-sud", "steppe"),
    "patagonie": ("Patagonie", -70, -46, "am-sud", "montagne"),
    "iles-britanniques": ("Îles Britanniques", -3, 54, "europe", "foret"),
    "scandinavie": ("Scandinavie", 16, 63, "europe", "froid"),
    "iberie": ("Péninsule Ibérique", -4, 40, "europe", "steppe"),
    "plaines-de-l-ouest": ("Plaines de l'Ouest", 2.5, 47.5, "europe", "foret"),
    "europe-centrale": ("Europe centrale", 15, 50.5, "europe", "foret"),
    "italie": ("Péninsule italienne", 12.5, 43, "europe", "montagne"),
    "balkans": ("Balkans", 23, 43.5, "europe", "montagne"),
    "steppe-pontique": ("Steppe pontique", 36, 49, "europe", "steppe"),
    "plaine-russe": ("Plaine russe", 42, 59, "europe", "froid"),
    "maghreb": ("Maghreb", 1, 33, "afrique", "montagne"),
    "sahara": ("Sahara", 9, 24, "afrique", "desert"),
    "nil": ("Vallée du Nil", 30, 25, "afrique", "desert"),
    "sahel": ("Sahel", -5, 14, "afrique", "steppe"),
    "tchad": ("Bassin du Tchad", 17, 12, "afrique", "steppe"),
    "corne": ("Corne de l'Afrique", 42, 8, "afrique", "montagne"),
    "congo": ("Bassin du Congo", 21, -3, "afrique", "jungle"),
    "grands-lacs": ("Grands Lacs africains", 35, -5, "afrique", "steppe"),
    "zambeze": ("Zambèze", 26, -16, "afrique", "steppe"),
    "kalahari": ("Kalahari", 22, -28, "afrique", "desert"),
    "madagascar": ("Madagascar", 47, -19, "afrique", "jungle"),
    "anatolie": ("Anatolie", 34, 39, "asie", "montagne"),
    "mesopotamie": ("Mésopotamie", 43, 34, "asie", "steppe"),
    "arabie": ("Arabie", 47, 22, "asie", "desert"),
    "plateau-iranien": ("Plateau iranien", 57, 33, "asie", "desert"),
    "indus": ("Indus", 71, 29, "asie", "steppe"),
    "gange": ("Plaine du Gange", 84, 25, "asie", "foret"),
    "deccan": ("Deccan", 77, 16, "asie", "jungle"),
    "steppe-kazakhe": ("Steppe kazakhe", 65, 47, "asie", "steppe"),
    "siberie-occidentale": ("Sibérie occidentale", 75, 62, "asie", "froid"),
    "siberie-centrale": ("Sibérie centrale", 103, 63, "asie", "froid"),
    "kolyma": ("Kolyma", 145, 65, "asie", "froid"),
    "mongolie": ("Plateau mongol", 104, 46, "asie", "desert"),
    "tibet": ("Tibet", 87, 35, "asie", "montagne"),
    "fleuve-jaune": ("Fleuve Jaune", 113, 36, "asie", "foret"),
    "yangzi": ("Yangzi", 112, 27, "asie", "foret"),
    "mandchourie": ("Mandchourie", 127, 46, "asie", "foret"),
    "japon": ("Archipel japonais", 138, 36.5, "asie", "montagne"),
    "indochine": ("Indochine", 102, 16, "asie", "jungle"),
    "sumatra": ("Sumatra", 102, -1, "oceanie", "jungle"),
    "borneo": ("Bornéo", 114, 1, "oceanie", "jungle"),
    "philippines": ("Philippines", 122, 13, "oceanie", "jungle"),
    "nouvelle-guinee": ("Nouvelle-Guinée", 141, -5.5, "oceanie", "jungle"),
    "ouest-australien": ("Ouest australien", 122, -26, "oceanie", "desert"),
    "est-australien": ("Est australien", 145, -25, "oceanie", "steppe"),
    "nouvelle-zelande": ("Nouvelle-Zélande", 172, -42.5, "oceanie", "montagne"),
}
CONTINENTS = {"am-nord": "Amérique du Nord", "am-sud": "Amérique du Sud", "europe": "Europe", "afrique": "Afrique", "asie": "Asie", "oceanie": "Océanie"}
# traversées maritimes proposées (abstraction de jeu) : de quoi ne laisser aucune terre isolée et relier les continents
SEA_LINKS = [
    ("isthme", "andes-du-nord"), ("alaska", "kolyma"), ("groenland", "labrador"), ("groenland", "iles-britanniques"), ("iles-britanniques", "plaines-de-l-ouest"),
    ("iles-britanniques", "scandinavie"), ("scandinavie", "europe-centrale"), ("iberie", "maghreb"), ("italie", "maghreb"), ("balkans", "anatolie"),
    ("nil", "arabie"), ("corne", "arabie"), ("madagascar", "zambeze"), ("nordeste", "sahel"), ("indochine", "sumatra"), ("sumatra", "borneo"),
    ("borneo", "philippines"), ("philippines", "yangzi"), ("borneo", "nouvelle-guinee"), ("nouvelle-guinee", "est-australien"),
    ("est-australien", "nouvelle-zelande"), ("japon", "mandchourie"), ("japon", "kolyma"), ("sumatra", "ouest-australien"),
]
# liaisons qui passent par le bord de la carte
WRAPS = [("alaska", "kolyma")]


def miller(lat: float) -> float:
    return 1.25 * math.log(math.tan(math.pi / 4 + 0.4 * math.radians(lat)))


K = WIDTH / math.radians(360)


def project(lon, lat, z=None):
    one = lambda a, b: ((math.radians(a - WEST)) * K, (miller(NORTH) - miller(b)) * K)
    if hasattr(lon, "__len__"):
        pts = [one(a, b) for a, b in zip(lon, lat)]
        return [p[0] for p in pts], [p[1] for p in pts]
    return one(lon, lat)


def polys(g):
    parts = list(g.geoms) if hasattr(g, "geoms") else [g]
    return [p for p in parts if p.geom_type == "Polygon" and p.area > 0]


def main() -> None:
    path = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "ne_50m_land.geojson")
    if not os.path.exists(path):
        urllib.request.urlretrieve(URL, path)
    raw = unary_union([shape(f["geometry"]).buffer(0) for f in json.load(open(path))["features"]])
    # la Tchoukotka, à l'est du 180e méridien, rejoint le bord droit de la carte
    west = affinity.translate(raw.intersection(box(-180, SOUTH, WEST, NORTH)), 360, 0)
    land = unary_union([raw.intersection(box(WEST, SOUTH, 180, NORTH)), west])
    land = transform(project, land.segmentize(1.0)).buffer(0.12).buffer(-0.12)
    height = project(0, SOUTH)[1]

    ids = list(SEEDS)
    points = {i: Point(*project(SEEDS[i][1], SEEDS[i][2])) for i in ids}
    cells = list(voronoi_diagram(MultiPoint([points[i] for i in ids]), envelope=box(-20, -20, WIDTH + 20, height + 20)).geoms)

    # un morceau de terre va à la région dont la cellule le contient ; un petit bout sans son point va à la voisine qu'il touche
    owned = {i: [] for i in ids}
    strays = []
    for i in ids:
        cell = next(c for c in cells if c.contains(points[i]))
        pieces = polys(cell.intersection(land))
        home = min(pieces, key=lambda p: p.distance(points[i]))
        for p in pieces:
            (owned[i] if p is home else strays).append((i, p) if p is not home else p)
    for i, p in strays:
        touching = [(o, p.buffer(0.05).intersection(owned[o][0]).area) for o in ids]
        best = max(touching, key=lambda t: t[1])
        if best[1] > 0.02:
            owned[best[0]].append(p)  # presqu'île coupée de sa région : elle suit la terre à laquelle elle tient
        elif p.area > 1.4 and p.distance(owned[i][0]) < 11:
            owned[i].append(p)  # île assez grande pour se voir
    geoms = {i: unary_union([p.buffer(0.02) for p in owned[i]]) for i in ids}

    regions = []
    for rid in ids:
        name, _, _, continent, biome = SEEDS[rid]
        parts = sorted(polys(geoms[rid].simplify(0.16, preserve_topology=True)), key=lambda p: -p.area)
        anchor = polylabel(parts[0], tolerance=0.1)
        neighbors = {o for o in ids if o != rid and geoms[rid].buffer(0.06).intersection(geoms[o]).area > 0.09}
        for a, b in SEA_LINKS:
            if rid in (a, b):
                neighbors.add(b if rid == a else a)
        regions.append({
            "id": rid, "name": name, "continent": continent, "biome": biome,
            "x": round(anchor.x, 2), "y": round(anchor.y, 2),
            "area": round(sum(p.area for p in parts), 1),
            "shapes": [[[round(x, 2), round(y, 2)] for x, y in p.exterior.coords[:-1]] for p in parts],
            "neighbors": sorted(neighbors),
        })

    out = {
        "id": "monde", "name": "Monde entier",
        "source": {"land": "Natural Earth 1:50m land", "license": "domaine public", "url": "https://www.naturalearthdata.com/"},
        "note": "Découpage abstrait (Voronoï autour de grands ensembles naturels) et traversées maritimes proposées : hypothèses de jeu, pas des données historiques.",
        "width": WIDTH, "height": round(height, 2), "continents": CONTINENTS, "regions": regions,
        "seaLinks": [list(l) for l in SEA_LINKS], "wraps": [list(l) for l in WRAPS],
    }
    json.dump(out, open(OUT, "w"), ensure_ascii=False, separators=(",", ":"))
    print(f"{len(regions)} régions, {WIDTH}x{out['height']}, {os.path.getsize(OUT) // 1024} Ko")
    for r in regions:
        print(f"  {r['name']:24} aire {r['area']:6} îles {len(r['shapes'])} voisines {len(r['neighbors'])}: {', '.join(r['neighbors'])}")
    seen, todo = set(), [ids[0]]
    by = {r["id"]: r for r in regions}
    while todo:
        r = todo.pop()
        if r not in seen:
            seen.add(r)
            todo += by[r]["neighbors"]
    print("tout est relié" if len(seen) == len(ids) else f"ISOLÉES : {set(ids) - seen}")


if __name__ == "__main__":
    main()
