import { nearestEdge } from "./auto";
import { SQUAD_SPEED, findPath, gap, onEdge, roomIn, spareOf } from "./sim";
import type { GameState, OwnerId } from "./types";

/**
 * Les chemins tracés par le joueur pendant la pause. Une colonne part du premier territoire, ramasse les troupes de
 * tous ceux qu'elle traverse et frappe (ou renforce) le dernier. Un chemin sert une fois (assaut) ou en continu (flux).
 */
export interface March {
  /** territoires du chemin, départ et destination compris */
  nodes: number[];
  /** vrai : une nouvelle colonne part dès que le départ s'est rempli */
  loop: boolean;
  /** secondes avant le départ, pour que les assauts d'un même plan arrivent ensemble */
  wait: number;
  /** la destination a été à nous : si on la perd, le flux recule d'une étape au lieu de s'y user */
  rooted?: boolean;
  /** la destination a touché le bord de l'empire : quand le front s'éloigne, le flux le suit */
  front?: boolean;
}

/** Flux simultanés : assez pour nourrir plusieurs fronts, sans que la carte se joue toute seule. */
export const MAX_FLOWS = 3;
/** Un flux attend d'avoir au moins cette colonne à envoyer, pour ne pas partir au compte-gouttes. */
export const FLOW_MIN = 8;
const CHECK_EVERY = 0.5;

/** Relie les étapes du geste par des chemins praticables ; null si la destination ne peut pas être atteinte. */
export function traceMarch(s: GameState, stops: readonly number[], owner: OwnerId): number[] | null {
  const nodes = [stops[0]];
  const target = stops[stops.length - 1];
  for (const stop of stops.slice(1)) {
    // une étape déjà traversée n'impose pas de détour ; la destination, elle, reste la dernière
    if (stop !== target && nodes.includes(stop)) continue;
    const from = nodes[nodes.length - 1];
    if (from === stop) continue;
    const route = findPath(s, from, stop, owner);
    if (!route) return null;
    nodes.push(...route.path);
  }
  return nodes.length > 1 ? nodes : null;
}

/** Troupes qu'une colonne aurait ramassées en arrivant, avec les garnisons du moment. */
export const marchForce = (s: GameState, nodes: readonly number[], owner: OwnerId): number =>
  [...new Set(nodes.slice(0, -1))].reduce((n, id) => n + (s.bases[id].owner === owner ? spareOf(s.bases[id]) : 0), 0);

export const marchSeconds = (s: GameState, nodes: readonly number[], owner: OwnerId): number =>
  nodes.slice(1).reduce((d, id, i) => d + gap(s.bases[nodes[i]], s.bases[id]), 0) / (SQUAD_SPEED * (s.speedMul[owner] ?? 1));

/** Règle les départs des assauts qui visent le même territoire pour qu'ils y arrivent ensemble. */
export function syncMarches(s: GameState, marches: readonly March[], owner: OwnerId): void {
  const longest = new Map<number, number>();
  const target = (m: March): number => m.nodes[m.nodes.length - 1];
  const once = marches.filter((m) => !m.loop);
  for (const m of once) longest.set(target(m), Math.max(longest.get(target(m)) ?? 0, marchSeconds(s, m.nodes, owner)));
  for (const m of once) m.wait = longest.get(target(m))! - marchSeconds(s, m.nodes, owner);
}

/** Oublie les étapes perdues au départ du chemin ; null s'il n'en reste rien d'utile. */
function trim(s: GameState, nodes: number[], owner: OwnerId): number[] | null {
  let i = 0;
  while (i < nodes.length && s.bases[nodes[i]].owner !== owner) i++;
  return nodes.length - i > 1 ? nodes.slice(i) : null;
}

/** Fait partir une colonne. Un territoire trop faible est sauté : la colonne se forme au suivant. */
function depart(s: GameState, nodes: readonly number[], owner: OwnerId): boolean {
  for (let i = 0; i < nodes.length - 1; i++) {
    const from = s.bases[nodes[i]];
    if (from.owner !== owner) return false;
    const count = spareOf(from);
    if (count < 1) continue;
    from.troops -= count;
    s.squads.push({ id: s.nextSquadId++, owner, count, from: from.id, path: nodes.slice(i + 1), progress: 0, x: from.x, y: from.y, gather: true });
    return true;
  }
  return false;
}

/** Prolonge un chemin. S'il repasse par une étape déjà parcourue, on coupe la boucle. */
function extend(nodes: number[], path: readonly number[]): number[] {
  let out = [...nodes];
  for (const id of path) {
    const seen = out.indexOf(id);
    out = seen >= 0 ? out.slice(0, seen + 1) : [...out, id];
  }
  return out;
}

/**
 * Un flux suit le front : il fait la logistique, jamais la guerre à la place du joueur. Sa cible prise, les colonnes s'y
 * rassemblent ; quand sa destination n'est plus au bord de l'empire, il avance jusqu'au bord ; s'il la perd, il recule d'une
 * étape. Avant, il continuait d'entasser des troupes dans un territoire devenu inutile.
 */
function follow(s: GameState, m: March, owner: OwnerId): void {
  const last = () => s.bases[m.nodes[m.nodes.length - 1]];
  if (last().owner !== owner) {
    m.front = true;
    if (m.rooted) while (m.nodes.length > 2 && last().owner !== owner) m.nodes.pop();
    if (last().owner !== owner) return; // la cible tracée par le joueur tient encore : on continue de la frapper
  }
  m.rooted = true;
  m.front ||= onEdge(s, owner, last().id);
  const edge = m.front ? nearestEdge(s, owner, last()) : null;
  if (edge === null) return;
  const nodes = extend(m.nodes, findPath(s, last().id, edge, owner)!.path);
  if (nodes.length > 1) m.nodes = nodes;
}

/** Fait vivre les chemins d'un camp. `list` est modifiée sur place : les assauts partis et les chemins perdus en sortent. */
export function makeMarches(owner: OwnerId, list: March[]): (s: GameState, dt: number) => void {
  let acc = 0;
  return (s, dt) => {
    acc += dt;
    const check = acc >= CHECK_EVERY;
    if (check) acc = 0;
    for (const m of [...list]) {
      const nodes = trim(s, m.nodes, owner);
      if (!nodes) {
        list.splice(list.indexOf(m), 1);
        continue;
      }
      m.nodes = nodes;
      if (m.loop) {
        if (!check) continue;
        follow(s, m, owner);
        const to = s.bases[m.nodes[m.nodes.length - 1]];
        // une destination pleine ferait fondre la colonne : elle attend au départ
        if (to.owner === owner && roomIn(s, to) < 1) continue;
        if (spareOf(s.bases[m.nodes[0]]) >= FLOW_MIN) depart(s, m.nodes, owner);
        continue;
      }
      m.wait -= dt;
      if (m.wait > 0) continue;
      depart(s, nodes, owner);
      list.splice(list.indexOf(m), 1);
    }
  };
}
