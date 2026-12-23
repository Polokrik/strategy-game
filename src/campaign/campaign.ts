import { type Personality, makeAi } from "../engine/ai";
import { type LevelDef, blob, union } from "../engine/level";
import { type MapSpec, generateMap } from "../engine/mapgen";
import { step } from "../engine/sim";
import type { GameState } from "../engine/types";
import { t as tr } from "../i18n";
import {
  AI_FACTIONS,
  CROWN,
  FACTIONS,
  HISTORY,
  NEUTRAL_FACTION,
  PROVINCES,
  type FactionId,
  type ProvinceId,
  SCENARIOS,
  START_OWNERS,
  type Tier,
  tierOf,
} from "./france";
import { evaluateMissions, fillMissions, missionText } from "./missions";
import { factionText, provinceName } from "./names";
import {
  AI_MAX_FORT,
  type CampaignState,
  DEFENSE_LOOT,
  FORT_PRODUCTION,
  FORT_TROOPS,
  LOOT,
  MERC_TROOPS,
  START_GOLD,
  type Threat,
  type TurnReport,
  autoSlotCost,
  canBuyAutoSlot,
  canHire,
  canTrain,
  drillTroops,
  unitCost,
  unitEffect,
  unitLevel,
  unitOpen,
  type UnitId,
  canFortify,
  draw,
  eraIndex,
  eraOf,
  fortCost,
  fortOf,
  goalReached,
  incomeOf,
  mercCost,
  provincesOf,
} from "./state";

export * from "./state";
export { ACTIVE_MISSIONS, missionText } from "./missions";

const LOG_SIZE = 16;
const BATTLE_MAX_TIME = 300; // secondes de jeu, pour les batailles résolues sans le joueur

export function newCampaign(
  scenarioId: string,
  seed = Math.floor(Math.random() * 2 ** 31),
  difficulty = 1,
  /** scénario « Fais ton histoire » : la province où commence la Couronne */
  start?: ProvinceId,
): CampaignState {
  const sc = SCENARIOS.find((s) => s.id === scenarioId);
  if (!sc) throw new Error(`scénario inconnu : ${scenarioId}`);
  const owner = { ...START_OWNERS };
  if (sc.custom) {
    if (!start || !PROVINCES[start]) throw new Error("ce scénario demande une province de départ");
    // la Couronne d'origine devient indépendante : le joueur commence seul, avec la province choisie
    for (const id of Object.keys(owner)) if (owner[id] === CROWN) owner[id] = NEUTRAL_FACTION;
    owner[start] = CROWN;
  }
  const c: CampaignState = {
    scenario: scenarioId,
    turn: 0,
    owner,
    seed,
    difficulty,
    status: "playing",
    log: [],
    threats: [],
    fort: {},
    autoSlots: 0,
    units: {},
    reach: 0,
    reach0: 0,
    gold: START_GOLD,
    mercs: 0,
    missions: [],
    nextMissionId: 1,
  };
  c.reach = c.reach0 = provincesOf(c, CROWN).length;
  c.threats = planThreats(c);
  fillMissions(c);
  return c;
}

/* ---------- batailles ---------- */

const START = { owner: 1, x: 50, y: 152 };
const FOE = { owner: 2, x: 50, y: 8 };

/** Carte de bataille selon la taille de la province (mêmes familles que les chapitres 1, 3 et 4). */
const TIER_MAP: Record<Tier, Omit<MapSpec, "seed" | "starts">> = {
  1: { cols: 3, rows: 5, land: union(blob(50, 85, 34, 70), blob(78, 55, 16, 28)) },
  2: { cols: 4, rows: 6, land: union(blob(50, 112, 44, 40), blob(30, 55, 26, 36), blob(72, 45, 22, 30)) },
  3: { cols: 4, rows: 7, land: blob(50, 82, 50, 76) },
};

/**
 * Rattrapage : plus la Couronne est grande, plus ses adversaires résistent (production de leurs troupes en bataille).
 * Mesuré : sans cela, un joueur raisonnable conquiert la France en ~23 tours, de 3 à 13 provinces en 10 tours.
 */
