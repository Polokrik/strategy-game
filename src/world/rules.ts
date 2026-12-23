import { t } from "../i18n";
import { LAST_YEAR, ageAt, formatYear, nextYear } from "./calendar";
import { bond, bound, diplomacyTurn, soured, supportOf } from "./diplomacy";
import {
  CONTINENTS,
  type ContinentId,
  type Forces,
  LINES,
  LORES,
  type LineId,
  type Lore,
  type LoreId,
  NEW_GAME_YEAR,
  REGIONS,
  type Raid,
  type RegionId,
  SAVE_VERSION,
  type SocietyId,
  THEATRES,
  type WorldEvent,
  type WorldState,
  draw,
  noLore,
  regionName,
  regionsOf,
  sizeOf,
  theatreOf,
  theatreWith,
  societies,
  societyName,
  troopsOf,
} from "./state";

/*
 * Règles de la campagne Monde. Tout ce qui est chiffré ici est une HYPOTHÈSE D'ÉQUILIBRAGE,
 * pas une donnée historique : les « troupes » sont une abstraction (ni effectifs réels, ni types d'unités).
 * Les mêmes règles valent pour le joueur et pour les autres sociétés.
 */

const LOG_KEEP = 40;

/** Troupes que nourrit une région, sans savoir particulier : la taille compte, mais une géante ne vaut pas quatre petites. */
export const baseCapacity = (id: RegionId): number => Math.round(40 + 2.8 * Math.sqrt(REGIONS[id].area));
/** Ce que chaque niveau de savoir apporte. */
export const LORE_FIELDS = 0.15;
export const LORE_COUNCIL = 0.07;
export const LORE_MAX = 6;

export const loreOf = (w: WorldState, s: SocietyId | null): Lore => (s === null ? noLore() : (w.lore[s] ??= noLore()));
export const capacityOf = (w: WorldState, id: RegionId): number => Math.round(baseCapacity(id) * (1 + LORE_FIELDS * loreOf(w, w.owner[id]).fields));
const NEUTRAL_START = 0.5;
const SOCIETY_START = 1.5;
/** Écart voulu entre deux foyers, en part de celui d'une répartition parfaitement régulière. */
const HOME_SPACING = 0.5;
/** Part de l'écart à la capacité regagnée à chaque tour (les communautés locales plafonnent à NEUTRAL_CAP de la capacité). */
const NEUTRAL_CAP = 0.9;
const GROWTH = 0.26;
const NEUTRAL_GROWTH = 0.06;
/** Part de l'excédent perdue par tour : une armée regroupée tient quelques tours, pas des siècles. */
const DECAY = 0.2;

/** Cohésion : au-delà de quelques régions, les distances ralentissent la levée des troupes. Vaut pour toutes les sociétés. */
export const cohesion = (regions: number, strain = 0.09): number => 1 / (1 + strain * Math.max(0, regions - 4));
const cohesionOf = (w: WorldState, s: SocietyId): number => cohesion(regionsOf(w, s).length, theatreOf(w).strain);

/** Ce que la région gagnera (ou perdra) de troupes au prochain tour, à effectif égal : c'est ce que montre sa fiche. */
export function growthOf(w: WorldState, id: RegionId, held?: number): number {
  const owner = w.owner[id];
  const cap = capacityOf(w, id) * (owner === null ? NEUTRAL_CAP : 1);
  // une région ne nourrit pas durablement plus que sa capacité : les grandes armées fondent si elles stationnent
  if (w.troops[id] > cap) return -Math.floor((w.troops[id] - cap) * DECAY);
  const rate = owner === null ? NEUTRAL_GROWTH : (GROWTH + LORE_COUNCIL * loreOf(w, owner).council) * (held ?? cohesionOf(w, owner));
  return Math.ceil((cap - w.troops[id]) * rate);
}

/* ---------- unités : chaque lignée a un seul rôle, qui grandit d'un rang par âge ---------- */

/** Fantassins : résistance de toutes les régions. Tir et siège : force des attaques. Par rang au-delà du premier. */
export const FOOT_DEFENSE = 0.2;
export const SIEGE_ATTACK = 0.2;
/** Montés : part des pertes évitée quand le peuple attaque, et vitesse sur le champ de bataille. */
export const HORSE_SPARED = 0.09;
export const HORSE_SPEED = 0.06;
/** Les communautés locales suivent le mouvement, à moitié : elles échangent, sans pouvoir commun pour s'équiper. */
const NEUTRAL_DEFENSE = 0.1;

