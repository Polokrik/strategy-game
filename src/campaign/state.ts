import { CROWN, type FactionId, PROVINCES, type ProvinceId, SCENARIOS, type Scenario, type Tier, tierOf } from "./france";

/* ---------- économie : une seule monnaie, l'or, gagnée en jouant ---------- */

export const START_GOLD = 40;
/** Revenu par tour d'une province, selon sa taille. */
export const INCOME: Record<Tier, number> = { 1: 2, 2: 3, 3: 4 };
/** Butin d'une bataille d'attaque gagnée, selon la taille de la province prise. */
export const LOOT: Record<Tier, number> = { 1: 10, 2: 16, 3: 24 };
/** Butin d'une défense gagnée. */
export const DEFENSE_LOOT = 8;
/** Forteresses : coût de chaque niveau (0 → 1, 1 → 2, 2 → 3) et troupes de défense ajoutées par niveau. */
export const FORT_COST = [40, 70, 110] as const;
export const MAX_FORT = FORT_COST.length;
export const FORT_TROOPS = 6;
/** Chaque niveau de forteresse accélère aussi la production de troupes du défenseur en bataille (+15 %) : c'est ce qui pèse vraiment. */
export const FORT_PRODUCTION = 0.15;
/** Les camps adverses se fortifient d'eux-mêmes, au front contre la Couronne, jusqu'à ce niveau. */
export const AI_MAX_FORT = 2;
/** Mercenaires : engagés pour la prochaine bataille du joueur, ils repartent ensuite. De plus en plus chers. */
export const MERC_COST = [20, 35, 55, 80] as const;
export const MERC_TROOPS = 6;

/* ---------- types ---------- */

export type MissionKind = "take" | "hold" | "defend" | "fast" | "fortress";

/** Une mission : un objectif secondaire qui rapporte de l'or. */
export interface Mission {
  id: number;
  kind: MissionKind;
  reward: number;
  /** province visée (take) */
  target?: ProvinceId;
  /** seuil à atteindre (hold, defend, fortress) */
  n?: number;
  progress: number;
  /** tour où la mission a été donnée */
  since: number;
  /** tour à partir duquel la mission expire */
  expires: number;
}

/** Une attaque annoncée : elle se produira à la fin du tour, sauf si le joueur la joue (défense). */
export interface Threat {
  attacker: FactionId;
  /** province d'où part l'attaque */
  from: ProvinceId;
  target: ProvinceId;
}

/** Ce qui s'est passé pendant un tour, pour l'animation de la carte. */
export interface TurnEvent {
  attacker: FactionId;
  from: ProvinceId;
  target: ProvinceId;
  defender: FactionId;
  /** l'attaquant a pris la province */
  won: boolean;
  /** le joueur a livré cette bataille lui-même */
  played: boolean;
}

export interface TurnReport {
  lines: string[];
  events: TurnEvent[];
  /** revenu des provinces ce tour */
  income: number;
  /** butin de la bataille jouée et récompenses de missions */
  reward: number;
  completed: Mission[];
}

/** Campagne par tours : le temps se mesure en tours, jamais en temps réel, donc on peut s'arrêter et reprendre. */
export interface CampaignState {
  scenario: string;
  turn: number;
  owner: Record<ProvinceId, FactionId>;
  /** graine du hasard de la campagne, avancée à chaque tirage (la partie est reproductible) */
  seed: number;
  /** multiplicateur de la résistance adverse, de 0,8 (Zen) à 1,8 (Cruel) */
  difficulty?: number;
  status: "playing" | "won" | "lost";
  /** chronique : les derniers événements, du plus ancien au plus récent */
  log: string[];
  /** attaques annoncées pour la fin de ce tour */
  threats: Threat[];
  /** niveau de forteresse de chaque province (0 à MAX_FORT) */
  fort: Record<ProvinceId, number>;
  gold: number;
  /** le plus grand nombre de provinces tenues par la Couronne : les époques et la date ne reculent pas */
  reach: number;
  /** provinces tenues au départ */
  reach0: number;
  /** cases de renforts automatiques achetées (en plus du ratio de la carte) */
  autoSlots: number;
  /** niveaux d'entraînement achetés pour chaque unité */
  units: Partial<Record<UnitId, number>>;
  /** compagnies de mercenaires engagées pour la prochaine bataille */
  mercs: number;
  missions: Mission[];
  nextMissionId: number;
}

/* ---------- requêtes ---------- */

export const scenarioOf = (c: CampaignState): Scenario => SCENARIOS.find((s) => s.id === c.scenario)!;
/**
 * La date. Avec `endYear`, elle suit la conquête (de la date de départ à `endYear` quand l'objectif est rempli, plus un
 * an tous les trois tours pour ne pas figer le temps) ; sinon elle suit simplement les tours.
 */
export const yearOf = (c: CampaignState): number => {
  const s = scenarioOf(c);
  if (s.endYear === undefined) return s.startYear + c.turn * s.yearsPerTurn;
  const goal = goalOf(c).length;
  const needed = Math.max(1, s.goal === "all" ? goal - c.reach0 : goal);
  const share = Math.min(1, Math.max(0, c.reach - c.reach0) / needed);
  return Math.min(s.endYear, s.startYear + Math.round((s.endYear - s.startYear) * share) + Math.floor(c.turn / 3));
};

