import { AGGRESSIVE, DEFENSIVE, OPPORTUNIST, type Personality } from "../engine/ai";
import { LEVELS, type LevelDef, type Mask, blob, union, without } from "../engine/level";
import { type MapSpec, generateMap } from "../engine/mapgen";
import { type GameState, NEUTRAL, PLAYER } from "../engine/types";
import { type Both, pick } from "../i18n";
import { hash2 } from "../noise";
import { type Goals, type Progress, UPGRADES } from "./progress";

/**
 * L'échelle : les leçons, puis des niveaux tirés d'une graine, sans fin. Chaque niveau a une forme de carte, un nombre
 * d'adversaires, un temps à battre ; tous les cinq niveaux, une forteresse. Rien n'est enregistré : le niveau 37 est
 * le même pour tout le monde.
 */
export interface Stage extends LevelDef, Goals {
  n: number;
  boss: boolean;
  foes: number;
}

interface Shape {
  name: Both;
  cols: number;
  rows: number;
  land: Mask;
  /** points de départ possibles des adversaires, du plus évident au moins évident */
  foes: readonly { x: number; y: number }[];
}

/** Formes de cartes ; le joueur part toujours du bas. */
export const SHAPES: readonly Shape[] = [
  { name: { fr: "La Grande Plaine", en: "The Great Plain" }, cols: 4, rows: 6, land: blob(50, 82, 50, 76), foes: [{ x: 50, y: 8 }, { x: 10, y: 45 }, { x: 90, y: 45 }] },
  { name: { fr: "Les Deux Îles", en: "The Two Isles" }, cols: 4, rows: 7, land: union(blob(50, 124, 46, 38), blob(50, 36, 46, 36)), foes: [{ x: 50, y: 8 }, { x: 88, y: 40 }, { x: 12, y: 40 }] },
  { name: { fr: "L'Anneau", en: "The Ring" }, cols: 4, rows: 8, land: without(blob(50, 80, 54, 80), blob(50, 78, 16, 26)), foes: [{ x: 50, y: 8 }, { x: 90, y: 60 }, { x: 10, y: 60 }] },
  { name: { fr: "Le Sablier", en: "The Hourglass" }, cols: 4, rows: 7, land: union(blob(50, 132, 48, 36), blob(50, 26, 48, 34), blob(50, 80, 20, 34)), foes: [{ x: 50, y: 8 }, { x: 12, y: 24 }, { x: 88, y: 24 }] },
  { name: { fr: "Le Croissant", en: "The Crescent" }, cols: 4, rows: 7, land: without(blob(46, 80, 54, 78), blob(84, 76, 34, 40)), foes: [{ x: 60, y: 8 }, { x: 10, y: 60 }, { x: 14, y: 26 }] },
  { name: { fr: "L'Archipel", en: "The Archipelago" }, cols: 5, rows: 8, land: union(blob(50, 146, 30, 18), blob(18, 108, 18, 24), blob(80, 104, 20, 22), blob(48, 74, 18, 18), blob(16, 40, 18, 24), blob(82, 38, 20, 24), blob(50, 12, 24, 16)), foes: [{ x: 50, y: 8 }, { x: 84, y: 36 }, { x: 14, y: 38 }] },
  { name: { fr: "La Croisée", en: "The Crossroads" }, cols: 5, rows: 7, land: union(blob(50, 80, 20, 82), blob(50, 78, 54, 24)), foes: [{ x: 50, y: 8 }, { x: 8, y: 78 }, { x: 92, y: 78 }] },
  { name: { fr: "Le Détroit", en: "The Strait" }, cols: 4, rows: 7, land: union(blob(14, 80, 26, 84), blob(86, 80, 26, 84), blob(50, 148, 30, 16)), foes: [{ x: 86, y: 10 }, { x: 14, y: 10 }, { x: 88, y: 80 }] },
  { name: { fr: "Le Serpent", en: "The Serpent" }, cols: 5, rows: 8, land: union(blob(36, 140, 40, 22), blob(70, 106, 34, 22), blob(32, 70, 34, 22), blob(68, 34, 36, 22), blob(40, 8, 34, 14)), foes: [{ x: 30, y: 6 }, { x: 88, y: 36 }, { x: 10, y: 70 }] },
  { name: { fr: "Les Trois Royaumes", en: "The Three Realms" }, cols: 5, rows: 7, land: union(blob(24, 40, 26, 44), blob(78, 40, 26, 44), blob(50, 124, 40, 34)), foes: [{ x: 22, y: 10 }, { x: 80, y: 10 }, { x: 50, y: 60 }] },
];

const BOSS_NAMES: readonly Both[] = [
  { fr: "La Forteresse de fer", en: "The Iron Stronghold" },
  { fr: "Le Donjon noir", en: "The Black Keep" },
  { fr: "La Tour des tempêtes", en: "The Tower of Storms" },
  { fr: "La Citadelle rouge", en: "The Red Citadel" },
  { fr: "Le Bastion du nord", en: "The Northern Bastion" },
];

const STYLES: readonly Personality[] = [DEFENSIVE, AGGRESSIVE, OPPORTUNIST];