export const pressure = (c: CampaignState): number =>
  (c.difficulty ?? 1) * Math.min(1.25, 1 + 0.015 * Math.max(0, provincesOf(c, CROWN).length - 3));

/** Troupes de départ d'un camp qui attaque : la population (provinces tenues) gonfle son armée, de moins en moins vite. */
export const attackerTroops = (c: CampaignState, f: FactionId): number => {
  const n = provincesOf(c, f).length;
  return 20 + Math.min(20, 2 * n) + Math.max(0, n - 10);
};

/** Un camp réduit à une ou deux provinces est aux abois : ses troupes se lèvent mal. La fin d'une guerre ne s'éternise pas. */
export const resolve = (c: CampaignState, f: FactionId): number => {
  const n = provincesOf(c, f).length;
  return f === NEUTRAL_FACTION || c.reach < 12 ? 1 : n <= 1 ? 0.7 : n === 2 ? 0.85 : 1;
};
/** Troupes de départ du défenseur : la taille de la province et ses forteresses. */
export const defenseOf = (c: CampaignState, target: ProvinceId): number =>
  20 + 4 * (tierOf(target) - 1) + FORT_TROOPS * fortOf(c, target);

/** Renfort des mercenaires, pour la seule bataille que le joueur livre lui-même. */
export const mercTroops = (c: CampaignState): number => MERC_TROOPS * c.mercs;

/** Multiplicateur de production du défenseur d'une province, selon ses forteresses. */
export const fortMul = (c: CampaignState, target: ProvinceId): number => 1 + FORT_PRODUCTION * fortOf(c, target);

/** `bottom` est le camp du joueur (en bas, bleu), `top` son adversaire. */
function battleState(tier: Tier, bottom: number, top: number, seed: number): GameState {
  const s = generateMap({ ...TIER_MAP[tier], seed, starts: [START, FOE] });
  for (const b of s.bases) {
    if (b.owner === START.owner) b.troops = bottom;
    if (b.owner === FOE.owner) b.troops = top;
  }
  return s;
}

/** Avance que garde la Couronne : ses adversaires s'équipent à leur tour, avec ce retard (en provinces). */
export const RIVAL_LAG = 4;

/**
 * Les avantages des époques, qui se cumulent : cavalerie, puis arbalétriers, puis artillerie. La Couronne les a dès
 * qu'elle atteint l'époque ; le camp d'en face les obtient un peu plus tard, pour que la fin de partie reste disputée.
 */
function withEras(c: CampaignState, s: GameState, crown: number, foe: number): GameState {
  const era = eraIndex(c.reach - RIVAL_LAG);
  for (const [id, mul, rank] of [["cavalry", s.speedMul, 1], ["crossbow", s.defenseMul, 2], ["artillery", s.attackMul, 3]] as const) {
    if (unitOpen(c, id)) mul[crown] = unitEffect(id, unitLevel(c, id)); // l'or de la Couronne entraîne ses unités
    if (era >= rank) mul[foe] = unitEffect(id, 0);
  }
  return s;
}

const hashOf = (s: string): number => [...s].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) | 0, 7);
const battleSeed = (c: CampaignState, target: ProvinceId): number => Math.abs((c.seed ^ hashOf(target)) | 0) % 100000;

/** La bataille que le joueur joue quand il attaque `target`, sous la forme d'un chapitre. */
export function battleLevel(c: CampaignState, target: ProvinceId): LevelDef {
  const foe = FACTIONS[c.owner[target]] ?? FACTIONS[NEUTRAL_FACTION];
  const seed = battleSeed(c, target);
  const name = provinceName(target);
  const who = factionText(foe.id);
  return {
    title: tr("camp.battle", { name }),
    notion: tr("camp.battleIntro", { faction: who.name, pl: who.pl, name }),
    ais: [{ owner: FOE.owner, personality: foe.personality, handicap: foe.handicap * pressure(c) * resolve(c, foe.id) * fortMul(c, target) }],
    auto: true,
    autoBonus: c.autoSlots,
    build: () => withEras(c, battleState(tierOf(target), attackerTroops(c, CROWN) + drillTroops(c) + mercTroops(c), defenseOf(c, target), seed), START.owner, FOE.owner),
  };
}