/** Les époques, par taille du royaume : chacune apporte un avantage en bataille. */
export const ERAS = [
  { from: 0, name: "era.0", perk: "era.0.perk" },
  { from: 6, name: "era.1", perk: "era.1.perk" },
  { from: 12, name: "era.2", perk: "era.2.perk" },
  { from: 20, name: "era.3", perk: "era.3.perk" },
] as const;
export const eraIndex = (reach: number): number => ERAS.reduce((n, e, i) => (reach >= e.from ? i : n), 0);
export const eraOf = (c: CampaignState): (typeof ERAS)[number] => ERAS[eraIndex(c.reach)];

/* ---------- l'armée de la Couronne : chaque époque ouvre une unité, l'or l'entraîne ---------- */

export type UnitId = "infantry" | "cavalry" | "crossbow" | "artillery";
export interface UnitDef {
  id: UnitId;
  /** provinces à atteindre pour l'ouvrir */
  from: number;
  /** ce qu'elle apporte dès son arrivée, puis à chaque niveau (troupes pour les fantassins, multiplicateur sinon) */
  base: number;
  step: number;
}
export const UNITS: readonly UnitDef[] = [
  { id: "infantry", from: ERAS[0].from, base: 0, step: 3 },
  { id: "cavalry", from: ERAS[1].from, base: 1.3, step: 0.1 },
  { id: "crossbow", from: ERAS[2].from, base: 1.25, step: 0.1 },
  { id: "artillery", from: ERAS[3].from, base: 1.25, step: 0.1 },
];
export const unitDef = (id: UnitId): UnitDef => UNITS.find((u) => u.id === id)!;
export const UNIT_COST = [30, 55, 90] as const;
export const UNIT_MAX = UNIT_COST.length;
export const unitOpen = (c: CampaignState, id: UnitId): boolean => c.reach >= unitDef(id).from;
export const unitLevel = (c: CampaignState, id: UnitId): number => c.units[id] ?? 0;
export const unitCost = (c: CampaignState, id: UnitId): number | null => UNIT_COST[unitLevel(c, id)] ?? null;
export const canTrain = (c: CampaignState, id: UnitId): boolean => {
  const cost = unitCost(c, id);
  return c.status === "playing" && unitOpen(c, id) && cost !== null && c.gold >= cost;
};
/** Ce qu'apporte l'unité à un niveau donné, arrondi pour l'affichage comme pour le calcul. */
export const unitEffect = (id: UnitId, level: number): number => Math.round((unitDef(id).base + unitDef(id).step * level) * 100) / 100;
/** Troupes que l'entraînement des fantassins ajoute à chaque bataille de la Couronne. */
export const drillTroops = (c: CampaignState): number => unitEffect("infantry", unitLevel(c, "infantry"));

export const provincesOf = (c: CampaignState, f: FactionId): ProvinceId[] =>
  Object.keys(c.owner).filter((id) => c.owner[id] === f);
export const goalOf = (c: CampaignState): ProvinceId[] => {
  const g = scenarioOf(c).goal;
  return g === "all" ? Object.keys(PROVINCES) : g;
};
export const goalReached = (c: CampaignState): boolean => goalOf(c).every((id) => c.owner[id] === CROWN);

/** Hasard reproductible : chaque tirage fait avancer la graine de la campagne. */
export function draw(c: CampaignState): number {
  c.seed = (c.seed + 0x6d2b79f5) | 0;
  let t = Math.imul(c.seed ^ (c.seed >>> 15), 1 | c.seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Provinces que la Couronne peut attaquer : celles d'autres camps qui touchent l'une de ses provinces. */
export function targets(c: CampaignState): ProvinceId[] {
  const out = new Set<ProvinceId>();
  for (const id of provincesOf(c, CROWN)) for (const n of PROVINCES[id].neighbors) if (c.owner[n] !== CROWN) out.add(n);
  return [...out];
}
export const canAttack = (c: CampaignState, id: ProvinceId): boolean => c.status === "playing" && targets(c).includes(id);

/** L'attaque annoncée contre cette province, s'il y en a une. */
export const threatOn = (c: CampaignState, id: ProvinceId): Threat | undefined => c.threats.find((t) => t.target === id);
/** Les attaques annoncées contre les provinces de la Couronne. */
export const threatsOnCrown = (c: CampaignState): Threat[] => c.threats.filter((t) => c.owner[t.target] === CROWN);

export const incomeOf = (c: CampaignState): number => provincesOf(c, CROWN).reduce((n, id) => n + INCOME[tierOf(id)], 0);
export const fortOf = (c: CampaignState, id: ProvinceId): number => c.fort[id] ?? 0;
/** Prix de la prochaine case de renforts automatiques ; null une fois le maximum atteint. */
export const AUTO_SLOT_COST = [30, 50, 80] as const;
export const autoSlotCost = (c: CampaignState): number | null => AUTO_SLOT_COST[c.autoSlots] ?? null;
export const canBuyAutoSlot = (c: CampaignState): boolean => {
  const cost = autoSlotCost(c);
  return c.status === "playing" && cost !== null && c.gold >= cost;
};

/** Prix de la prochaine compagnie de mercenaires, ou null si le camp est plein. */
export const mercCost = (c: CampaignState): number | null => MERC_COST[c.mercs] ?? null;
export const canHire = (c: CampaignState): boolean => {
  const cost = mercCost(c);
  return c.status === "playing" && cost !== null && c.gold >= cost;
};

/** Coût du prochain niveau de forteresse, ou null au maximum. */
export const fortCost = (c: CampaignState, id: ProvinceId): number | null => FORT_COST[fortOf(c, id)] ?? null;
export const canFortify = (c: CampaignState, id: ProvinceId): boolean => {
  const cost = fortCost(c, id);
  return c.status === "playing" && c.owner[id] === CROWN && cost !== null && c.gold >= cost;
};