export const attackOf = (w: WorldState, s: SocietyId): number => 1 + SIEGE_ATTACK * (loreOf(w, s).siege - 1);
export const defenseOf = (w: WorldState, s: SocietyId | null): number =>
  s === null ? 1 + NEUTRAL_DEFENSE * (ageAt(w.year) - 1) : 1 + FOOT_DEFENSE * (loreOf(w, s).foot - 1);
export const sparedOf = (w: WorldState, s: SocietyId): number => HORSE_SPARED * (loreOf(w, s).horse - 1);
export const isLine = (id: LoreId): id is LineId => (LINES as readonly LoreId[]).includes(id);
/** Rang maximal : l'âge en cours pour une lignée, un plafond fixe pour le reste. */
export const loreCap = (w: WorldState, id: LoreId): number => (isLine(id) ? ageAt(w.year) : LORE_MAX);

/** Forces en présence, équipement et alliés compris : c'est leur rapport qui fait la chance, et la bataille jouée. */
export function forcesOf(w: WorldState, attacker: SocietyId, target: RegionId, sent: number): { attack: number; defense: number } {
  const defender = w.owner[target];
  return {
    attack: (sent > 0 ? sent + supportOf(w, attacker, target, defender) : 0) * attackOf(w, attacker),
    defense: (Math.max(1, w.troops[target]) + (defender === null ? 0 : supportOf(w, defender, target, attacker))) * defenseOf(w, defender),
  };
}

/* ---------- savoirs ---------- */

/** Continents entièrement tenus par une société (théâtre mondial) : chacun lui apporte du savoir à chaque tour. */
export const CONTINENT_LORE = 3;
export const continentsOf = (w: WorldState, s: SocietyId): ContinentId[] =>
  w.theatre !== "monde" ? [] : (Object.keys(CONTINENTS) as ContinentId[]).filter((k) => CONTINENTS[k].every((id) => w.owner[id] === s));
/** Points de savoir gagnés par tour : les idées circulent mieux dans un grand territoire, mais de moins en moins. */
export const loreGain = (w: WorldState, s: SocietyId): number =>
  2 + Math.floor(Math.sqrt(regionsOf(w, s).length) * 1.5) + CONTINENT_LORE * continentsOf(w, s).length;
/** Prix du niveau suivant. Une lignée coûte plus cher : elle change le combat. */
export const loreCost = (level: number, id: LoreId = "fields"): number => (isLine(id) ? 8 + 6 * level : 6 + 5 * level);
/** Nom d'une unité, selon sa lignée et son rang. */
export const unitKey = (id: LineId, rank: number) => `unit.${id}.${rank as 1 | 2 | 3 | 4 | 5 | 6}` as const;
export function canLearn(w: WorldState, s: SocietyId, id: LoreId): boolean {
  const l = loreOf(w, s);
  return w.status === "playing" && l[id] < loreCap(w, id) && l.points >= loreCost(l[id], id);
}
export function learn(w: WorldState, s: SocietyId, id: LoreId): boolean {
  if (!canLearn(w, s, id)) return false;
  const l = loreOf(w, s);
  l.points -= loreCost(l[id], id);
  l[id]++;
  if (s === w.player) say(w, isLine(id) ? t("world.log.unit", { name: t(unitKey(id, l[id])) }) : t("world.log.lore", { name: t(`lore.${id}`), n: l[id] }));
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
  const ratio = (sent * attackPower) / (Math.max(0.01, defenders) * defensePower);
  const p = ratio ** STEEPNESS / (1 + ratio ** STEEPNESS);
  return Math.min(MAX_CHANCE, Math.max(MIN_CHANCE, p));
}

export function chanceOf(w: WorldState, attacker: SocietyId, target: RegionId, sent: number): number {
  if (sent <= 0) return 0;
  const f = forcesOf(w, attacker, target, sent);
  return winChance(f.attack, f.defense);
}

/* ---------- déplacements : toute troupe est quelque part, et n'agit qu'une fois par tour ---------- */