export const isBoss = (n: number): boolean => n > LEVELS.length && n % 5 === 0;

/** Force des adversaires : monte vite au début, puis de plus en plus lentement, avec un répit après chaque forteresse. */
export function threat(n: number): number {
  const k = Math.max(0, n - LEVELS.length);
  const climb = 0.5 + 0.5 * (1 - Math.exp(-k / 20)) + 0.004 * Math.max(0, k - 20);
  const breather = k > 0 && n % 5 === 1 ? -0.07 : 0;
  // les deux premières forteresses apprennent le principe ; les suivantes ne font plus de cadeau
  return climb + breather + (isBoss(n) ? (n < 20 ? -0.08 : 0.05) : 0);
}

/** Les améliorations du joueur, appliquées à une bataille de l'échelle. */
export function equip(s: GameState, up: Progress["up"]): void {
  const step = (id: Progress["up"] extends Record<infer K, number> ? K : never): number => UPGRADES.find((u) => u.id === id)!.step * up[id];
  for (const b of s.bases) if (b.owner === PLAYER) b.troops += step("garrison");
  s.productionMul[PLAYER] = 1 + step("farms");
  s.speedMul[PLAYER] = 1 + step("boots");
  s.defenseMul[PLAYER] = 1 + step("walls");
}

function mapFor(shape: Shape, seed: number, foes: number): MapSpec {
  return {
    seed,
    cols: shape.cols,
    rows: shape.rows,
    land: shape.land,
    starts: [{ owner: PLAYER, x: 50, y: 154 }, ...shape.foes.slice(0, foes).map((f, i) => ({ owner: i + 2, ...f }))],
  };
}

/** Une forteresse : l'adversaire tient déjà les territoires qui entourent son château. */
function entrench(s: GameState, owner: number, extra: number): void {
  const castle = s.bases.find((b) => b.owner === owner);
  if (!castle) return;
  castle.troops = Math.round(castle.troops * 1.3);
  for (const id of s.links[castle.id].slice(0, extra)) {
    const b = s.bases[id];
    if (b.owner !== NEUTRAL) continue;
    b.owner = owner;
    b.troops = 12;
  }
}

/** Pertes tolérées pour l'étoile « positions tenues » : plus il y a d'adversaires, plus on en concède. */
export const allowFor = (foes: number): number => 2 + foes;
/** Temps à battre : il suit la taille de la carte et le nombre d'adversaires. */
export const parFor = (territories: number, foes: number): number => Math.round((34 + territories * 3.6 + foes * 14) / 5) * 5;

function generated(n: number, up: Progress["up"] | null, seed: number, hard: number, foes: number, shape: Shape, boss: boolean): Stage {
  const offset = Math.floor(hash2(n, 3, seed) * STYLES.length);
  const make = (extra = 0): GameState => {
    const s = generateMap(mapFor(shape, seed + extra, foes));
    if (boss) entrench(s, 2, n < 20 ? 1 : 2);
    if (up) equip(s, up);
    return s;
  };
  return {
    n,
    boss,
    foes,
    title: pick(boss ? BOSS_NAMES[(n / 5) % BOSS_NAMES.length | 0] : shape.name),
    notion: "",
    par: parFor(make().bases.length, foes),
    allow: allowFor(foes),
    auto: true,
    // plusieurs adversaires s'usent entre eux : chacun est un peu plus faible
    ais: Array.from({ length: foes }, (_, i) => ({ owner: i + 2, personality: STYLES[(offset + i) % STYLES.length], handicap: hard * (foes === 1 ? 1 : foes === 2 ? 0.95 : 0.92) })),
    build: make,
  };
}

export function stage(n: number, up: Progress["up"]): Stage {
  const lesson = LEVELS[n - 1];
  if (lesson) {
    const build = (seed?: number): GameState => {
      const s = lesson.build(seed);
      equip(s, up);
      return s;
    };
    return { ...lesson, n, boss: false, title: pick(lesson.title), notion: pick(lesson.notion), foes: lesson.ais.length, par: parFor(lesson.build().bases.length, lesson.ais.length), allow: allowFor(lesson.ais.length), build };
  }
  const boss = isBoss(n);
  // on ne revoit pas la même forme deux niveaux de suite
  const shape = SHAPES[(n * 7 + Math.floor(n / SHAPES.length) * 3) % SHAPES.length];
  const foes = boss ? 1 : 1 + Math.floor(hash2(n, 1, 77) * (n < 10 ? 2 : 3));
  return generated(n, up, 1000 + n * 37, threat(n), foes, shape, boss);
}

/** Le défi du jour : même carte pour tout le monde, sans améliorations. `day` : « AAAA-MM-JJ ». */
export function dailyStage(day: string): Stage {
  const seed = [...day].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) | 0, 17) >>> 0;
  const shape = SHAPES[Math.floor(hash2(seed, 1, 5) * SHAPES.length)];
  const foes = 1 + Math.floor(hash2(seed, 2, 5) * 3);
  return generated(0, null, seed % 100000, 0.68 + hash2(seed, 3, 5) * 0.1, foes, shape, false);
}