/** La bataille que le joueur joue pour défendre une province menacée : il tient la province, l'IA attaque. */
export function defenseLevel(c: CampaignState, t: Threat): LevelDef {
  const atk = FACTIONS[t.attacker];
  const seed = battleSeed(c, t.target);
  const name = provinceName(t.target);
  const who = factionText(atk.id);
  return {
    title: tr("camp.defenseOf", { name }),
    notion: tr("camp.defenseIntro", { faction: who.name, pl: who.pl, name, from: provinceName(t.from) }),
    ais: [{ owner: FOE.owner, personality: atk.personality, handicap: atk.handicap * pressure(c) * resolve(c, atk.id) }],
    auto: true,
    autoBonus: c.autoSlots,
    build: () => {
      const s = battleState(tierOf(t.target), defenseOf(c, t.target) + drillTroops(c) + mercTroops(c), attackerTroops(c, t.attacker), seed);
      s.productionMul[START.owner] = fortMul(c, t.target); // le joueur défend derrière ses murs
      return withEras(c, s, START.owner, FOE.owner);
    },
  };
}

/* ---------- résolution sans le joueur ---------- */

/** Le joueur quand c'est l'IA qui le joue (défense de ses provinces) : décide toutes les 4 secondes. */
export const PLAYER_PROXY: Personality = {
  interval: 4,
  attackThreshold: 12,
  sendRatio: 0.5,
  margin: 3,
  maxSends: 1,
  productionMul: 1,
  neutralBias: -5,
  weakness: 0.5,
  leaderFocus: 5,
};
/** Rythme de décision prêté au joueur dans les estimations, en secondes ; affiné par son propre journal de jeu. */
let pace = 4;
export function setPace(seconds: number): void {
  pace = Math.min(6, Math.max(2.5, seconds));
}
/**
 * La défense d'une province de la Couronne quand le joueur ne la joue pas : lente (décision toutes les 8 s). Mesuré : à
 * 4-6 s elle tient presque tout et aucune menace n'a d'enjeu ; à 8 s une petite province tient (80-100 %) mais une
 * grande, attaquée par un camp agressif, tombe.
 */
export const AUTO_DEFENSE: Personality = { ...PLAYER_PROXY, interval: 8 };
/** Un grand royaume a des garnisons aguerries : à chaque époque, la défense sans le joueur décide une seconde plus vite. */
const garrison = (c: CampaignState): Personality => ({ ...AUTO_DEFENSE, interval: AUTO_DEFENSE.interval - eraIndex(c.reach) });
/** Attaques annoncées contre la Couronne au même tour : au-delà, le joueur n'aurait plus aucune prise sur ce qu'il perd. */
export const MAX_THREATS = 2;

const personalityOf = (f: FactionId, scale: number, proxy: Personality): Personality => {
  if (f === CROWN) return { ...proxy, productionMul: proxy.productionMul * scale };
  const fac = FACTIONS[f];
  return { ...fac.personality, productionMul: fac.personality.productionMul * fac.handicap * scale };
};

/** Une bataille entre deux IA, qu'on fait avancer par tranches. */
interface Duel {
  /** simule au plus `ticks` pas de 0,1 s ; rend le vainqueur dès qu'il est connu */
  run(ticks: number): "attacker" | "defender" | null;
}