/** Troupes disponibles dans une région : un gardien reste toujours, et celles qui ont marché ou combattu ce tour se reposent. */
export const spareOf = (w: WorldState, id: RegionId): number => Math.max(0, w.troops[id] - 1 - (w.spent[id] ?? 0));

/** Chemin le plus court de `from` vers une région qui convient, en ne traversant que les terres de son peuple. */
function path(w: WorldState, from: RegionId, fits: (id: RegionId) => boolean): RegionId[] | null {
  const s = w.owner[from];
  const prev = new Map<RegionId, RegionId | null>([[from, null]]);
  const todo = [from];
  for (let i = 0; i < todo.length; i++) {
    const id = todo[i];
    if (id !== from && fits(id)) {
      const out: RegionId[] = [];
      for (let k: RegionId | null = id; k; k = prev.get(k)!) out.unshift(k);
      return out;
    }
    for (const n of REGIONS[id].neighbors) if (!prev.has(n) && w.owner[n] === s) (prev.set(n, id), todo.push(n));
  }
  return null;
}
/** Les régions traversées pour aller de l'une à l'autre, pour dessiner le trajet. */
export const routeOf = (w: WorldState, from: RegionId, to: RegionId): RegionId[] => path(w, from, (n) => n === to) ?? [from, to];
/** Une région est au front si elle touche une terre qui n'est pas à son peuple. */
export const atFront = (w: WorldState, id: RegionId): boolean => REGIONS[id].neighbors.some((n) => w.owner[n] !== w.owner[id]);
/** La région du front la plus proche, pour les réserves de l'arrière. */
export const nearestFront = (w: WorldState, id: RegionId): RegionId | null => path(w, id, (n) => atFront(w, n))?.at(-1) ?? null;

export const canMarch = (w: WorldState, from: RegionId, to: RegionId): boolean =>
  from !== to && w.owner[from] !== null && w.owner[from] === w.owner[to] && path(w, from, (n) => n === to) !== null;

/** Déplace des troupes d'une région à une autre du même peuple, d'un trait. Elles se reposent jusqu'au tour suivant. */
export function march(w: WorldState, from: RegionId, to: RegionId, n: number): boolean {
  if (n < 1 || n > spareOf(w, from) || !canMarch(w, from, to)) return false;
  w.troops[from] -= n;
  w.troops[to] += n;
  w.spent[to] = (w.spent[to] ?? 0) + n;
  return true;
}

/** Part de la capacité qu'un flux laisse derrière lui. */
export const FLOW_KEEP = 0.25;
/** Ce qu'un flux enverrait ce tour : tout ce qui dépasse la garde. */
export const surplusOf = (w: WorldState, id: RegionId): number => Math.max(0, Math.min(spareOf(w, id), w.troops[id] - Math.ceil(capacityOf(w, id) * FLOW_KEEP)));

export interface Move {
  from: RegionId;
  to: RegionId;
  n: number;
}
/** Les flux du joueur pour ce tour : ceux qu'il a tracés, puis les réserves de l'arrière s'il les a mises en route. */
export function plannedMoves(w: WorldState): Move[] {
  const out: Move[] = [];
  for (const from of regionsOf(w, w.player)) {
    const to = w.flows[from] ?? (w.reserves && !atFront(w, from) ? nearestFront(w, from) : null);
    const n = surplusOf(w, from);
    if (to && n > 0 && canMarch(w, from, to)) out.push({ from, to, n });
  }
  return out;
}
/** Trace un flux, ou l'efface avec `null`. */
export function setFlow(w: WorldState, from: RegionId, to: RegionId | null): boolean {
  if (to === null) return delete w.flows[from];
  if (!canMarch(w, from, to)) return false;
  if (w.flows[to] === from) delete w.flows[to]; // un aller-retour ne ferait que fatiguer les troupes
  w.flows[from] = to;
  return true;
}
/** Un flux ne survit ni à la perte de son départ, ni à celle de sa destination. */
function pruneFlows(w: WorldState): void {
  for (const [from, to] of Object.entries(w.flows)) if (w.owner[from] !== w.player || w.owner[to] !== w.player) delete w.flows[from];
}

/* ---------- attaques ---------- */

