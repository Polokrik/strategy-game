import { findPath, overtime, send } from "./sim";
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

/** Nombre de territoires automatisables sur une carte de `total` territoires : au moins un, même sur une petite carte. */
export const autoCap = (total: number, ratio: number = AUTO_RATIO, bonus = 0): number =>
  Math.max(1, Math.floor(total * ratio)) + bonus;

/** Un territoire est au front s'il touche un camp adverse. Un village neutre ne menace personne : il ne compte pas. */
const onFront = (s: GameState, owner: OwnerId, id: number): boolean =>
  s.links[id].some((n) => s.bases[n].owner !== owner && s.bases[n].owner !== NEUTRAL);
const onEdge = (s: GameState, owner: OwnerId, id: number): boolean => s.links[id].some((n) => s.bases[n].owner !== owner);

/** Les meilleurs territoires à automatiser, pour remplir les cases d'un seul geste : l'arrière d'abord, puis les plus gros. */
export function suggestFlags(s: GameState, owner: OwnerId, ratio: number = AUTO_RATIO, bonus = 0): number[] {
  return s.bases
    .filter((b) => b.owner === owner && !onFront(s, owner, b.id))
    .sort((a, b) => Number(onEdge(s, owner, a.id)) - Number(onEdge(s, owner, b.id)) || b.capacity - a.capacity || b.troops - a.troops)
    .slice(0, autoCap(s.bases.length, ratio, bonus))
    .map((b) => b.id);
}

export interface AutoStatus {
  /** cochés, qui nous appartiennent et dans le plafond */
  flagged: number[];
  /** parmi eux, ceux qui agissent : tous sauf ceux qui font face à un camp adverse */
  active: number[];
  cap: number;
}

/**
 * Le joueur coche les territoires à automatiser. Seuls les `autoCap` premiers cochés comptent (si l'empire
 * rétrécit, les derniers cochés se mettent en veille). Un territoire face à un camp adverse garde ses troupes et
 * reçoit les renforts.
 */
export function autoStatus(
  s: GameState,
  owner: OwnerId,
  flags: readonly number[],
  ratio: number = AUTO_RATIO,
  bonus = 0,
): AutoStatus {
  const cap = autoCap(s.bases.length, ratio, bonus);
  const flagged = flags.filter((id) => s.bases[id]?.owner === owner).slice(0, cap);
  return { flagged, active: flagged.filter((id) => !onFront(s, owner, id)), cap };
}

/** Troupes amies déjà en route vers un territoire. */
const coming = (s: GameState, owner: OwnerId, id: number): number =>
  s.squads.reduce((n, q) => n + (q.owner === owner && q.path[q.path.length - 1] === id ? q.count : 0), 0);

/** Une unité de besoin vaut ce détour, en unités de carte : on aide d'abord le plus menacé, sans traverser tout l'empire. */
const NEED_WEIGHT = 0.8;

/** Le territoire du front à renforcer depuis `from` : le plus en danger, à distance raisonnable. */
function neediest(s: GameState, owner: OwnerId, from: Base): number | null {
  let best: { id: number; score: number } | null = null;
  for (const b of s.bases) {
    if (b.owner !== owner || b.id === from.id || !onFront(s, owner, b.id)) continue;
    const route = findPath(s, from.id, b.id, owner);
    if (!route) continue;
    const facing = Math.max(...s.links[b.id].map((n) => s.bases[n]).filter((n) => n.owner !== owner && n.owner !== NEUTRAL).map((n) => n.troops));
    const score = route.length - NEED_WEIGHT * (facing - b.troops - coming(s, owner, b.id));
    if (!best || score < best.score) best = { id: b.id, score };
  }
  return best?.id ?? null;
}

/** Sans adversaire en vue, l'arrière pousse vers le bord le plus proche, là où il reste des villages à prendre. */
function nearestEdge(s: GameState, owner: OwnerId, from: Base): number | null {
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
  const power = (s.attackMul[owner] ?? 1) / (s.defenseMul[NEUTRAL] ?? 1);
  const force = Math.floor(from.troops - 1) * power;
  const open = s.links[from.id]
    .map((n) => s.bases[n])
    .filter((b) => b.owner === NEUTRAL && force > b.troops + 1 && coming(s, owner, b.id) * power <= b.troops)
    .sort((a, b) => a.troops - b.troops);
  return open[0]?.id ?? null;
}

/**
 * Renforts automatiques : chaque seconde, un territoire coché qui atteint le seuil envoie toutes ses troupes sauf une.
 * S'il touche un village neutre à sa portée, il le prend ; sinon il renforce le territoire le plus menacé du front.
 * Il ne choisit jamais d'attaquer un camp adverse.
 *
 * Avant, un village neutre à côté suffisait à le croire « au front » : il gardait ses troupes sans rien faire, et les
 * renforts des autres allaient s'entasser près de villages sans danger (retour de jeu de décembre 2026).
 */
export function makeAutoReinforce(
  owner: OwnerId,
  getThreshold: () => number,
  getFlags: () => readonly number[],
  ratio: number = AUTO_RATIO,
  bonus = 0,
): (s: GameState, dt: number) => void {
  let acc = 0;
  return (s, dt) => {
    acc += dt;
    if (acc < AUTO_INTERVAL) return;
    acc = 0;
    const threshold = getThreshold();
    if (threshold <= 0) return;
    for (const id of autoStatus(s, owner, getFlags(), ratio, bonus).active) {
      const from = s.bases[id];
      // une petite place n'atteindra jamais un seuil au-dessus de sa capacité : pleine, elle envoie aussi
      if (from.troops < Math.min(threshold, from.capacity * overtime(s.time) * 0.98)) continue;
      const to = easyVillage(s, owner, from) ?? neediest(s, owner, from) ?? nearestEdge(s, owner, from);
      if (to !== null) send(s, from.id, to, owner, (from.troops - 1) / from.troops);
    }
  };
}