/** Prépare une bataille jouée par l'IA des deux côtés. L'attaquant doit gagner avant la fin du temps. */
function duel(
  c: CampaignState,
  attacker: FactionId,
  defender: FactionId,
  target: ProvinceId,
  seed: number,
  proxy: Personality,
  /** troupes en plus pour la Couronne, quand le joueur se bat lui-même */
  extra = 0,
): Duel {
  const crown = drillTroops(c) + extra;
  const s = battleState(tierOf(target), attackerTroops(c, attacker) + (attacker === CROWN ? crown : 0), defenseOf(c, target) + (defender === CROWN ? crown : 0), seed);
  if (attacker === CROWN) withEras(c, s, START.owner, FOE.owner);
  else if (defender === CROWN) withEras(c, s, FOE.owner, START.owner);
  // la résistance qui monte avec l'empire s'applique à l'IA dès qu'elle affronte la Couronne, dans les deux sens ;
  // les forteresses accélèrent la production du défenseur
  const sides = [
    makeAi({ owner: START.owner, ...personalityOf(attacker, defender === CROWN ? pressure(c) * resolve(c, attacker) : 1, proxy) }),
    makeAi({ owner: FOE.owner, ...personalityOf(defender, (attacker === CROWN ? pressure(c) * resolve(c, defender) : 1) * fortMul(c, target), proxy) }),
  ];
  return {
    run(ticks) {
      for (let i = 0; i < ticks && s.winner === null && s.time < BATTLE_MAX_TIME; i++) {
        for (const ai of sides) ai(s, 0.1);
        step(s, 0.1);
      }
      if (s.winner === null && s.time < BATTLE_MAX_TIME) return null;
      return s.winner === START.owner ? "attacker" : "defender";
    },
  };
}

/** Résout une bataille d'un bloc, en accéléré. */
export const resolveBattle = (
  c: CampaignState,
  attacker: FactionId,
  defender: FactionId,
  target: ProvinceId,
  seed: number,
  proxy: Personality = PLAYER_PROXY,
  extra = 0,
): "attacker" | "defender" => duel(c, attacker, defender, target, seed, proxy, extra).run(Infinity)!;

/* ---------- lisibilité : à quel point c'est dur ---------- */

export type Danger = 1 | 2 | 3 | 4 | 5;
export const dangerOf = (winRate: number): Danger => (winRate >= 0.85 ? 1 : winRate >= 0.65 ? 2 : winRate >= 0.4 ? 3 : winRate >= 0.2 ? 4 : 5);

const chances = new Map<string, number>();
export type Stake = "attack" | "defend" | "auto";

/** Estimation en cours : elle avance par petites tranches, pour ne jamais figer l'écran d'un téléphone. */
export interface Estimate {
  /** résultat, une fois toutes les batailles simulées */
  value: number | null;
  /** simule une tranche de plus ; vrai quand c'est fini */
  step(): boolean;
}

/**
 * Chance que le joueur gagne cette bataille (en l'attaquant, ou en tenant la province menacée), estimée en simulant
 * quelques batailles à son rythme. Les graines sont fixes : l'affichage ne change pas d'un coup d'œil à l'autre.
 * C'est une estimation, pas une promesse.
 */
export function estimate(c: CampaignState, target: ProvinceId, kind: Stake, n = 10): Estimate {
  const threat = c.threats.find((t) => t.target === target);
  if (kind !== "attack" && !threat) return { value: 1, step: () => true };
  const attacker = kind === "attack" ? CROWN : threat!.attacker;
  const key = [
    c.turn, target, kind, c.owner[target], fortOf(c, target), provincesOf(c, CROWN).length, provincesOf(c, attacker).length,
    c.reach, c.difficulty ?? 1, attacker, pace, c.mercs, JSON.stringify(c.units),
  ].join("|");
  const proxy = kind === "auto" ? garrison(c) : { ...PLAYER_PROXY, interval: pace };
  let runs = 0;
  let wins = 0;
  let current: Duel | null = null;
  const e: Estimate = {
    value: chances.get(key) ?? null,
    step() {
      if (e.value !== null) return true;
      const seed = (hashOf(target) + 7919 * runs) % 100000;
      current ??= duel(c, attacker, kind === "attack" ? c.owner[target] : CROWN, target, seed, proxy, kind === "auto" ? 0 : mercTroops(c));
      const winner = current.run(120);
      if (!winner) return false;
      current = null;
      if (winner === (kind === "attack" ? "attacker" : "defender")) wins++;
      if (++runs < n) return false;
      e.value = wins / n;
      chances.set(key, e.value);
      return true;
    },
  };
  return e;
}