/** Régions d'où une société peut frapper la cible : ses voisines, si elles ont des troupes fraîches. */
export const sourcesFor = (w: WorldState, s: SocietyId, target: RegionId): RegionId[] =>
  REGIONS[target].neighbors.filter((id) => w.owner[id] === s && spareOf(w, id) > 0).sort((a, b) => spareOf(w, b) - spareOf(w, a));
/** Troupes que ces régions peuvent engager ensemble. */
export const muster = (w: WorldState, ids: readonly RegionId[]): number => ids.reduce((n, id) => n + spareOf(w, id), 0);

/** Effectif raisonnable contre une cible : de quoi être nettement favori, sans vider ses régions. */
export function enough(w: WorldState, s: SocietyId, target: RegionId, max: number): number {
  for (let n = 1; n < max; n++) if (chanceOf(w, s, target, n) >= 0.85) return n;
  return max;
}

/** Répartit `n` troupes entre des régions, au prorata de ce que chacune peut donner. */
export function split(w: WorldState, ids: readonly RegionId[], n: number): Forces {
  const total = muster(w, ids);
  let left = Math.min(n, total);
  const out = [...ids].sort((a, b) => spareOf(w, b) - spareOf(w, a)).map((id): [RegionId, number] => {
    const k = Math.min(left, Math.ceil((n * spareOf(w, id)) / Math.max(1, total)), spareOf(w, id));
    left -= k;
    return [id, k];
  });
  return out.filter(([, k]) => k > 0);
}

/** Régions qu'une société peut attaquer : voisines de son territoire, et à personne avec qui elle a un accord. */
export function targetsOf(w: WorldState, s: SocietyId): RegionId[] {
  const out = new Set<RegionId>();
  for (const id of regionsOf(w, s)) for (const n of REGIONS[id].neighbors) if (w.owner[n] !== s && !bound(w, s, w.owner[n])) out.add(n);
  return [...out];
}

