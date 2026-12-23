import { AGGRESSIVE, BALANCED, type Personality } from "../engine/ai";
import { type LevelDef, blob, union } from "../engine/level";
import { type MapSpec, generateMap } from "../engine/mapgen";
import { t } from "../i18n";
import { HORSE_SPEED, forcesOf, loreOf } from "./rules";
import type { Kit } from "../engine/types";
import { REGIONS, type SocietyId, type Raid, type RegionId, type WorldState, regionName, sizeOf, societyName } from "./state";

/**
 * Ce que la bataille en temps réel a besoin de savoir d'une attaque de la campagne Monde. Le moteur ne connaît
 * ni la date ni les sociétés : seulement deux forces et la taille du terrain.
 */
export interface BattleContext {
  title: string;
  notion: string;
  /** rapport de forces joueur / adversaire, puissances comprises */
  ratio: number;
  /** le joueur défend : l'adversaire se bat plus offensivement */
  defending: boolean;
  size: 1 | 2 | 3;
  seed: number;
  /** rangs des unités de chaque camp : leur allure, et la vitesse des montés */
  player: Kit;
  foe: Kit;
}

const START = { owner: 1, x: 50, y: 152 };
const FOE = { owner: 2, x: 50, y: 8 };

/** Terrains par taille de région (mêmes familles de cartes que les chapitres). */
const FIELDS: Record<1 | 2 | 3, Omit<MapSpec, "seed" | "starts">> = {
  1: { cols: 3, rows: 5, land: union(blob(50, 85, 34, 70), blob(78, 55, 16, 28)) },
  2: { cols: 4, rows: 6, land: union(blob(50, 112, 44, 40), blob(30, 55, 26, 36), blob(72, 45, 22, 30)) },
  3: { cols: 4, rows: 7, land: blob(50, 82, 50, 76) },
};

const hashOf = (s: string): number => [...s].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) | 0, 7);

const fieldOf = (area: number): 1 | 2 | 3 => (area < 130 ? 1 : area < 200 ? 2 : 3);

const kitOf = (w: WorldState, s: SocietyId | null): Kit => {
  const { foot, horse, siege } = loreOf(w, s);
  return { foot, horse, siege };
};

export function contextOf(w: WorldState, target: RegionId, sent: number): BattleContext {
  const r = REGIONS[target];
  const f = forcesOf(w, w.player, target, sent);
  return {
    title: t("world.battle", { name: regionName(target) }),
    notion: t("world.battleNote", { n: sent, def: w.troops[target], who: societyName(w.owner[target]) }),
    ratio: f.attack / f.defense,
    defending: false,
    size: fieldOf(r.area),
    seed: Math.abs((w.seed ^ hashOf(target)) | 0) % 100000,
    player: kitOf(w, w.player),
    foe: kitOf(w, w.owner[target]),
  };
}

/** La même chose quand c'est le joueur qui tient la région. */
export function defenseContext(w: WorldState, raid: Raid): BattleContext {
  const r = REGIONS[raid.target];
  const f = forcesOf(w, raid.attacker, raid.target, sizeOf(raid.forces));
  return {
    title: t("world.defense", { name: regionName(raid.target) }),
    notion: t("world.raidText", { who: societyName(raid.attacker), name: regionName(raid.target), n: sizeOf(raid.forces), def: w.troops[raid.target] }),
    ratio: f.defense / Math.max(0.01, f.attack),
    defending: true,
    size: fieldOf(r.area),
    seed: Math.abs((w.seed ^ hashOf(raid.target + raid.attacker)) | 0) % 100000,
    player: kitOf(w, w.player),
    foe: kitOf(w, raid.attacker),
  };
}

/** Troupes de départ des deux camps sur le terrain : le rapport de forces, ramené à l'échelle d'une bataille. */
export function startingForces(ratio: number): { player: number; foe: number } {
  const clamp = (n: number) => Math.min(45, Math.max(8, Math.round(n)));
  return { player: clamp(18 * Math.sqrt(ratio)), foe: clamp(18 / Math.sqrt(ratio)) };
}

/** Production de l'adversaire en bataille : un camp plus fort produit aussi davantage, pour que le rapport de forces se sente. */
export const foeHandicap = (ratio: number): number => Math.min(1.35, Math.max(0.5, 0.86 * ratio ** -0.3));

/** La bataille jouable : le joueur part toujours du même côté, qu'il attaque ou qu'il défende. */
export function battleFor(ctx: BattleContext): LevelDef {
  const forces = startingForces(ctx.ratio);
  const personality: Personality = ctx.defending ? AGGRESSIVE : BALANCED;
  return {
    title: ctx.title,
    notion: ctx.notion,
    ais: [{ owner: FOE.owner, personality, handicap: foeHandicap(ctx.ratio) }],
    auto: true,
    build: () => {
      const s = generateMap({ ...FIELDS[ctx.size], seed: ctx.seed, starts: [START, FOE] });
      for (const b of s.bases) {
        if (b.owner === START.owner) b.troops = forces.player;
        if (b.owner === FOE.owner) b.troops = forces.foe;
      }
      s.kits = { [START.owner]: ctx.player, [FOE.owner]: ctx.foe };
      for (const [owner, kit] of Object.entries(s.kits)) s.speedMul[Number(owner)] = 1 + HORSE_SPEED * (kit.horse - 1);
      return s;
    },
  };
}
