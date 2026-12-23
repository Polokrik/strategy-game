import { AGGRESSIVE, DEFENSIVE, OPPORTUNIST, type Personality, makeAi } from "./ai";
import { WORLD_H, WORLD_W, generateMap } from "./mapgen";
import type { Both } from "../i18n";
import { type GameState, type OwnerId, PLAYER } from "./types";

export { WORLD_H, WORLD_W };

export interface LevelDef {
  title: string;
  /** la seule notion introduite par ce chapitre */
  notion: string;
  /** `handicap` multiplie la production de l'IA : le réglage de difficulté de chaque chapitre (réglages de départ, à valider en jouant) */
  ais: { owner: OwnerId; personality: Personality; handicap?: number }[];
  /** propose les renforts automatiques (introduits par le chapitre « Renforts ») */
  auto?: boolean;
  /** cases d'automatisation achetées en plus du ratio (campagne) */
  autoBonus?: number;
  /** geste montré par une main tant que le joueur n'a rien ordonné : « drag » un territoire, « sweep » plusieurs */
  guide?: "drag" | "sweep";
  /** carte par défaut ; une autre graine donne une autre carte du même style (utile aux tests) */
  build: (seed?: number) => GameState;
}

export type Mask = (x: number, y: number) => boolean;
export const blob =
  (cx: number, cy: number, rx: number, ry: number): Mask =>
  (x, y) =>
    ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;

export const union =
  (...masks: Mask[]): Mask =>
  (x, y) =>
    masks.some((m) => m(x, y));
export const without =
  (mask: Mask, hole: Mask): Mask =>
  (x, y) =>
    mask(x, y) && !hole(x, y);

const START = { owner: PLAYER, x: 50, y: 152 };

/** Une leçon : un niveau écrit à la main, dont les textes existent dans les deux langues. */
export type Lesson = Omit<LevelDef, "title" | "notion"> & { title: Both; notion: Both };

export const LEVELS: Lesson[] = [
  {
    title: { fr: "Premiers pas", en: "First Steps" },
    notion: {
      fr: "Glisse de l'un de tes territoires bleus vers un territoire voisin : la moitié de ses troupes part. Prends les villages, puis le château rouge.",
      en: "Drag from one of your blue territories to a neighbour: half its troops set off. Take the villages, then the red castle.",
    },
    ais: [{ owner: 2, personality: DEFENSIVE, handicap: 0.7 }],
    guide: "drag",
    build: (seed = 11) =>
      generateMap({
        seed,
        cols: 3,
        rows: 5,
        land: union(blob(50, 85, 34, 70), blob(78, 55, 16, 28)),
        starts: [START, { owner: 2, x: 50, y: 8 }],
      }),
  },
  {
    title: { fr: "Traversées", en: "Crossings" },
    notion: {
      fr: "Les bouées relient les îles. Tes troupes traversent tes propres territoires pour rejoindre le front ; un territoire ennemi les arrête.",
      en: "Buoys link the islands. Your troops walk through your own territories to reach the front; an enemy territory stops them.",
    },
    ais: [{ owner: 2, personality: DEFENSIVE, handicap: 0.7 }],
    build: (seed = 5) =>
      generateMap({
        seed,
        cols: 4,
        rows: 6,
        land: union(
          blob(50, 122, 48, 36),
          blob(38, 16, 34, 24),
          blob(92, 70, 10, 14),
        ),
        starts: [START, { owner: 2, x: 50, y: 12 }],
      }),
  },
  {
    title: { fr: "Interception", en: "Interception" },
    notion: {
      fr: "Deux colonnes ennemies qui se croisent se battent : la plus grosse survit, diminuée. Coupe la route d'une attaque avec un envoi plus gros.",
      en: "Two enemy columns that meet will fight: the bigger one survives, weakened. Cut off an attack with a larger force.",
    },
    ais: [{ owner: 2, personality: AGGRESSIVE, handicap: 0.55 }],
    build: (seed = 7) =>
      generateMap({
        seed,
        cols: 4,
        rows: 6,
        land: union(blob(50, 112, 44, 40), blob(30, 55, 26, 36), blob(72, 45, 22, 30)),
        starts: [START, { owner: 2, x: 50, y: 8 }],
      }),
  },
  {
    title: { fr: "Tous ensemble", en: "All Together" },
    notion: {
      fr: "Glisse sur plusieurs de tes territoires d'un seul geste : ils partent tous ensemble. Et « Renforts auto » pousse l'arrière vers le front à ta place.",
      en: "Swipe across several of your territories in one move: they all march together. And “Auto-reinforce” pushes the rear to the front for you.",
    },
    ais: [{ owner: 2, personality: OPPORTUNIST, handicap: 0.55 }],
    auto: true,
    guide: "sweep",
    build: (seed = 21) =>
      generateMap({
        seed,
        cols: 4,
        rows: 7,
        land: blob(50, 82, 50, 76),
        starts: [START, { owner: 2, x: 50, y: 8 }],
      }),
  },
  {
    title: { fr: "Deux adversaires", en: "Two Opponents" },
    notion: {
      fr: "Tes deux adversaires se battent aussi entre eux : laisse-les s'user, puis choisis ton moment.",
      en: "Your two opponents also fight each other: let them wear themselves out, then pick your moment.",
    },
    auto: true,
    ais: [
      { owner: 2, personality: OPPORTUNIST, handicap: 0.55 },
      { owner: 3, personality: DEFENSIVE, handicap: 0.55 },
    ],
    build: (seed = 3) =>
      generateMap({
        seed,
        cols: 4,
        rows: 7,
        land: union(blob(28, 55, 26, 60), blob(75, 55, 26, 60), blob(50, 125, 40, 30)),
        starts: [START, { owner: 2, x: 15, y: 20 }, { owner: 3, x: 85, y: 20 }],
      }),
  },
  {
    title: { fr: "Seul contre tous", en: "Alone Against All" },
    notion: {
      fr: "Trois adversaires, trois styles : agressif, opportuniste, défensif. Choisis qui affaiblir en premier.",
      en: "Three opponents, three styles: aggressive, opportunist, defensive. Choose whom to weaken first.",
    },
    auto: true,
    ais: [
      { owner: 2, personality: AGGRESSIVE, handicap: 0.55 },
      { owner: 3, personality: OPPORTUNIST, handicap: 0.55 },
      { owner: 4, personality: DEFENSIVE, handicap: 0.55 },
    ],
    build: (seed = 9) =>
      generateMap({
        seed,
        cols: 4,
        rows: 8,
        land: without(blob(50, 82, 52, 78), blob(50, 78, 14, 18)),
        starts: [
          START,
          { owner: 2, x: 12, y: 75 },
          { owner: 3, x: 88, y: 75 },
          { owner: 4, x: 50, y: 10 },
        ],
      }),
  },
];

/** Les IA d'un chapitre, handicap de production compris. */
export function makeLevelAis(def: Pick<LevelDef, "ais">): ((s: GameState, dt: number) => void)[] {
  return def.ais.map((a) =>
    makeAi({
      owner: a.owner,
      ...a.personality,
      productionMul: a.personality.productionMul * (a.handicap ?? 1),
    }),
  );
}
