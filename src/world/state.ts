import europe from "../data/world/europe-ouest.json";
import { lang, t } from "../i18n";
import { START_YEAR } from "./calendar";

export type RegionId = string;
/** Une société porte l'identifiant de sa région d'origine ; `null` = communautés locales, sans pouvoir commun. */
export type SocietyId = string;

export interface Region {
  id: RegionId;
  name: string;
  /** point d'ancrage (étiquette, bâtiment) */
  x: number;
  y: number;
  area: number;
  shape: [number, number][];
  neighbors: RegionId[];
}

export interface Theatre {
  id: string;
  name: string;
  width: number;
  height: number;
  regions: Region[];
  seaLinks: [RegionId, RegionId][];
}

export const THEATRE = europe as unknown as Theatre;
export const REGIONS: Record<RegionId, Region> = Object.fromEntries(THEATRE.regions.map((r) => [r.id, r]));

const REGION_EN: Record<RegionId, string> = {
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

export const SAVE_VERSION = 2;

/** Savoirs d'une société : une abstraction de jeu en trois familles, sans prétention historique. */
export type LoreId = "fields" | "tools" | "council";
export const LORES: readonly LoreId[] = ["fields", "tools", "council"];
export interface Lore extends Record<LoreId, number> {
  /** points de savoir en réserve */
  points: number;
}
export const noLore = (): Lore => ({ points: 0, fields: 0, tools: 0, council: 0 });

/** Une société marche sur une région du joueur : à lui de choisir comment il la défend, avant tout autre ordre. */
export interface Raid {
  attacker: SocietyId;
  target: RegionId;
  sent: number;
}

/** Ce qui s'est passé pendant un tour, pour la chronique. */
export interface WorldEvent {
  attacker: SocietyId;
  target: RegionId;
  /** ancien détenteur de la région */
  defender: SocietyId | null;
  sent: number;
  chance: number;
  won: boolean;
}

export interface WorldState {
  version: typeof SAVE_VERSION;
  theatre: string;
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
  /** troupes qui ont déjà combattu ce tour : elles se reposent jusqu'au suivant */
  spent: Record<RegionId, number>;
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
