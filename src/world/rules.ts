import { t } from "../i18n";
import { formatYear, nextYear } from "./calendar";
import {
  LORES,
  type Lore,
  type LoreId,
  NEW_GAME_YEAR,
  REGIONS,
  type Raid,
  type RegionId,
  SAVE_VERSION,
  type SocietyId,
  THEATRE,
  type WorldEvent,
  type WorldState,
  draw,
  noLore,
  regionName,
  regionsOf,
  societies,
  societyName,
  troopsOf,
} from "./state";

/*
 * Règles de la campagne Monde. Tout ce qui est chiffré ici est une HYPOTHÈSE D'ÉQUILIBRAGE,
 * pas une donnée historique : les « troupes » sont une abstraction (ni effectifs réels, ni types d'unités).
 * Les mêmes règles valent pour le joueur et pour les autres sociétés.
 */

export const RIVALS = 4;
const LOG_KEEP = 40;

/** Troupes que nourrit une région, sans savoir particulier : la taille compte, mais une géante ne vaut pas quatre petites. */
export const baseCapacity = (id: RegionId): number => Math.round(40 + 2.8 * Math.sqrt(REGIONS[id].area));
/** Ce que chaque niveau de savoir apporte. */
export const LORE_FIELDS = 0.15;
export const LORE_TOOLS = 0.15;
export const LORE_COUNCIL = 0.07;
export const LORE_MAX = 6;

export const loreOf = (w: WorldState, s: SocietyId | null): Lore => (s === null ? noLore() : (w.lore[s] ??= noLore()));
export const capacityOf = (w: WorldState, id: RegionId): number => Math.round(baseCapacity(id) * (1 + LORE_FIELDS * loreOf(w, w.owner[id]).fields));
const NEUTRAL_START = 0.3;
const SOCIETY_START = 1;
/** Part de l'écart à la capacité regagnée à chaque tour (les communautés locales plafonnent à NEUTRAL_CAP de la capacité). */
const NEUTRAL_CAP = 0.5;
const GROWTH = 0.26;
const NEUTRAL_GROWTH = 0.06;
/** Part de l'excédent perdue par tour. */
const DECAY = 0.4;

/** Cohésion : au-delà de quelques régions, les distances ralentissent la levée des troupes. Vaut pour toutes les sociétés. */
export const cohesion = (regions: number): number => 1 / (1 + 0.09 * Math.max(0, regions - 4));

/** Puissance d'une société : 1 au départ, plus ce que lui apporte son outillage. */
export const powerOf = (w: WorldState, s: SocietyId | null): number => 1 + LORE_TOOLS * loreOf(w, s).tools;

/* ---------- savoirs ---------- */

/** Points de savoir gagnés par tour : les idées circulent mieux dans un grand territoire, mais de moins en moins. */
export const loreGain = (w: WorldState, s: SocietyId): number => 2 + Math.floor(Math.sqrt(regionsOf(w, s).length) * 1.5);
export const loreCost = (level: number): number => 6 + 5 * level;
export function canLearn(w: WorldState, s: SocietyId, id: LoreId): boolean {
  const l = loreOf(w, s);
  return w.status === "playing" && l[id] < LORE_MAX && l.points >= loreCost(l[id]);
}
export function learn(w: WorldState, s: SocietyId, id: LoreId): boolean {
  if (!canLearn(w, s, id)) return false;
  const l = loreOf(w, s);
  l.points -= loreCost(l[id]);
  l[id]++;
  if (s === w.player) say(w, t("world.log.lore", { name: t(`lore.${id}`), n: l[id] }));
  return true;
}

export const MAX_CHANCE = 0.9;
export const MIN_CHANCE = 0.05;
const STEEPNESS = 1.6;

/**
 * Chance de prendre une région : ne dépend que du rapport de forces (troupes envoyées × puissance, contre
 * défenseurs × puissance). À forces égales 50 %, à 2 contre 1 environ 75 %, à 10 contre 1 le plafond de 90 % :
 * rien n'est jamais garanti. C'est la probabilité réellement tirée en résolution automatique.
 */
