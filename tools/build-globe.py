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

WIDTH = 320.0
WEST = -169.5  # la carte se coupe au détroit de Béring
NORTH, SOUTH = 74.0, -56.0

# id -> (nom, longitude, latitude, continent, relief dominant)
SEEDS = {
    "alaska": ("Alaska", -154, 65, "am-nord", "froid"),
    "yukon": ("Yukon", -134, 63, "am-nord", "montagne"),
    "grand-nord": ("Grand Nord", -111, 66, "am-nord", "froid"),
    "terre-de-baffin": ("Terre de Baffin", -71, 68.5, "am-nord", "froid"),
    "cote-pacifique": ("Côte pacifique", -121, 45, "am-nord", "foret"),
    "rocheuses": ("Rocheuses", -116, 54, "am-nord", "montagne"),
    "prairies": ("Prairies", -104, 54, "am-nord", "steppe"),
    "grandes-plaines": ("Grandes Plaines", -102, 44, "am-nord", "steppe"),
    "bouclier-canadien": ("Bouclier canadien", -89, 53, "am-nord", "froid"),
    "labrador": ("Labrador", -67, 55, "am-nord", "froid"),
    "saint-laurent": ("Saint-Laurent", -73, 46.5, "am-nord", "foret"),
    "grands-lacs-d-amerique": ("Grands Lacs d'Amérique", -87, 43, "am-nord", "foret"),
    "appalaches": ("Appalaches", -79, 37.5, "am-nord", "montagne"),
    "mississippi": ("Mississippi", -91, 35, "am-nord", "foret"),
    "floride": ("Floride", -82.5, 30, "am-nord", "jungle"),
    "rio-grande": ("Rio Grande", -101, 32, "am-nord", "steppe"),
    "grand-bassin": ("Grand Bassin", -114, 38, "am-nord", "desert"),
    "desert-de-sonora": ("Désert de Sonora", -110, 29, "am-nord", "desert"),
    "plateau-mexicain": ("Plateau mexicain", -101, 21.5, "am-nord", "montagne"),
    "yucatan": ("Yucatán", -90.5, 18, "am-nord", "jungle"),
    "isthme": ("Isthme", -84.5, 11.5, "am-nord", "jungle"),
    "grandes-antilles": ("Grandes Antilles", -77.5, 21, "am-nord", "jungle"),
    "groenland": ("Groenland", -42, 70, "am-nord", "froid"),
    "andes-du-nord": ("Andes du Nord", -75, 4, "am-sud", "montagne"),
    "orenoque": ("Orénoque", -66, 7, "am-sud", "jungle"),
    "guyanes": ("Plateau des Guyanes", -56, 3.5, "am-sud", "jungle"),
    "haute-amazonie": ("Haute Amazonie", -72.5, -6, "am-sud", "jungle"),
    "amazonie": ("Amazonie", -62.5, -5, "am-sud", "jungle"),
    "xingu": ("Xingu", -52, -7, "am-sud", "jungle"),
    "nordeste": ("Nordeste", -41, -8, "am-sud", "steppe"),
    "altiplano": ("Altiplano", -70, -16, "am-sud", "montagne"),
    "pantanal": ("Pantanal", -58, -16, "am-sud", "foret"),
    "plateau-bresilien": ("Plateau brésilien", -46, -18, "am-sud", "foret"),
    "gran-chaco": ("Gran Chaco", -61.5, -25, "am-sud", "steppe"),
    "bassin-du-parana": ("Bassin du Paraná", -53, -27, "am-sud", "foret"),
    "atacama": ("Atacama", -69.5, -27, "am-sud", "desert"),
    "pampa": ("Pampa", -62.5, -35.5, "am-sud", "steppe"),
    "patagonie": ("Patagonie", -69, -44, "am-sud", "montagne"),
    "terre-de-feu": ("Terre de Feu", -70, -52.5, "am-sud", "froid"),
    "islande": ("Islande", -18.5, 65, "europe", "froid"),
    "iles-britanniques": ("Îles Britanniques", -2.5, 53.5, "europe", "foret"),
    "scandinavie": ("Scandinavie", 13, 61.5, "europe", "montagne"),
    "laponie": ("Laponie", 26, 67, "europe", "froid"),
    "iberie": ("Péninsule Ibérique", -4, 40, "europe", "steppe"),
    "plaines-de-l-ouest": ("Plaines de l'Ouest", 1.5, 47, "europe", "foret"),
    "europe-centrale": ("Europe centrale", 11.5, 50.5, "europe", "foret"),
    "rivages-baltes": ("Rivages baltes", 25, 55.5, "europe", "foret"),
    "carpates": ("Carpates", 23.5, 47.5, "europe", "montagne"),
    "italie": ("Péninsule italienne", 12.5, 43, "europe", "montagne"),
    "balkans": ("Balkans", 21.5, 41.5, "europe", "montagne"),
    "steppe-pontique": ("Steppe pontique", 35, 48.5, "europe", "steppe"),
    "plaine-russe": ("Plaine russe", 39, 57.5, "europe", "foret"),
    "petchora": ("Petchora", 52, 65, "europe", "froid"),
    "basse-volga": ("Basse Volga", 47.5, 50, "europe", "steppe"),
    "caucase": ("Caucase", 44, 42.5, "europe", "montagne"),
    "oural": ("Oural", 58, 56.5, "europe", "montagne"),
    "maghreb": ("Maghreb", 3, 33.5, "afrique", "montagne"),
    "haut-atlas": ("Haut Atlas", -6.5, 31, "afrique", "montagne"),
    "adrar": ("Adrar", -10, 22, "afrique", "desert"),
    "sahara": ("Sahara", 6, 25, "afrique", "desert"),
    "desert-libyque": ("Désert libyque", 20, 27.5, "afrique", "desert"),
    "nil": ("Vallée du Nil", 31, 27, "afrique", "desert"),
    "nubie": ("Nubie", 32, 18, "afrique", "desert"),
    "senegambie": ("Sénégambie", -12.5, 13, "afrique", "steppe"),
    "sahel": ("Sahel", -1.5, 15, "afrique", "steppe"),
    "golfe-de-guinee": ("Golfe de Guinée", -4.5, 7.5, "afrique", "jungle"),
    "bas-niger": ("Bas Niger", 7, 9, "afrique", "jungle"),
    "tchad": ("Bassin du Tchad", 16.5, 14.5, "afrique", "steppe"),
    "oubangui": ("Oubangui", 20.5, 6, "afrique", "jungle"),
    "sudd": ("Marais du Sudd", 30.5, 8, "afrique", "steppe"),
    "hauts-plateaux": ("Hauts plateaux éthiopiens", 38.5, 10.5, "afrique", "montagne"),
    "corne": ("Corne de l'Afrique", 45.5, 6, "afrique", "desert"),
    "congo": ("Bassin du Congo", 19.5, -3, "afrique", "jungle"),
    "grands-lacs": ("Grands Lacs africains", 32, -3, "afrique", "steppe"),
    "plateau-de-bie": ("Plateau de Bié", 17, -13, "afrique", "steppe"),
    "zambeze": ("Zambèze", 27, -14, "afrique", "steppe"),
    "ruvuma": ("Ruvuma", 37.5, -12, "afrique", "foret"),
    "kalahari": ("Kalahari", 20.5, -23, "afrique", "desert"),
    "limpopo": ("Limpopo", 31, -23.5, "afrique", "steppe"),
    "karoo": ("Karoo", 23, -31.5, "afrique", "steppe"),
    "madagascar": ("Madagascar", 47, -19, "afrique", "jungle"),
    "anatolie": ("Anatolie", 33, 39, "asie", "montagne"),
    "cote-du-levant": ("Côte du Levant", 37, 33, "asie", "steppe"),
    "mesopotamie": ("Mésopotamie", 44, 33.5, "asie", "steppe"),
    "arabie": ("Arabie", 43.5, 25, "asie", "desert"),
    "hadramaout": ("Hadramaout", 50.5, 18, "asie", "desert"),
    "plateau-iranien": ("Plateau iranien", 54, 33, "asie", "desert"),
    "makran": ("Makran", 63, 27.5, "asie", "desert"),
    "hindou-kouch": ("Hindou Kouch", 67.5, 35.5, "asie", "montagne"),
    "amou-daria": ("Amou-Daria", 60, 41.5, "asie", "desert"),
    "indus": ("Indus", 71, 28, "asie", "steppe"),
    "gange": ("Plaine du Gange", 81.5, 26, "asie", "foret"),
    "brahmapoutre": ("Brahmapoutre", 92, 25.5, "asie", "jungle"),
    "narmada": ("Narmada", 76, 21.5, "asie", "steppe"),
    "deccan": ("Deccan", 77.5, 14.5, "asie", "jungle"),
    "steppe-kazakhe": ("Steppe kazakhe", 68, 49, "asie", "steppe"),
    "altai": ("Altaï", 87, 50, "asie", "montagne"),
    "bassin-du-tarim": ("Bassin du Tarim", 82, 40, "asie", "desert"),
    "tibet": ("Tibet", 88, 32.5, "asie", "montagne"),
    "siberie-occidentale": ("Sibérie occidentale", 73, 61.5, "asie", "froid"),
    "siberie-centrale": ("Sibérie centrale", 96, 61, "asie", "froid"),
    "taimyr": ("Taïmyr", 98, 70.5, "asie", "froid"),
    "lena": ("Vallée de la Léna", 121, 65, "asie", "froid"),
    "baikal": ("Baïkal", 111, 54.5, "asie", "foret"),
    "kolyma": ("Kolyma", 148, 65, "asie", "froid"),
    "tchoukotka": ("Tchoukotka", 172, 66.5, "asie", "froid"),
    "kamtchatka": ("Kamtchatka", 159.5, 56, "asie", "montagne"),
    "bassin-de-l-amour": ("Bassin de l'Amour", 131, 52.5, "asie", "foret"),
    "mongolie": ("Plateau mongol", 100, 47.5, "asie", "steppe"),
    "gobi": ("Gobi", 108, 42, "asie", "desert"),
    "mandchourie": ("Mandchourie", 125, 45.5, "asie", "foret"),
    "peninsule-coreenne": ("Péninsule coréenne", 127.5, 37.5, "asie", "montagne"),
    "japon": ("Archipel japonais", 138, 36.5, "asie", "montagne"),
    "fleuve-jaune": ("Fleuve Jaune", 113.5, 36, "asie", "foret"),
    "bassin-rouge": ("Bassin Rouge", 103, 31, "asie", "foret"),
    "yangzi": ("Yangzi", 115, 29, "asie", "foret"),
    "riviere-des-perles": ("Rivière des Perles", 109, 23.5, "asie", "jungle"),
    "irrawaddy": ("Irrawaddy", 96, 20, "asie", "jungle"),
    "indochine": ("Indochine", 104, 15.5, "asie", "jungle"),
    "peninsule-malaise": ("Péninsule malaise", 101.5, 5, "asie", "jungle"),
    "sumatra": ("Sumatra", 102, -1, "oceanie", "jungle"),
    "java": ("Java", 110, -7.3, "oceanie", "jungle"),
    "borneo": ("Bornéo", 114, 1, "oceanie", "jungle"),
    "celebes": ("Célèbes", 121, -2.5, "oceanie", "jungle"),
    "philippines": ("Philippines", 122, 13, "oceanie", "jungle"),
    "monts-maoke": ("Monts Maoke", 136.5, -4, "oceanie", "montagne"),
    "nouvelle-guinee": ("Nouvelle-Guinée", 144.5, -6.5, "oceanie", "jungle"),
    "kimberley": ("Kimberley", 129, -17, "oceanie", "steppe"),
    "ouest-australien": ("Ouest australien", 119, -27, "oceanie", "desert"),
    "centre-rouge": ("Centre rouge", 133, -27, "oceanie", "desert"),
    "est-australien": ("Est australien", 145, -22, "oceanie", "steppe"),
    "murray": ("Bassin du Murray", 145, -34, "oceanie", "foret"),
    "nouvelle-zelande": ("Nouvelle-Zélande", 172, -42.5, "oceanie", "montagne"),
}
CONTINENTS = {"am-nord": "Amérique du Nord", "am-sud": "Amérique du Sud", "europe": "Europe", "afrique": "Afrique", "asie": "Asie", "oceanie": "Océanie"}
# traversées maritimes proposées (abstraction de jeu) : de quoi ne laisser aucune terre isolée et relier les continents
SEA_LINKS = [
    ("alaska", "tchoukotka"), ("groenland", "terre-de-baffin"), ("terre-de-baffin", "labrador"), ("terre-de-baffin", "grand-nord"), ("groenland", "islande"),
    ("islande", "iles-britanniques"), ("iles-britanniques", "plaines-de-l-ouest"), ("iles-britanniques", "scandinavie"), ("scandinavie", "europe-centrale"),
    ("grandes-antilles", "floride"), ("grandes-antilles", "yucatan"), ("grandes-antilles", "orenoque"), ("isthme", "andes-du-nord"), ("isthme", "yucatan"),
    ("terre-de-feu", "patagonie"), ("nordeste", "senegambie"), ("iberie", "haut-atlas"), ("italie", "maghreb"), ("balkans", "anatolie"),
    ("nubie", "arabie"), ("corne", "hadramaout"), ("madagascar", "ruvuma"), ("madagascar", "limpopo"), ("hadramaout", "makran"),
    ("peninsule-malaise", "sumatra"), ("peninsule-malaise", "indochine"), ("peninsule-malaise", "irrawaddy"), ("sumatra", "java"), ("java", "borneo"), ("borneo", "philippines"), ("borneo", "celebes"), ("philippines", "riviere-des-perles"),
    ("celebes", "monts-maoke"), ("celebes", "java"), ("java", "ouest-australien"), ("monts-maoke", "kimberley"), ("nouvelle-guinee", "est-australien"),
    ("murray", "nouvelle-zelande"), ("est-australien", "nouvelle-zelande"), ("japon", "peninsule-coreenne"), ("japon", "bassin-de-l-amour"), ("kamtchatka", "japon"),
]
# liaisons qui passent par le bord de la carte
WRAPS = [("alaska", "tchoukotka")]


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
        elif p.area > 2.3 and p.distance(owned[i][0]) < 14:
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
