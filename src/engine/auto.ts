import { coming, findPath, forceAgainst, onEdge, onFront, overtime, powerOn, roomIn, send, toTake } from "./sim";
import { type Base, type GameState, NEUTRAL, type OwnerId } from "./types";

/** Seuils proposés au joueur ; 0 = désactivé. */
export const AUTO_THRESHOLDS = [0, 10, 20, 30] as const;

/**
 * Part des territoires de la CARTE que le joueur peut automatiser, au moins un. Mesuré avec un joueur lent
 * (victoire sans renforts ~30 %), sur 25 territoires : 4 cases 92-96 % au seuil 10, 3 cases 83-88 %, 2 cases
 * 75-88 %, 1 case 46-83 % (marge ±10). Ces mesures ont conduit à 1/10, que le test en jeu a jugé trop faible
 * (12 territoires : 1 case). Retour de jeu : au moins 3 cases sur 12, donc 1/4 ; l'or achète des cases en plus.
 */
export const AUTO_RATIO = 1 / 4;

const AUTO_INTERVAL = 1; // secondes entre deux passages
/** Un empire qui grandit gagne des cases : une de plus tous les 4 territoires tenus au-delà de 4. */
const GROWTH_FREE = 4;
const GROWTH_EVERY = 4;

/** Ce que fait un territoire coché : `guard` renforce le front, `assault` attaque aussi de lui-même. */
export type Role = "guard" | "assault";
export interface AutoFlag {
  id: number;
  role: Role;
}

/** Nombre de territoires automatisables : une part de la carte (au moins un), les cases achetées, et celles que donnent les conquêtes. */
export const autoCap = (total: number, ratio: number = AUTO_RATIO, bonus = 0, held = 0): number =>
  Math.max(1, Math.floor(total * ratio)) + bonus + Math.floor(Math.max(0, held - GROWTH_FREE) / GROWTH_EVERY);
/**
 * Parmi ces cases, celles qui peuvent attaquer seules : une, puis une de plus toutes les 8. Mesuré sur 8 niveaux (48 batailles
 * par ligne, marge ±12) : un joueur lent gagne 85 % avec les seuls renforts, 92 % avec une épée. Avec la moitié des cases en
 * assaut, on gagnait 83 % SANS DONNER UN SEUL ORDRE, contre 21 % ici : le mode auto aide, il ne joue pas à la place du joueur.
 */
export const assaultCap = (cap: number): number => 1 + Math.floor(cap / 8);
/** Après un assaut, le territoire se regroupe avant d'en lancer un autre, en secondes. */
const REGROUP = 10;
const heldBy = (s: GameState, owner: OwnerId): number => s.bases.filter((b) => b.owner === owner).length;

/**
 * Les meilleurs territoires à automatiser, pour remplir les cases d'un seul geste : l'arrière d'abord, puis les plus gros.
 * On ne propose que des renforts : attaquer tout seul est une décision du joueur.
 */
export function suggestFlags(s: GameState, owner: OwnerId, ratio: number = AUTO_RATIO, bonus = 0): AutoFlag[] {
  return s.bases
    .filter((b) => b.owner === owner && !onFront(s, owner, b.id))
    .sort((a, b) => Number(onEdge(s, owner, a.id)) - Number(onEdge(s, owner, b.id)) || b.capacity - a.capacity || b.troops - a.troops)
    .slice(0, autoCap(s.bases.length, ratio, bonus, heldBy(s, owner)))
    .map((b) => ({ id: b.id, role: "guard" }));
}

export interface AutoStatus {
  /** cochés, qui nous appartiennent et dans le plafond */
  flagged: AutoFlag[];
  /** parmi eux, ceux qui agissent : tous sauf les renforts qui se retrouvent face à un camp adverse */
  active: number[];
  cap: number;
}

/**
 * Le joueur coche les territoires à automatiser. Seuls les `autoCap` premiers cochés comptent (si l'empire
 * rétrécit, les derniers cochés se mettent en veille). Un renfort face à un camp adverse garde ses troupes et
 * reçoit celles des autres.
 */
export function autoStatus(
  s: GameState,
  owner: OwnerId,
  flags: readonly AutoFlag[],
  ratio: number = AUTO_RATIO,
  bonus = 0,
): AutoStatus {
  const cap = autoCap(s.bases.length, ratio, bonus, heldBy(s, owner));
  let swords = assaultCap(cap);
  // si l'empire rétrécit, les épées en trop redeviennent de simples renforts
  const flagged = flags.filter((f) => s.bases[f.id]?.owner === owner).slice(0, cap).map((f): AutoFlag => (f.role === "assault" && swords-- <= 0 ? { id: f.id, role: "guard" } : f));
  return { flagged, active: flagged.filter((f) => f.role === "assault" || !onFront(s, owner, f.id)).map((f) => f.id), cap };
}

