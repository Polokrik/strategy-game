import europe from "../data/world/europe-ouest.json";
import globe from "../data/world/monde.json";
import { lang, t } from "../i18n";
import { START_YEAR } from "./calendar";

export type RegionId = string;
/** Une société porte l'identifiant de sa région d'origine ; `null` = communautés locales, sans pouvoir commun. */
export type SocietyId = string;
export type TheatreId = "monde" | "europe-ouest";
export type ContinentId = "am-nord" | "am-sud" | "europe" | "afrique" | "asie" | "oceanie";
/** Relief dominant : de la géographie physique, pour le décor seulement. */
export type Biome = "froid" | "foret" | "jungle" | "steppe" | "desert" | "montagne";
type Outline = [number, number][];

export interface Region {
  id: RegionId;
  name: string;
  /** point d'ancrage (étiquette, bâtiment) */
  x: number;
  y: number;
  area: number;
  /** la terre principale, puis les îles */
  shapes: Outline[];
  neighbors: RegionId[];
  continent?: ContinentId;
  biome?: Biome;
}

export interface Theatre {
  id: TheatreId;
  width: number;
  height: number;
  regions: Region[];
  seaLinks: [RegionId, RegionId][];
  /** liaisons qui passent par le bord de la carte (détroit de Béring) */
  wraps: [RegionId, RegionId][];
  /** autres sociétés au départ */
  rivals: number;
  /** régions à tenir pour gagner */
  goal: number;
  /** ce que chaque région au-delà de quatre coûte en cohésion */
  strain: number;
}

type RawRegion = Omit<Region, "shapes"> & { shape?: Outline; shapes?: Outline[] };
type Raw = Pick<Theatre, "width" | "height" | "seaLinks"> & { regions: RawRegion[]; wraps?: [RegionId, RegionId][] };
const load = (raw: unknown, rules: Pick<Theatre, "id" | "rivals" | "goal" | "strain">): Theatre => {
  const { width, height, seaLinks, wraps = [], regions } = raw as Raw;
  return { ...rules, width, height, seaLinks, wraps, regions: regions.map(({ shape, shapes, ...r }) => ({ ...r, shapes: shapes ?? [shape!] })) };
};
export const THEATRES: Record<TheatreId, Theatre> = {
  // tenir plus de la moitié du monde suffit : au-delà, l'issue est jouée et la fin ne serait que du ménage
  monde: load(globe, { id: "monde", rivals: 7, goal: 36, strain: 0.045 }),
  "europe-ouest": load(europe, { id: "europe-ouest", rivals: 4, goal: europe.regions.length, strain: 0.09 }),
};
/** Toutes les régions des deux théâtres : leurs identifiants ne se recoupent pas (vérifié par les tests). */
export const REGIONS: Record<RegionId, Region> = Object.fromEntries(Object.values(THEATRES).flatMap((th) => th.regions.map((r) => [r.id, r])));
export const theatreWith = (id: RegionId): Theatre => Object.values(THEATRES).find((th) => th.regions.some((r) => r.id === id))!;
export const theatreOf = (w: WorldState): Theatre => THEATRES[w.theatre];
export const CONTINENTS: Record<ContinentId, RegionId[]> = { "am-nord": [], "am-sud": [], europe: [], afrique: [], asie: [], oceanie: [] };
for (const r of THEATRES.monde.regions) CONTINENTS[r.continent!].push(r.id);