export function newWorld(start: RegionId, seed = (Math.random() * 2 ** 31) | 0): WorldState {
  if (!REGIONS[start]) throw new Error(`région inconnue : ${start}`);
  const th = theatreWith(start);
  const w: WorldState = {
    version: SAVE_VERSION,
    theatre: th.id,
    year: NEW_GAME_YEAR,
    turn: 0,
    seed,
    player: start,
    rivals: [],
    owner: Object.fromEntries(th.regions.map((r) => [r.id, null])),
    troops: Object.fromEntries(th.regions.map((r) => [r.id, Math.round(baseCapacity(r.id) * NEUTRAL_START)])),
    spent: {},
    flows: {},
    reserves: false,
    lore: {},
    pacts: [],
    trust: {},
    offers: [],
    asked: {},
    raids: [],
    status: "playing",
    log: [],
  };
  // les autres sociétés naissent loin du joueur et loin les unes des autres
  const homes = [start];
  const far = (id: RegionId) => Math.min(...homes.map((h) => Math.hypot(REGIONS[id].x - REGIONS[h].x, REGIONS[id].y - REGIONS[h].y)));
  for (let i = 0; i < th.rivals; i++) {
    const free = th.regions.map((r) => r.id).filter((id) => !homes.includes(id));
    // assez loin suffit : au-delà, toutes les places se valent, sinon chacun naîtrait au bord du monde sans jamais croiser personne
    const room = Math.sqrt((th.width * th.height) / (th.rivals + 1)) * HOME_SPACING;
    const score = new Map(free.map((id) => [id, Math.min(room, far(id)) + draw(w) * 6 + Math.min(4, REGIONS[id].neighbors.length)]));
    homes.push(free.reduce((a, b) => (score.get(b)! > score.get(a)! ? b : a)));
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

export function say(w: WorldState, line: string): string {
  w.log.push(line);
  if (w.log.length > LOG_KEEP) w.log.splice(0, w.log.length - LOG_KEEP);
  return line;
}

/**
 * Applique une attaque dont l'issue est connue (tirée au sort en automatique, ou jouée en bataille).
 * Les pertes sont tirées avec le hasard de la partie.
 */
export function applyAttack(w: WorldState, attacker: SocietyId, target: RegionId, forces: Forces, won: boolean): WorldEvent {
  const defender = w.owner[target];
  const defenders = w.troops[target];
  const sent = sizeOf(forces);
  const chance = chanceOf(w, attacker, target, sent);
  const from = [...forces].sort((a, b) => b[1] - a[1])[0][0];
  for (const [id, n] of forces) w.troops[id] -= n;
  if (won) {
    const lost = Math.min(sent - 1, Math.round(defenders * (0.5 + 0.5 * draw(w)) * (1 - sparedOf(w, attacker))));
    w.owner[target] = attacker;
    w.troops[target] = sent - lost;
    w.spent[target] = w.troops[target]; // l'armée victorieuse s'installe : elle repartira au tour suivant
  } else {
    const lost = Math.round(sent * (0.5 + 0.4 * draw(w)) * (1 - sparedOf(w, attacker)));
    w.troops[target] = Math.max(1, defenders - Math.round(Math.min(defenders * 0.6, sent * 0.3) * draw(w)));
    // les survivants rentrent là d'où venait le gros de l'armée
    w.troops[from] += sent - lost;
    w.spent[from] = (w.spent[from] ?? 0) + sent - lost;
  }
  pruneFlows(w);
  return { attacker, target, from, defender, sent, chance, won };
}

/** Résolution automatique : l'issue est tirée avec exactement la chance affichée. */
export function autoAttack(w: WorldState, attacker: SocietyId, target: RegionId, forces: Forces): WorldEvent {
  const won = draw(w) < chanceOf(w, attacker, target, sizeOf(forces));
  return applyAttack(w, attacker, target, forces, won);
}

export const canAttack = (w: WorldState, s: SocietyId, target: RegionId, forces: Forces): boolean =>
  w.status === "playing" &&
  w.raids.length === 0 &&
  w.offers.length === 0 &&
  w.owner[target] !== s &&
  !bound(w, s, w.owner[target]) &&
  sizeOf(forces) >= 1 &&
  forces.every(([id, n]) => w.owner[id] === s && REGIONS[id].neighbors.includes(target) && n <= spareOf(w, id));

function describe(w: WorldState, e: WorldEvent): string {
  const who = e.attacker === w.player ? t("world.yours") : societyName(e.attacker);
  const vars = { who, name: regionName(e.target), n: e.sent };
  if (e.defender === w.player) return t(e.won ? "world.log.tookYours" : "world.log.held", vars);
  return t(e.won ? "world.log.took" : "world.log.failed", vars);
}

/** Le joueur attaque. `won` vient de la bataille jouée ; absent, l'attaque est résolue automatiquement. */
export function playerAttack(w: WorldState, target: RegionId, forces: Forces, won?: boolean): WorldEvent | null {
  if (!canAttack(w, w.player, target, forces)) return null;
  const e = won === undefined ? autoAttack(w, w.player, target, forces) : applyAttack(w, w.player, target, forces, won);
  say(w, describe(w, e));
  soured(w, e.defender);
  judge(w);
  return e;
}

/** Attaques qu'une autre société peut lancer par tour : un grand peuple agit sur plus de fronts, comme le joueur. */
const RIVAL_ATTACKS = 2;
const RIVAL_REACH = 8;
/** Attaques contre le joueur au même tour : au-delà, répondre à chacune deviendrait une corvée. */
export const MAX_RAIDS = 2;

/** Une autre société choisit une attaque : parmi les plus sûres, et seulement si elle est assez favorable. */
function rivalPlan(w: WorldState, s: SocietyId, spared: boolean): Raid | null {
  const best = targetsOf(w, s)
    .filter((id) => !spared || w.owner[id] !== w.player)
    .map((id) => {
      const from = sourcesFor(w, s, id);
      const forces = split(w, from, Math.floor(muster(w, from) * 0.8));
      return { id, forces, p: chanceOf(w, s, id, sizeOf(forces)), k: draw(w) * 0.2 };
    })
    .sort((a, b) => b.p + b.k - a.p - a.k)[0];
  if (!best || best.p < 0.6 || sizeOf(best.forces) < 1 || draw(w) > 0.7) return null;
  return { attacker: s, target: best.id, forces: best.forces };
}

/** Une autre société fait monter ses réserves : l'arrière envoie son surplus au front le plus proche. */
function rivalMarch(w: WorldState, s: SocietyId): void {
  for (const id of regionsOf(w, s)) {
    if (atFront(w, id)) continue;
    const to = nearestFront(w, id);
    if (to) march(w, id, to, surplusOf(w, id));
  }
}

/** Une autre société dépense ses points de savoir : ce qu'elle a de moins avancé d'abord, le hasard départage. */
function rivalLearn(w: WorldState, s: SocietyId): void {
  const l = loreOf(w, s);
  const open = LORES.filter((id) => l[id] < loreCap(w, id)).map((id) => ({ id, k: l[id] - (isLine(id) ? 1 : 0) + draw(w) * 1.5 }));
  const pick = open.sort((a, b) => a.k - b.k)[0];
  if (pick) learn(w, s, pick.id);
}

/** Chance qu'a le joueur de tenir la région, si la défense est résolue automatiquement. */
export const holdChance = (w: WorldState, r: Raid): number => 1 - chanceOf(w, r.attacker, r.target, sizeOf(r.forces));

/** La partie est perdue sans terre, gagnée dès que l'objectif du théâtre est atteint, et jugée à l'étendue en 2026. */
function judge(w: WorldState): void {
  if (w.status !== "playing") return;
  const mine = regionsOf(w, w.player).length;
  if (mine === 0) w.status = "lost";
  else if (mine >= theatreOf(w).goal) w.status = "won";
  else if (w.year >= LAST_YEAR) w.status = societies(w).every((s) => s === w.player || regionsOf(w, s).length < mine) ? "won" : "lost";
}

/** Tranche une attaque contre le joueur. `held` vient de la bataille jouée ; absent, le sort décide avec la chance affichée. */
export function settleRaid(w: WorldState, held?: boolean): WorldEvent | null {
  const r = w.raids.shift();
  if (!r || w.owner[r.target] !== w.player) return null;
  const e = held === undefined ? autoAttack(w, r.attacker, r.target, r.forces) : applyAttack(w, r.attacker, r.target, r.forces, !held);
  say(w, describe(w, e));
  judge(w);
  return e;
}

export interface TurnReport {
  events: WorldEvent[];
  /** flux du joueur qui ont marché */
  moves: Move[];
  /** ce que chaque région du joueur a gagné ou perdu en troupes */
  grown: [RegionId, number][];
  lines: string[];
  /** années écoulées pendant ce tour */
  years: number;
  /** rang de l'âge qui vient de s'ouvrir, s'il y en a un */
  age: number | null;
}

/**
 * Fin du tour : les autres sociétés agissent, tout le monde apprend, les troupes se refont, la date avance selon le
 * calendrier. Les attaques contre le joueur ne sont pas résolues ici : elles attendent sa réponse dans `raids`.
 */
export function endTurn(w: WorldState): TurnReport {
  const r: TurnReport = { events: [], moves: [], grown: [], lines: [], years: 0, age: null };
  w.offers = []; // une proposition laissée sans réponse est refusée
  while (w.raids.length) settleRaid(w); // sans réponse du joueur, sa défense est automatique
  if (w.status !== "playing") return r;
  // les flux partent avant que les autres n'agissent : un renfort arrive à temps pour défendre
  r.moves = plannedMoves(w);
  for (const m of r.moves) march(w, m.from, m.to, m.n);
  w.spent = {};
  const raids: Raid[] = [];
  for (const s of societies(w).sort()) {
    if (s === w.player || regionsOf(w, s).length === 0) continue;
    rivalLearn(w, s);
    const tries = RIVAL_ATTACKS + Math.floor(regionsOf(w, s).length / RIVAL_REACH);
    for (let k = 0; k < tries; k++) {
      const plan = rivalPlan(w, s, raids.length >= MAX_RAIDS);
      if (!plan) break;
      if (w.owner[plan.target] === w.player) {
        if (!raids.some((x) => x.target === plan.target)) raids.push(plan);
        break; // une seule armée à la fois contre le joueur
      }
      const e = autoAttack(w, s, plan.target, plan.forces);
      r.events.push(e);
      if (e.won && e.defender !== null) r.lines.push(say(w, describe(w, e))); // la chronique ne retient que les vraies bascules
    }
    if (!raids.some((x) => x.attacker === s)) rivalMarch(w, s);
  }
  for (const s of societies(w)) loreOf(w, s).points += loreGain(w, s);
  const held = new Map(societies(w).map((s) => [s, cohesionOf(w, s)]));
  const grown = Object.keys(w.troops).map((id) => [id, growthOf(w, id, held.get(w.owner[id] ?? ""))] as const);
  for (const [id, n] of grown) w.troops[id] += n;
  r.grown = grown.filter(([id, n]) => w.owner[id] === w.player && n !== 0).map(([id, n]) => [id, n]);
  const before = w.year;
  w.year = nextYear(w.year);
  if (ageAt(w.year) > ageAt(before)) {
    r.age = ageAt(w.year);
    r.lines.push(say(w, t("world.log.age", { name: t(`age.${r.age as 1}`) })));
  }
  r.years = w.year - before;
  w.turn++;
  w.spent = {};
  // une armée annoncée peut avoir perdu sa base ou fondu entre-temps
  w.raids = raids
    .map((x) => ({ ...x, forces: x.forces.filter(([id]) => w.owner[id] === x.attacker).map(([id, n]): [RegionId, number] => [id, Math.min(n, w.troops[id] - 1)]).filter(([, n]) => n > 0) }))
    .filter((x) => x.forces.length > 0);
  for (const line of diplomacyTurn(w)) r.lines.push(say(w, line));
  judge(w);
  r.lines.push(say(w, t("world.log.time", { year: formatYear(w.year), n: r.years })));
  return r;
}

export { bond, bound, supportOf, troopsOf };

export const serialize = (w: WorldState): string => JSON.stringify(w);

/**
 * Version 3 : ni accords ni lignées d'unités, et un monde de 64 régions. L'outillage est remboursé en points ; chaque région
 * nouvelle revient au peuple qui tenait la plus proche, pour que la partie garde son équilibre.
 */
function fromV3(w: WorldState, ids: readonly RegionId[]): void {
  for (const [s, l] of Object.entries(w.lore) as [SocietyId, Lore & { tools?: number }][]) {
    const { tools = 0, ...kept } = l;
    const back = Array.from({ length: tools }, (_, k) => loreCost(k)).reduce((a, b) => a + b, 0);
    w.lore[s] = { ...noLore(), ...kept, points: kept.points + back };
  }
  const old = ids.filter((id) => id in w.owner);
  for (const id of ids) {
    if (id in w.owner || !old.length) continue;
    const d = (k: RegionId): number => Math.hypot(REGIONS[k].x - REGIONS[id].x, REGIONS[k].y - REGIONS[id].y);
    const near = old.reduce((a, b) => (d(b) < d(a) ? b : a));
    w.owner[id] = w.owner[near];
    w.troops[id] = Math.round(baseCapacity(id) * NEUTRAL_START);
  }
  Object.assign(w, { version: SAVE_VERSION, pacts: [], trust: {}, offers: [], asked: {}, raids: [], spent: {} });
}

/** Relit une sauvegarde Monde ; null si absente, illisible, d'un théâtre inconnu ou d'une version inconnue. */
export function deserialize(raw: string | null): WorldState | null {
  if (!raw) return null;
  try {
    const w = JSON.parse(raw) as WorldState;
    const th = THEATRES[w.theatre];
    if (!th) return null;
    // version 1 : ni savoirs, ni repos des troupes, ni défense jouée ; tout le monde repart sans savoir, à égalité
    if ((w.version as number) === 1) Object.assign(w, { version: 2, spent: {}, lore: {} });
    // version 2 : les troupes n'avaient pas de lieu de départ ; une attaque en attente ne peut plus être rejouée, elle est levée
    if ((w.version as number) === 2) Object.assign(w, { version: 3, flows: {}, reserves: false, raids: [] });
    if ((w.version as number) === 3) fromV3(w, th.regions.map((r) => r.id));
    const ids = th.regions.map((r) => r.id);
    const ok =
      w.version === SAVE_VERSION &&
      Number.isInteger(w.year) &&
      Number.isInteger(w.turn) &&
      ids.every((id) => id in w.owner && Number.isFinite(w.troops?.[id])) &&
      ["playing", "won", "lost"].includes(w.status) &&
      [w.rivals, w.log, w.raids, w.pacts, w.offers].every(Array.isArray) &&
      typeof w.trust === "object" &&
      typeof w.flows === "object" &&
      typeof w.lore === "object" &&
      typeof w.spent === "object";
    return ok ? w : null;
  } catch {
    return null;
  }
}