/**
 * Le joueur touche un territoire : renfort, puis assaut s'il reste une épée, puis libre. Au front, renforcer ne veut rien
 * dire : on passe droit à l'assaut, quitte à y déplacer la plus ancienne épée. Rend les nouvelles cases, ou null s'il n'y en a plus.
 */
export function tapFlag(s: GameState, owner: OwnerId, flags: readonly AutoFlag[], id: number, ratio: number = AUTO_RATIO, bonus = 0): AutoFlag[] | null {
  const { flagged, cap } = autoStatus(s, owner, flags, ratio, bonus);
  const old = flagged.find((f) => f.id === id);
  let rest = flagged.filter((f) => f.id !== id);
  if (old?.role === "assault") return rest;
  const swords = rest.filter((f) => f.role === "assault");
  const room = swords.length < assaultCap(cap);
  const front = onFront(s, owner, id);
  if (old && !front && !room) return rest;
  if (front && !room) rest = rest.filter((f) => f !== swords[0]);
  if (rest.length >= cap) return null;
  return [...rest, { id, role: front || old ? "assault" : "guard" }];
}

/** Une unité de besoin vaut ce détour, en unités de carte : on aide d'abord le plus menacé, sans traverser tout l'empire. */
const NEED_WEIGHT = 0.8;
/** Un territoire d'assaut attire les renforts comme s'il lui manquait ces troupes : c'est lui qui en fera quelque chose. */
const ASSAULT_PULL = 12;

/** Le territoire du front à renforcer depuis `from` : le plus en danger, à distance raisonnable. Un front plein n'attire plus personne. */
function neediest(s: GameState, owner: OwnerId, from: Base, assault: ReadonlySet<number>): number | null {
  let best: { id: number; score: number } | null = null;
  for (const b of s.bases) {
    if (b.owner !== owner || b.id === from.id || !onFront(s, owner, b.id) || roomIn(s, b) < 1) continue;
    const route = findPath(s, from.id, b.id, owner);
    if (!route) continue;
    const facing = Math.max(...s.links[b.id].map((n) => s.bases[n]).filter((n) => n.owner !== owner && n.owner !== NEUTRAL).map((n) => n.troops));
    const score = route.length - NEED_WEIGHT * (facing - b.troops - coming(s, owner, b.id) + (assault.has(b.id) ? ASSAULT_PULL : 0));
    if (!best || score < best.score) best = { id: b.id, score };
  }
  return best?.id ?? null;
}

/** Le territoire au bord de l'empire le plus proche de `from`, sauf si `from` y est déjà. */
export function nearestEdge(s: GameState, owner: OwnerId, from: Base): number | null {
  if (onEdge(s, owner, from.id)) return null; // déjà au bord : il attend d'être assez fort
  let best: { id: number; length: number } | null = null;
  for (const b of s.bases) {
    if (b.owner !== owner || !onEdge(s, owner, b.id)) continue;
    const route = findPath(s, from.id, b.id, owner);
    if (route && (!best || route.length < best.length)) best = { id: b.id, length: route.length };
  }
  return best?.id ?? null;
}

/** Le village neutre voisin que `from` peut prendre d'un coup, le plus faible d'abord ; null si aucun n'est sûr. */
function easyVillage(s: GameState, owner: OwnerId, from: Base): number | null {
  const open = s.links[from.id]
    .map((n) => s.bases[n])
    .filter((b) => {
      const power = powerOn(s, owner, b);
      return b.owner === NEUTRAL && Math.floor(from.troops - 1) * power > b.troops + 1 && coming(s, owner, b.id) * power <= b.troops;
    })
    .sort((a, b) => a.troops - b.troops);
  return open[0]?.id ?? null;
}

/**
 * Assauts décidés sans le joueur : les territoires d'assaut qui touchent la même cible additionnent leurs forces et
 * partent ensemble dès qu'ils sont presque sûrs de la prendre, la moins défendue d'abord. Rend ceux qui sont partis.
 */