/** La même estimation, d'un bloc (tests et outils). */
export function winChance(c: CampaignState, target: ProvinceId, kind: Stake, n = 10): number {
  const e = estimate(c, target, kind, n);
  while (!e.step());
  return e.value!;
}

/* ---------- tours ---------- */

const say = (c: CampaignState, line: string): string => {
  c.log.push(line);
  if (c.log.length > LOG_SIZE) c.log.splice(0, c.log.length - LOG_SIZE);
  return line;
};

/** Poids ajouté aux provinces du camp qui domine, pour tous les autres : la coalition contre le plus fort. */
const COALITION = 3;

/** Candidates d'un camp : provinces voisines des siennes qui lui sont étrangères, pondérées. */
function pickTarget(c: CampaignState, f: FactionId): ProvinceId | null {
  const fac = FACTIONS[f];
  const sizes = new Map<FactionId, number>();
  for (const id of Object.keys(c.owner)) if (c.owner[id] !== NEUTRAL_FACTION) sizes.set(c.owner[id], (sizes.get(c.owner[id]) ?? 0) + 1);
  let leader: FactionId | null = null;
  for (const [id, n] of sizes) if (id !== f && (leader === null || n > sizes.get(leader)!)) leader = id;
  const leads = leader !== null && sizes.get(leader)! > (sizes.get(f) ?? 0);
  const cands = new Map<ProvinceId, number>();
  for (const id of provincesOf(c, f))
    for (const n of PROVINCES[id].neighbors) {
      if (c.owner[n] === f) continue;
      const w =
        1 +
        (4 - tierOf(n)) +
        (c.owner[n] === CROWN ? fac.hostility : 0) +
        (c.owner[n] === NEUTRAL_FACTION ? 1 : 0) +
        (leads && c.owner[n] === leader ? COALITION : 0);
      cands.set(n, w);
    }
  if (cands.size === 0) return null;
  let roll = draw(c) * [...cands.values()].reduce((a, b) => a + b, 0);
  for (const [id, w] of cands) {
    roll -= w;
    if (roll <= 0) return id;
  }
  return [...cands.keys()].pop()!;
}

/** La province de `f` voisine de `target` d'où part l'attaque : la plus grande. */
function bestFrom(c: CampaignState, f: FactionId, target: ProvinceId): ProvinceId | null {
  const mine = PROVINCES[target].neighbors.filter((n) => c.owner[n] === f);
  return mine.sort((a, b) => PROVINCES[b].area - PROVINCES[a].area)[0] ?? null;
}

/** Chaque camp adverse annonce, avec une certaine probabilité, une attaque pour la fin du tour. */
function planThreats(c: CampaignState): Threat[] {
  const out: Threat[] = [];
  for (const f of AI_FACTIONS) {
    if (provincesOf(c, f).length === 0 || draw(c) > FACTIONS[f].aggression) continue;
    const target = pickTarget(c, f);
    const from = target ? bestFrom(c, f, target) : null;
    if (!target || !from) continue;
    if (c.owner[target] === CROWN && out.filter((x) => c.owner[x.target] === CROWN).length >= MAX_THREATS) continue;
    out.push({ attacker: f, from, target });
  }
  return out;
}

/** Les camps adverses fortifient d'eux-mêmes leurs provinces au contact de la Couronne, tous les 3 tours. */
function growAiForts(c: CampaignState): void {
  if (c.turn % 3 !== 0) return;
  for (const f of AI_FACTIONS) {
    const border = provincesOf(c, f)
      .filter((id) => fortOf(c, id) < AI_MAX_FORT && PROVINCES[id].neighbors.some((n) => c.owner[n] === CROWN))
      .sort((a, b) => PROVINCES[b].area - PROVINCES[a].area);
    if (border[0]) c.fort[border[0]] = fortOf(c, border[0]) + 1;
  }
}