const REGION_EN: Record<RegionId, string> = {
  alaska: "Alaska",
  "grand-nord": "Far North",
  "cote-pacifique": "Pacific Coast",
  "grandes-plaines": "Great Plains",
  "bouclier-canadien": "Canadian Shield",
  labrador: "Labrador",
  appalaches: "Appalachians",
  mississippi: "Mississippi",
  "plateau-mexicain": "Mexican Plateau",
  isthme: "Isthmus",
  groenland: "Greenland",
  "andes-du-nord": "Northern Andes",
  orenoque: "Orinoco",
  amazonie: "Amazonia",
  nordeste: "Nordeste",
  altiplano: "Altiplano",
  "plateau-bresilien": "Brazilian Plateau",
  pampa: "Pampas",
  patagonie: "Patagonia",
  "iles-britanniques": "British Isles",
  scandinavie: "Scandinavia",
  iberie: "Iberian Peninsula",
  "plaines-de-l-ouest": "Western Plains",
  "europe-centrale": "Central Europe",
  italie: "Italian Peninsula",
  balkans: "Balkans",
  "steppe-pontique": "Pontic Steppe",
  "plaine-russe": "Russian Plain",
  maghreb: "Maghreb",
  sahara: "Sahara",
  nil: "Nile Valley",
  sahel: "Sahel",
  tchad: "Chad Basin",
  corne: "Horn of Africa",
  congo: "Congo Basin",
  "grands-lacs": "African Great Lakes",
  zambeze: "Zambezi",
  kalahari: "Kalahari",
  madagascar: "Madagascar",
  anatolie: "Anatolia",
  mesopotamie: "Mesopotamia",
  arabie: "Arabia",
  "plateau-iranien": "Iranian Plateau",
  indus: "Indus",
  gange: "Ganges Plain",
  deccan: "Deccan",
  "steppe-kazakhe": "Kazakh Steppe",
  "siberie-occidentale": "Western Siberia",
  "siberie-centrale": "Central Siberia",
  kolyma: "Kolyma",
  mongolie: "Mongolian Plateau",
  tibet: "Tibet",
  "fleuve-jaune": "Yellow River",
  yangzi: "Yangtze",
  mandchourie: "Manchuria",
  japon: "Japanese Archipelago",
  indochine: "Indochina",
  sumatra: "Sumatra",
  borneo: "Borneo",
  philippines: "Philippines",
  "nouvelle-guinee": "New Guinea",
  "ouest-australien": "Western Australia",
  "est-australien": "Eastern Australia",
  "nouvelle-zelande": "New Zealand",
  armorique: "Armorica",
  "bassin-parisien": "Paris Basin",
  "val-de-loire": "Loire Valley",
  "bassin-aquitain": "Aquitaine Basin",
  "massif-central": "Massif Central",
  "golfe-du-lion": "Gulf of Lion",
  "vallee-du-rhone": "Rhône Valley",
  provence: "Provence",
  "plaine-du-nord": "Northern Plain",
  "plateau-lorrain": "Lorraine Plateau",
  "seuil-de-bourgogne": "Burgundy Gate",
  "vallee-de-l-ebre": "Ebro Valley",
  "cote-cantabrique": "Cantabrian Coast",
  galice: "Galicia",
  "meseta-nord": "Northern Meseta",
  "meseta-sud": "Southern Meseta",
  levant: "Spanish Levant",
  guadalquivir: "Guadalquivir Valley",
  "estuaire-du-tage": "Tagus Estuary",
  catalogne: "Catalonia",
  "rhin-moyen": "Middle Rhine",
  "plaine-germanique": "Germanic Plain",
  "delta-du-rhin": "Rhine Delta",
  "arc-alpin": "Alpine Arc",
  "plaine-du-po": "Po Plain",
  "haut-danube": "Upper Danube",
  "sud-bretagne-insulaire": "Southern Britain",
  "galles-cornouailles": "Wales and Cornwall",
};
export const regionName = (id: RegionId): string => (lang() === "en" ? (REGION_EN[id] ?? REGIONS[id].name) : REGIONS[id].name);

export const SAVE_VERSION = 3;

/** Savoirs d'une société : une abstraction de jeu en trois familles, sans prétention historique. */
export type LoreId = "fields" | "tools" | "council";
export const LORES: readonly LoreId[] = ["fields", "tools", "council"];
export interface Lore extends Record<LoreId, number> {
  /** points de savoir en réserve */
  points: number;
}
export const noLore = (): Lore => ({ points: 0, fields: 0, tools: 0, council: 0 });

/** Troupes engagées, région par région : une armée vient toujours de quelque part. */
export type Forces = [RegionId, number][];
export const sizeOf = (f: Forces): number => f.reduce((n, [, k]) => n + k, 0);

/** Une société marche sur une région du joueur : à lui de choisir comment il la défend, avant tout autre ordre. */
export interface Raid {
  attacker: SocietyId;
  target: RegionId;
  forces: Forces;
}

/** Ce qui s'est passé pendant un tour, pour la chronique. */
export interface WorldEvent {
  attacker: SocietyId;
  target: RegionId;
  /** région d'où partait le gros de l'armée */
  from: RegionId;
  /** ancien détenteur de la région */
  defender: SocietyId | null;
  sent: number;
  chance: number;
  won: boolean;
}

export interface WorldState {
  version: typeof SAVE_VERSION;
  theatre: TheatreId;
  /** année astronomique (voir calendar.ts) */
  year: number;
  turn: number;
  /** graine du hasard : chaque tirage la fait avancer, donc une sauvegarde rejoue les mêmes tours */
  seed: number;
  player: SocietyId;
  /** les autres sociétés présentes au départ, dans l'ordre (sert à leur donner une couleur stable) */
  rivals: SocietyId[];
  owner: Record<RegionId, SocietyId | null>;
  troops: Record<RegionId, number>;
  /** troupes qui ont déjà marché ou combattu ce tour : elles se reposent jusqu'au suivant */
  spent: Record<RegionId, number>;
  /** flux du joueur : à chaque tour, le surplus de la région part vers la destination */
  flows: Record<RegionId, RegionId>;
  /** les régions de l'arrière sans flux envoient d'elles-mêmes leur surplus au front le plus proche */
  reserves: boolean;
  lore: Record<SocietyId, Lore>;
  /** attaques contre le joueur qui attendent sa réponse */
  raids: Raid[];
  status: "playing" | "won" | "lost";
  log: string[];
}

export const NEW_GAME_YEAR = START_YEAR;

/** Hasard reproductible, porté par l'état. */
export function draw(w: WorldState): number {
  w.seed = (w.seed + 0x6d2b79f5) | 0;
  let t = Math.imul(w.seed ^ (w.seed >>> 15), 1 | w.seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export const regionsOf = (w: WorldState, s: SocietyId): RegionId[] => Object.keys(w.owner).filter((id) => w.owner[id] === s);
export const societies = (w: WorldState): SocietyId[] => [...new Set(Object.values(w.owner).filter((s): s is SocietyId => s !== null))];
export const troopsOf = (w: WorldState, s: SocietyId): number => regionsOf(w, s).reduce((n, id) => n + w.troops[id], 0);
/** Nom d'une société : abstrait, tiré de sa région d'origine. Aucune société historique n'est représentée. */
export const societyName = (s: SocietyId | null): string => (s === null ? t("world.locals") : t("world.people", { name: regionName(s) }));