export function winChance(sent: number, defenders: number, attackPower = 1, defensePower = 1): number {
  if (sent <= 0) return 0;
  const ratio = (sent * attackPower) / (Math.max(1, defenders) * defensePower);
  const p = ratio ** STEEPNESS / (1 + ratio ** STEEPNESS);
  return Math.min(MAX_CHANCE, Math.max(MIN_CHANCE, p));
}

export function chanceOf(w: WorldState, attacker: SocietyId, target: RegionId, sent: number): number {
  return winChance(sent, w.troops[target], powerOf(w, attacker), powerOf(w, w.owner[target]));
}

/** Troupes disponibles dans une région : un gardien reste toujours, et celles qui ont combattu ce tour se reposent. */
const spare = (w: WorldState, id: RegionId): number => Math.max(0, w.troops[id] - 1 - (w.spent[id] ?? 0));
/** Troupes qu'une société peut envoyer : tout son territoire y contribue. */
export const available = (w: WorldState, s: SocietyId): number => regionsOf(w, s).reduce((n, id) => n + spare(w, id), 0);

/** Régions qu'une société peut attaquer : voisines de son territoire. */
export function targetsOf(w: WorldState, s: SocietyId): RegionId[] {
  const out = new Set<RegionId>();
  for (const id of regionsOf(w, s)) for (const n of REGIONS[id].neighbors) if (w.owner[n] !== s) out.add(n);
  return [...out];
}

export function newWorld(start: RegionId, seed = (Math.random() * 2 ** 31) | 0): WorldState {
  if (!REGIONS[start]) throw new Error(`région inconnue : ${start}`);
  const w: WorldState = {
    version: SAVE_VERSION,
    theatre: THEATRE.id,
    year: NEW_GAME_YEAR,
    turn: 0,
    seed,
    player: start,
    rivals: [],
    owner: Object.fromEntries(THEATRE.regions.map((r) => [r.id, null])),
    troops: Object.fromEntries(THEATRE.regions.map((r) => [r.id, Math.round(baseCapacity(r.id) * NEUTRAL_START)])),
    spent: {},
    lore: {},
    raids: [],
    status: "playing",
    log: [],
  };
  // les autres sociétés naissent loin du joueur et loin les unes des autres
  const homes = [start];
  const far = (id: RegionId) => Math.min(...homes.map((h) => Math.hypot(REGIONS[id].x - REGIONS[h].x, REGIONS[id].y - REGIONS[h].y)));
  for (let i = 0; i < RIVALS; i++) {
    const free = THEATRE.regions.map((r) => r.id).filter((id) => !homes.includes(id));
    free.sort((a, b) => far(b) + draw(w) * 6 - (far(a) + draw(w) * 6));
    homes.push(free[0]);
  }
  w.rivals = homes.slice(1);
  for (const h of homes) {
    w.owner[h] = h;
    w.troops[h] = Math.round(baseCapacity(h) * SOCIETY_START);
    w.lore[h] = noLore();
  }
  say(w, t("world.log.start", { year: formatYear(w.year), name: regionName(start) }));
  return w;
}

function say(w: WorldState, line: string): string {
  w.log.push(line);
  if (w.log.length > LOG_KEEP) w.log.splice(0, w.log.length - LOG_KEEP);
  return line;
}

/** Retire `n` troupes à une société, au prorata de ce que chaque région peut donner. */
function withdraw(w: WorldState, s: SocietyId, n: number): void {
  const ids = regionsOf(w, s).sort((a, b) => w.troops[b] - w.troops[a]);
  const total = available(w, s);
  let left = n;
  for (const id of ids) {
    const take = Math.min(left, spare(w, id), Math.ceil((n * spare(w, id)) / total));
    w.troops[id] -= take;
    left -= take;
  }
  for (const id of ids) {
    if (left <= 0) break;
    const take = Math.min(left, spare(w, id));
    w.troops[id] -= take;
    left -= take;
  }
}

/**
 * Applique une attaque dont l'issue est connue (tirée au sort en automatique, ou jouée en bataille).
 * Les pertes sont tirées avec le hasard de la partie.
 */
