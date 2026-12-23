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
  // tenir six régions sur dix suffit : au-delà, l'issue est jouée et la fin ne serait que du ménage
  monde: load(globe, { id: "monde", rivals: 11, goal: 80, strain: 0.16 }),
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
  yukon: "Yukon",
  "grand-nord": "Far North",
  "terre-de-baffin": "Baffin Island",
  "cote-pacifique": "Pacific Coast",
  rocheuses: "Rocky Mountains",
  prairies: "Prairies",
  "grandes-plaines": "Great Plains",
  "bouclier-canadien": "Canadian Shield",
  labrador: "Labrador",
  "saint-laurent": "Saint Lawrence",
  "grands-lacs-d-amerique": "American Great Lakes",
  appalaches: "Appalachians",
  mississippi: "Mississippi",
  floride: "Florida",
  "rio-grande": "Rio Grande",
  "grand-bassin": "Great Basin",
  "desert-de-sonora": "Sonoran Desert",
  "plateau-mexicain": "Mexican Plateau",
  yucatan: "Yucatán",
  isthme: "Isthmus",
  "grandes-antilles": "Greater Antilles",
  groenland: "Greenland",
  "andes-du-nord": "Northern Andes",
  orenoque: "Orinoco",
  guyanes: "Guiana Highlands",
  "haute-amazonie": "Upper Amazon",
  amazonie: "Amazonia",
  xingu: "Xingu",
  nordeste: "Nordeste",
  altiplano: "Altiplano",
  pantanal: "Pantanal",
  "plateau-bresilien": "Brazilian Plateau",
  "gran-chaco": "Gran Chaco",
  "bassin-du-parana": "Paraná Basin",
  atacama: "Atacama",
  pampa: "Pampas",
  patagonie: "Patagonia",
  "terre-de-feu": "Tierra del Fuego",
  islande: "Iceland",
  "iles-britanniques": "British Isles",
  scandinavie: "Scandinavia",
  laponie: "Lapland",
  iberie: "Iberian Peninsula",
  "plaines-de-l-ouest": "Western Plains",
  "europe-centrale": "Central Europe",
  "rivages-baltes": "Baltic Shores",
  carpates: "Carpathians",
  italie: "Italian Peninsula",
  balkans: "Balkans",
  "steppe-pontique": "Pontic Steppe",
  "plaine-russe": "Russian Plain",
  petchora: "Pechora",
  "basse-volga": "Lower Volga",
  caucase: "Caucasus",
  oural: "Urals",
  maghreb: "Maghreb",
  "haut-atlas": "High Atlas",
  adrar: "Adrar",
  sahara: "Sahara",
  "desert-libyque": "Libyan Desert",
  nil: "Nile Valley",
  nubie: "Nubia",
  senegambie: "Senegambia",
  sahel: "Sahel",
  "golfe-de-guinee": "Gulf of Guinea",
  "bas-niger": "Lower Niger",
  tchad: "Chad Basin",
  oubangui: "Ubangi",
  sudd: "Sudd Marshes",
  "hauts-plateaux": "Ethiopian Highlands",
  corne: "Horn of Africa",
  congo: "Congo Basin",
  "grands-lacs": "African Great Lakes",
  "plateau-de-bie": "Bié Plateau",
  zambeze: "Zambezi",
  ruvuma: "Ruvuma",
  kalahari: "Kalahari",
  limpopo: "Limpopo",
  karoo: "Karoo",
  madagascar: "Madagascar",
  anatolie: "Anatolia",
  "cote-du-levant": "Levant Coast",
  mesopotamie: "Mesopotamia",
  arabie: "Arabia",
  hadramaout: "Hadhramaut",
  "plateau-iranien": "Iranian Plateau",
  makran: "Makran",
  "hindou-kouch": "Hindu Kush",
  "amou-daria": "Amu Darya",
  indus: "Indus",
  gange: "Ganges Plain",
  brahmapoutre: "Brahmaputra",
  narmada: "Narmada",
  deccan: "Deccan",
  "steppe-kazakhe": "Kazakh Steppe",
  altai: "Altai",
  "bassin-du-tarim": "Tarim Basin",
  tibet: "Tibet",
  "siberie-occidentale": "Western Siberia",
  "siberie-centrale": "Central Siberia",
  taimyr: "Taymyr",
  lena: "Lena Valley",
  baikal: "Baikal",
  kolyma: "Kolyma",
  tchoukotka: "Chukotka",
  kamtchatka: "Kamchatka",
  "bassin-de-l-amour": "Amur Basin",
  mongolie: "Mongolian Plateau",
  gobi: "Gobi",
  mandchourie: "Manchuria",
  "peninsule-coreenne": "Korean Peninsula",
  japon: "Japanese Archipelago",
  "fleuve-jaune": "Yellow River",
  "bassin-rouge": "Red Basin",
  yangzi: "Yangtze",
  "riviere-des-perles": "Pearl River",
  irrawaddy: "Irrawaddy",
  indochine: "Indochina",
  "peninsule-malaise": "Malay Peninsula",
  sumatra: "Sumatra",
  java: "Java",
  borneo: "Borneo",
  celebes: "Sulawesi",
  philippines: "Philippines",
  "monts-maoke": "Maoke Mountains",
  "nouvelle-guinee": "New Guinea",
  kimberley: "Kimberley",
  "ouest-australien": "Western Australia",
  "centre-rouge": "Red Centre",
  "est-australien": "Eastern Australia",
  murray: "Murray Basin",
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

export const SAVE_VERSION = 4;

/** Les trois lignées d'unités d'un peuple : chacune se modernise d'âge en âge. Des archétypes, pas des armées historiques. */
export type LineId = "foot" | "horse" | "siege";
export const LINES: readonly LineId[] = ["foot", "horse", "siege"];
/** Savoirs d'une société : une abstraction de jeu, sans prétention historique. Les points servent à vivre ou à s'armer. */
export type CraftId = "fields" | "council";
export const CRAFTS: readonly CraftId[] = ["fields", "council"];
export type LoreId = CraftId | LineId;
export const LORES: readonly LoreId[] = [...LINES, ...CRAFTS];
export interface Lore extends Record<LoreId, number> {
  /** points de savoir en réserve */
  points: number;
}
/** Une lignée part au rang 1 ; les autres savoirs partent de zéro. */
export const noLore = (): Lore => ({ points: 0, fields: 0, council: 0, foot: 1, horse: 1, siege: 1 });

/** Accord entre deux peuples. Une trêve interdit de s'attaquer ; une alliance ajoute un soutien au combat. */
export type PactKind = "truce" | "ally";
export interface Pact {
  a: SocietyId;
  b: SocietyId;
  kind: PactKind;
  /** tour où l'accord s'éteint ; absent, il dure jusqu'à la rupture */
  until?: number;
}
/** Proposition d'un autre peuple, qui attend la réponse du joueur. */
export interface Offer {
  from: SocietyId;
  kind: PactKind;
}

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
  pacts: Pact[];
  /** confiance de chaque peuple envers le joueur, de -100 à 100 */
  trust: Record<SocietyId, number>;
  /** propositions en attente, et dernier tour où chacun en a fait une */
  offers: Offer[];
  asked: Record<SocietyId, number>;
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