function strike(s: GameState, owner: OwnerId, assault: ReadonlySet<number>, rest: Map<number, number>, aims: Map<number, number>): Set<number> {
  const gone = new Set([...assault].filter((id) => (rest.get(id) ?? 0) > s.time));
  const targets = new Map<number, Base[]>();
  for (const id of assault)
    for (const n of s.links[id]) if (s.bases[n].owner !== owner) targets.set(n, [...(targets.get(n) ?? []), s.bases[id]]);
  const list = [...targets].map(([id, from]) => ({ to: s.bases[id], from })).sort((a, b) => a.to.troops - b.to.troops);
  for (const { to, from } of list) {
    if (coming(s, owner, to.id) * powerOn(s, owner, to) > to.troops) continue; // déjà réglé par une colonne en route
    const ready = from.filter((b) => !gone.has(b.id)).map((b) => ({ b, n: forceAgainst(s, owner, b, to.id) })).filter((g) => g.n > 0).sort((a, b) => b.n - a.n);
    const group: typeof ready = [];
    let sum = 0;
    let need = Infinity;
    for (const g of ready) {
      group.push(g);
      sum += g.n;
      need = Math.max(...group.map((k) => toTake(s, owner, k.b, to)));
      if (sum >= need) break;
    }
    if (sum < need) continue;
    for (const g of group) {
      if (!send(s, g.b.id, to.id, owner, g.n / g.b.troops)) continue;
      gone.add(g.b.id);
      rest.set(g.b.id, s.time + REGROUP);
      aims.set(g.b.id, to.id);
    }
  }
  return gone;
}

/**
 * Mode auto : chaque seconde, les territoires d'assaut frappent s'ils sont assez forts. Les autres territoires cochés qui
 * atteignent le seuil envoient toutes leurs troupes sauf une : vers un village neutre à leur portée, sinon vers le
 * territoire le plus menacé du front. Un renfort ne choisit jamais d'attaquer un camp adverse.
 */
export function makeAutoReinforce(
  owner: OwnerId,
  getThreshold: () => number,
  getFlags: () => readonly AutoFlag[],
  ratio: number = AUTO_RATIO,
  bonus = 0,
  /** l'épée passe d'un territoire que le front a quitté à celui qu'il vient de prendre */
  advance: (from: number, to: number) => void = () => {},
): (s: GameState, dt: number) => void {
  let acc = 0;
  /** fin du regroupement et dernière cible de chaque territoire d'assaut */
  const rest = new Map<number, number>();
  const aims = new Map<number, number>();
  /** territoires d'assaut qui ont été au bord de l'empire : ceux-là suivent le front quand il s'éloigne */
  const posted = new Set<number>();
  function follow(s: GameState): void {
    const { flagged } = autoStatus(s, owner, getFlags(), ratio, bonus);
    const swords = flagged.filter((f) => f.role === "assault").map((f) => f.id);
    for (const id of posted) if (!swords.includes(id)) posted.delete(id);
    for (const id of swords) {
      const edge = onEdge(s, owner, id);
      if (edge) posted.add(id);
      if (!posted.has(id) || onFront(s, owner, id)) continue;
      const taken = aims.get(id);
      const to = taken !== undefined && s.bases[taken].owner === owner && onFront(s, owner, taken) ? taken : edge ? null : nearestEdge(s, owner, s.bases[id]);
      if (to === null || swords.includes(to)) continue;
      posted.delete(id);
      advance(id, to);
    }
  }
  return (s, dt) => {
    acc += dt;
    if (acc < AUTO_INTERVAL) return;
    acc = 0;
    const threshold = getThreshold();
    if (threshold <= 0) return;
    follow(s);
    const { flagged, active } = autoStatus(s, owner, getFlags(), ratio, bonus);
    const assault = new Set(flagged.filter((f) => f.role === "assault").map((f) => f.id));
    const gone = strike(s, owner, assault, rest, aims);
    for (const id of active) {
      // au contact de l'adversaire, un territoire d'assaut garde ses troupes jusqu'à pouvoir frapper
      if (gone.has(id) || onFront(s, owner, id)) continue;
      const from = s.bases[id];
      // une petite place n'atteindra jamais un seuil au-dessus de sa capacité : pleine, elle envoie aussi
      if (from.troops < Math.min(threshold, from.capacity * overtime(s.time) * 0.98)) continue;
      const to = easyVillage(s, owner, from) ?? neediest(s, owner, from, assault) ?? nearestEdge(s, owner, from);
      if (to !== null) send(s, from.id, to, owner, (from.troops - 1) / from.troops);
    }
  };
}
