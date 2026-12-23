/** 0 = neutre, 1 = joueur, 2+ = IA */
export type OwnerId = number;

export const NEUTRAL: OwnerId = 0;
export const PLAYER: OwnerId = 1;

export type Point = [number, number];
/** Frontière (ou traversée maritime) entre deux territoires, par id. */
export type Edge = [number, number];

/** Un territoire ; (x, y) est son centre, là où partent et arrivent les troupes. */
export interface Base {
  id: number;
  x: number;
  y: number;
  owner: OwnerId;
  troops: number;
  capacity: number;
}

export interface Squad {
  id: number;
  owner: OwnerId;
  count: number;
  /** territoire que la troupe vient de quitter */
  from: number;
  /** territoires restants à parcourir ; le dernier est la destination */
  path: number[];
  /** distance déjà parcourue sur la liaison `from` → `path[0]` */
  progress: number;
  /** la colonne ramasse les troupes de chaque territoire allié qu'elle traverse (voir marches.ts) */
  gather?: boolean;
  x: number;
  y: number;
}

/** Trace d'une interception, pour l'affichage. */
export interface Fight {
  x: number;
  y: number;
  t: number;
}

/** Trace d'un assaut sur un territoire, pour l'affichage (éclats, chiffre de dégâts, capture). */
export interface Hit {
  base: number;
  t: number;
  amount: number;
  by: OwnerId;
  /** propriétaire du territoire avant l'assaut */
  was: OwnerId;
  /** territoire d'où venait la troupe */
  from: number;
  captured: boolean;
}

/** Rang (1 à 6) de chaque lignée d'unités d'un camp. */
export interface Kit {
  foot: number;
  horse: number;
  siege: number;
}

export interface GameState {
  bases: Base[];
  /** voisins de chaque territoire */
  links: number[][];
  /** étendue de la carte, pour l'affichage : en hauteur par défaut, en largeur sur grand écran (voir orient.ts) */
  size: { w: number; h: number };
  /** contour de chaque territoire, pour l'affichage (vide dans les tests) */
  shapes: Point[][];
  /** liaisons maritimes entre îles, pour l'affichage */
  seaLinks: Edge[];
  squads: Squad[];
  fights: Fight[];
  hits: Hit[];
  time: number;
  nextSquadId: number;
  /** multiplicateur de production par camp (1 par défaut) */
  productionMul: Record<OwnerId, number>;
  /** vitesse des troupes en marche (cavalerie des époques avancées) ; 1 par défaut */
  speedMul: Record<OwnerId, number>;
  /** rangs des unités par camp (campagne Monde) : n'influe que sur le dessin */
  kits?: Record<OwnerId, Kit>;
  /** force d'un assaut contre un territoire adverse (artillerie) ; 1 par défaut */
  attackMul: Record<OwnerId, number>;
  /** résistance des territoires d'un camp aux assauts (arbalétriers) ; 1 par défaut */
  defenseMul: Record<OwnerId, number>;
  /** null tant que la partie est en cours */
  winner: OwnerId | null;
}