export function applyAttack(w: WorldState, attacker: SocietyId, target: RegionId, sent: number, won: boolean): WorldEvent {
  const defender = w.owner[target];
  const defenders = w.troops[target];
  const chance = chanceOf(w, attacker, target, sent);
  withdraw(w, attacker, sent);
  if (won) {
    const lost = Math.min(sent - 1, Math.round(defenders * (0.5 + 0.5 * draw(w))));
    w.owner[target] = attacker;
    w.troops[target] = sent - lost;
    w.spent[target] = w.troops[target]; // l'armée victorieuse s'installe : elle repartira au tour suivant
  } else {
    const lost = Math.round(sent * (0.5 + 0.4 * draw(w)));
    w.troops[target] = Math.max(1, defenders - Math.round(Math.min(defenders * 0.6, sent * 0.3) * draw(w)));
    // les survivants rentrent dans la région de l'attaquant la plus proche de la cible
    const home = regionsOf(w, attacker).sort((a, b) => dist(a, target) - dist(b, target))[0];
    if (home) {
      w.troops[home] += sent - lost;
      w.spent[home] = (w.spent[home] ?? 0) + sent - lost;
    }
  }
  return { attacker, target, defender, sent, chance, won };
}

const dist = (a: RegionId, b: RegionId): number => Math.hypot(REGIONS[a].x - REGIONS[b].x, REGIONS[a].y - REGIONS[b].y);

/** Résolution automatique : l'issue est tirée avec exactement la chance affichée. */
export function autoAttack(w: WorldState, attacker: SocietyId, target: RegionId, sent: number): WorldEvent {
  const won = draw(w) < chanceOf(w, attacker, target, sent);
  return applyAttack(w, attacker, target, sent, won);
}

export const canAttack = (w: WorldState, s: SocietyId, target: RegionId, sent: number): boolean =>
  w.status === "playing" && w.raids.length === 0 && w.owner[target] !== s && targetsOf(w, s).includes(target) && sent >= 1 && sent <= available(w, s);

function describe(w: WorldState, e: WorldEvent): string {
  const who = e.attacker === w.player ? t("world.yours") : societyName(e.attacker);
  const vars = { who, name: regionName(e.target), n: e.sent };
  if (e.defender === w.player) return t(e.won ? "world.log.tookYours" : "world.log.held", vars);
  return t(e.won ? "world.log.took" : "world.log.failed", vars);
}

/** Le joueur attaque. `won` vient de la bataille jouée ; absent, l'attaque est résolue automatiquement. */
export function playerAttack(w: WorldState, target: RegionId, sent: number, won?: boolean): WorldEvent | null {
  if (!canAttack(w, w.player, target, sent)) return null;
  const e = won === undefined ? autoAttack(w, w.player, target, sent) : applyAttack(w, w.player, target, sent, won);
  say(w, describe(w, e));
  return e;
}

/** Attaques qu'une autre société peut lancer par tour (le joueur, lui, n'est limité que par ses troupes). */
const RIVAL_ATTACKS = 2;

/** Une autre société choisit une attaque : parmi les plus sûres, et seulement si elle est assez favorable. */
function rivalPlan(w: WorldState, s: SocietyId): Raid | null {
  const sent = Math.floor(available(w, s) * 0.6);
  if (sent < 1) return null;
  const best = targetsOf(w, s)
    .map((id) => ({ id, p: chanceOf(w, s, id, sent), k: draw(w) * 0.2 }))
    .sort((a, b) => b.p + b.k - a.p - a.k)[0];
  if (!best || best.p < 0.6 || draw(w) > 0.7) return null;
  return { attacker: s, target: best.id, sent };
}

/** Une autre société dépense ses points de savoir : ce qu'elle a de moins avancé d'abord, le hasard départage. */
function rivalLearn(w: WorldState, s: SocietyId): void {
  const l = loreOf(w, s);
  const pick = [...LORES].map((id) => ({ id, k: l[id] + draw(w) * 0.9 })).sort((a, b) => a.k - b.k)[0].id;
  learn(w, s, pick);
}

/** Chance qu'a le joueur de tenir la région, si la défense est résolue automatiquement. */
export const holdChance = (w: WorldState, r: Raid): number => 1 - chanceOf(w, r.attacker, r.target, r.sent);