/** Dépense de l'or pour monter la forteresse d'une province de la Couronne. Retourne la ligne de chronique, ou null. */
export function fortify(c: CampaignState, id: ProvinceId): string | null {
  const cost = fortCost(c, id);
  if (cost === null || !canFortify(c, id)) return null;
  c.gold -= cost;
  c.fort[id] = fortOf(c, id) + 1;
  for (const m of c.missions) if (m.kind === "fortress") m.progress++;
  return say(c, tr("log.fort", { name: provinceName(id), n: c.fort[id], troops: FORT_TROOPS }));
}

/** Dépense de l'or pour une case de renforts automatiques de plus dans toutes les batailles de la campagne. */
export function buyAutoSlot(c: CampaignState): string | null {
  const cost = autoSlotCost(c);
  if (cost === null || !canBuyAutoSlot(c)) return null;
  c.gold -= cost;
  c.autoSlots++;
  return say(c, tr("log.slot", { n: c.autoSlots }));
}

/** Dépense de l'or pour entraîner une unité : elle garde son niveau jusqu'à la fin de la campagne. */
export function train(c: CampaignState, id: UnitId): string | null {
  const cost = unitCost(c, id);
  if (cost === null || !canTrain(c, id)) return null;
  c.gold -= cost;
  c.units[id] = unitLevel(c, id) + 1;
  return say(c, tr("log.train", { name: tr(`unit.${id}`), n: c.units[id]! }));
}

/** Engage une compagnie de mercenaires pour la prochaine bataille jouée. */
export function hire(c: CampaignState): boolean {
  const cost = mercCost(c);
  if (cost === null || !canHire(c)) return false;
  c.gold -= cost;
  c.mercs++;
  return true;
}

interface Play {
  kind: "attack" | "defend";
  target: ProvinceId;
  /** le joueur a gagné sa bataille (se retirer compte pour une défaite) */
  won: boolean;
  seconds: number;
  threat?: Threat;
}

function applyPlay(c: CampaignState, p: Play, r: TurnReport): void {
  const name = provinceName(p.target);
  const tier = tierOf(p.target);
  if (p.kind === "attack") {
    const was = c.owner[p.target];
    const from = PROVINCES[p.target].neighbors.filter((n) => c.owner[n] === CROWN).sort((a, b) => PROVINCES[b].area - PROVINCES[a].area)[0];
    r.events.push({ attacker: CROWN, from, target: p.target, defender: was, won: p.won, played: true });
    if (p.won) {
      c.owner[p.target] = CROWN;
      c.gold += LOOT[tier];
      r.reward += LOOT[tier];
      const h = HISTORY[p.target];
      r.lines.push(say(c, tr("log.won", { name, from: factionText(was).from, gold: LOOT[tier] }) + (h ? tr("log.history", { year: h.joined }) : "")));
      if (goalReached(c)) c.status = "won";
    } else {
      r.lines.push(say(c, tr("log.repelled", { name })));
    }
    return;
  }
  const t = p.threat!;
  const atk = factionText(t.attacker);
  r.events.push({ attacker: t.attacker, from: t.from, target: p.target, defender: CROWN, won: !p.won, played: true });
  if (p.won) {
    c.gold += DEFENSE_LOOT;
    r.reward += DEFENSE_LOOT;
    r.lines.push(say(c, tr("log.held", { name, faction: atk.mid, gold: DEFENSE_LOOT })));
  } else {
    c.owner[p.target] = t.attacker;
    r.lines.push(say(c, tr("log.fell", { name, faction: atk.mid, pl: atk.pl })));
  }
}

function resolveThreat(c: CampaignState, t: Threat, r: TurnReport): void {
  const { attacker, target } = t;
  const defender = c.owner[target];
  if (defender === attacker) return; // déjà à lui
  const from = c.owner[t.from] === attacker ? t.from : bestFrom(c, attacker, target);
  if (!from) return; // il n'a plus de province au contact : l'attaque tombe à l'eau
  const won = resolveBattle(c, attacker, defender, target, Math.floor(draw(c) * 100000), garrison(c)) === "attacker";
  r.events.push({ attacker, from, target, defender, won, played: false });
  const name = provinceName(target);
  const [winner, loser] = won ? [factionText(attacker), factionText(defender)] : [factionText(defender), factionText(attacker)];
  if (won) c.owner[target] = attacker;
  r.lines.push(say(c, tr(won ? "log.took" : "log.repulsed", { name, faction: winner.mid, pl: winner.pl, other: loser.mid })));
}

