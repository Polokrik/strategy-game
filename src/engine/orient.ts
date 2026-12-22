import { WORLD_H, WORLD_W } from "./mapgen";
import type { GameState, Point } from "./types";

/**
 * Couche ou redresse la carte d'une bataille. En hauteur (téléphone), le joueur part du bas ; en largeur (PC,
 * téléphone couché), il part de la gauche. C'est une rotation : les distances ne changent pas, donc le jeu non plus,
 * et on peut tourner l'écran en pleine partie.
 */
export function orient(s: GameState, wide: boolean): void {
  if (s.size.w > s.size.h === wide) return;
  const turn = wide ? ([x, y]: Point): Point => [WORLD_H - y, x] : ([x, y]: Point): Point => [y, WORLD_H - x];
  for (const o of [...s.bases, ...s.squads, ...s.fights]) [o.x, o.y] = turn([o.x, o.y]);
  s.shapes = s.shapes.map((poly) => poly.map(turn));
  s.size = wide ? { w: WORLD_H, h: WORLD_W } : { w: WORLD_W, h: WORLD_H };
}