/** Tranche une attaque contre le joueur. `held` vient de la bataille jouée ; absent, le sort décide avec la chance affichée. */
export function settleRaid(w: WorldState, held?: boolean): WorldEvent | null {
  const r = w.raids.shift();
  if (!r || w.owner[r.target] !== w.player) return null;
  const e = held === undefined ? autoAttack(w, r.attacker, r.target, r.sent) : applyAttack(w, r.attacker, r.target, r.sent, !held);
  say(w, describe(w, e));
  if (regionsOf(w, w.player).length === 0) w.status = "lost";
  return e;
}

export interface TurnReport {
  events: WorldEvent[];
  lines: string[];
  /** années écoulées pendant ce tour */
  years: number;
}

/**
 * Fin du tour : les autres sociétés agissent, tout le monde apprend, les troupes se refont, la date avance selon le
 * calendrier. Les attaques contre le joueur ne sont pas résolues ici : elles attendent sa réponse dans `raids`.
 */
export function endTurn(w: WorldState): TurnReport {
  const r: TurnReport = { events: [], lines: [], years: 0 };
  while (w.raids.length) settleRaid(w); // sans réponse du joueur, sa défense est automatique
  if (w.status !== "playing") return r;
  w.spent = {};
  const raids: Raid[] = [];
  for (const s of societies(w).sort()) {
    if (s === w.player || regionsOf(w, s).length === 0) continue;
    rivalLearn(w, s);
    for (let k = 0; k < RIVAL_ATTACKS; k++) {
      const plan = rivalPlan(w, s);
      if (!plan) break;
      if (w.owner[plan.target] === w.player) {
        if (!raids.some((x) => x.target === plan.target)) raids.push(plan);
        break; // une seule armée à la fois contre le joueur
      }
      const e = autoAttack(w, s, plan.target, plan.sent);
      r.events.push(e);
      if (e.won) r.lines.push(say(w, describe(w, e))); // la chronique ne retient que ce qui change la carte
    }
  }
  for (const s of societies(w)) loreOf(w, s).points += loreGain(w, s);
  const held = new Map(societies(w).map((s) => [s, cohesion(regionsOf(w, s).length)]));
  for (const id of Object.keys(w.troops)) {
    const owner = w.owner[id];
    const cap = capacityOf(w, id) * (owner === null ? NEUTRAL_CAP : 1);
    // une région ne nourrit pas durablement plus que sa capacité : les grandes armées fondent si elles stationnent
    if (w.troops[id] > cap) w.troops[id] -= Math.floor((w.troops[id] - cap) * DECAY);
    else w.troops[id] += Math.ceil((cap - w.troops[id]) * (owner === null ? NEUTRAL_GROWTH : (GROWTH + LORE_COUNCIL * loreOf(w, owner).council) * held.get(owner)!));
  }
  const before = w.year;
  w.year = nextYear(w.year);
  r.years = w.year - before;
  w.turn++;
  w.spent = {};
  w.raids = raids;
  const mine = regionsOf(w, w.player).length;
  if (mine === 0) w.status = "lost";
  else if (mine === THEATRE.regions.length) w.status = "won";
  r.lines.push(say(w, t("world.log.time", { year: formatYear(w.year), n: r.years })));
  return r;
}

export { troopsOf };

export const serialize = (w: WorldState): string => JSON.stringify(w);

/** Relit une sauvegarde Monde ; null si absente, illisible, d'un autre théâtre ou d'une version inconnue. */
export function deserialize(raw: string | null): WorldState | null {
  if (!raw) return null;
  try {
    const w = JSON.parse(raw) as WorldState;
    // version 1 : ni savoirs, ni repos des troupes, ni défense jouée ; tout le monde repart sans savoir, à égalité
    if ((w.version as number) === 1) Object.assign(w, { version: SAVE_VERSION, spent: {}, lore: {}, raids: [] });
    const ids = Object.keys(REGIONS);
    const ok =
      w.version === SAVE_VERSION &&
      w.theatre === THEATRE.id &&
      Number.isInteger(w.year) &&
      Number.isInteger(w.turn) &&
      ids.every((id) => id in w.owner && Number.isFinite(w.troops?.[id])) &&
      ["playing", "won", "lost"].includes(w.status) &&
      [w.rivals, w.log, w.raids].every(Array.isArray) &&
      typeof w.lore === "object" &&
      typeof w.spent === "object";
    return ok ? w : null;
  } catch {
    return null;
  }
}