/**
 * Fin d'un tour : applique la bataille du joueur, résout les attaques annoncées que personne n'a jouées, verse le
 * revenu, évalue les missions, fait avancer l'année et annonce les attaques du tour suivant.
 */
function advance(c: CampaignState, play?: Play): TurnReport {
  const r: TurnReport = { lines: [], events: [], income: 0, reward: 0, completed: [] };
  if (play) {
    applyPlay(c, play, r);
    c.mercs = 0; // soldés, ils s'en vont ; un tour passé sans se battre les garde au camp
  }
  if (c.status === "won") return r;

  for (const t of c.threats) if (t !== play?.threat) resolveThreat(c, t, r);

  r.income = incomeOf(c);
  c.gold += r.income;
  r.lines.push(say(c, tr("log.income", { n: r.income })));

  const { completed, expired } = evaluateMissions(c, r.events, play && { kind: play.kind, won: play.won, seconds: play.seconds });
  for (const m of completed) {
    r.reward += m.reward;
    r.completed.push(m);
    r.lines.push(say(c, tr("log.mission", { text: missionText(m), gold: m.reward })));
  }
  for (const m of expired) r.lines.push(say(c, tr("log.missionOver", { text: missionText(m) })));

  c.turn++;
  const era = eraIndex(c.reach);
  c.reach = Math.max(c.reach, provincesOf(c, CROWN).length);
  if (eraIndex(c.reach) > era) {
    const e = eraOf(c);
    r.lines.push(say(c, tr("log.era", { name: tr(e.name), perk: tr(e.perk) })));
  }
  if (provincesOf(c, CROWN).length === 0) c.status = "lost";
  else if (goalReached(c)) c.status = "won";
  if (c.status === "playing") {
    growAiForts(c);
    fillMissions(c);
    c.threats = planThreats(c);
  } else c.threats = [];
  return r;
}

/** Le joueur a livré une bataille d'attaque. `won` faux : défaite ou retraite. */
export const playAttack = (c: CampaignState, target: ProvinceId, won: boolean, seconds: number): TurnReport =>
  advance(c, { kind: "attack", target, won, seconds });

/** Le joueur a livré la défense d'une province menacée. `won` faux : défaite ou retraite. */
export const playDefense = (c: CampaignState, threat: Threat, won: boolean, seconds: number): TurnReport =>
  advance(c, { kind: "defend", target: threat.target, won, seconds, threat });

/** Le joueur passe son tour : toutes les attaques annoncées sont résolues sans lui. */
export const passTurn = (c: CampaignState): TurnReport => advance(c);

/* ---------- sauvegarde ---------- */

export const serialize = (c: CampaignState): string => JSON.stringify(c);

/** Relit une sauvegarde (en complétant les champs des anciennes versions) ; null si absente, illisible ou périmée. */
export function deserialize(raw: string | null): CampaignState | null {
  if (!raw) return null;
  try {
    const c = JSON.parse(raw) as CampaignState;
    const ids = Object.keys(PROVINCES);
    const ok =
      SCENARIOS.some((s) => s.id === c.scenario) &&
      Number.isInteger(c.turn) &&
      ids.every((id) => c.owner?.[id] in FACTIONS) &&
      ["playing", "won", "lost"].includes(c.status) &&
      Array.isArray(c.log);
    if (!ok) return null;
    c.threats ??= [];
    c.fort ??= {};
    c.gold ??= 0;
    c.autoSlots ??= 0;
    c.mercs ??= 0;
    c.units ??= {};
    c.reach ??= provincesOf(c, CROWN).length;
    c.reach0 ??= Math.min(c.reach, 3);
    c.missions ??= [];
    c.nextMissionId ??= 1;
    if (c.status === "playing" && c.missions.length === 0) fillMissions(c);
    return c;
  } catch {
    return null;
  }
}

