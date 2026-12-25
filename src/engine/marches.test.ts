import { describe, expect, it } from "vitest";
import { FLOW_MIN, type March, makeMarches, marchForce, marchSeconds, syncMarches, traceMarch } from "./marches";
import { GUARD, createState, step } from "./sim";
import type { Edge, GameState } from "./types";
import { NEUTRAL, PLAYER } from "./types";

const ENEMY = 2;
/** trois territoires alliés en file, puis un adversaire (3) ; un quatrième allié (4) touche aussi l'adversaire */
const field = (foe = 30): GameState =>
  createState(
    [
      { x: 0, y: 0, owner: PLAYER, troops: 20, capacity: 45 },
      { x: 20, y: 0, owner: PLAYER, troops: 15, capacity: 45 },
      { x: 40, y: 0, owner: PLAYER, troops: 10, capacity: 45 },
      { x: 60, y: 0, owner: ENEMY, troops: foe, capacity: 45 },
      { x: 60, y: 20, owner: PLAYER, troops: 20, capacity: 45 },
    ],
    [[0, 1], [1, 2], [2, 3], [3, 4]] as Edge[],
  );
const run = (s: GameState, list: March[], seconds: number): void => {
  const tick = makeMarches(PLAYER, list);
  for (let i = 0; i < seconds * 60; i++) {
    tick(s, 1 / 60);
    step(s, 1 / 60);
  }
};
const once = (...nodes: number[]): March => ({ nodes, loop: false, wait: 0 });

describe("tracé", () => {
  it("relie les étapes, même quand le geste en saute", () => {
    expect(traceMarch(field(), [0, 3], PLAYER)).toEqual([0, 1, 2, 3]);
    expect(traceMarch(field(), [0, 1, 2, 3], PLAYER)).toEqual([0, 1, 2, 3]);
  });
  it("refuse une destination hors d'atteinte", () => {
    expect(traceMarch(field(), [0, 4], PLAYER)).toBeNull(); // il faudrait traverser l'adversaire
    expect(traceMarch(field(), [0], PLAYER)).toBeNull();
  });
  it("annonce ce que la colonne ramassera, une garde restant partout", () => {
    expect(marchForce(field(), [0, 1, 2, 3], PLAYER)).toBe(20 + 15 + 10 - 3 * GUARD);
  });
});

describe("assaut", () => {
  it("ramasse les garnisons du chemin et frappe d'un seul bloc", () => {
    const s = field(30);
    s.bases[3].capacity = 30; // l'adversaire est plein : il ne produit plus
    const list = [once(0, 1, 2, 3)];
    run(s, list, 1);
    expect(list).toHaveLength(0);
    expect(s.squads).toHaveLength(1);
    expect(s.bases[0].troops).toBeLessThan(GUARD + 2); // vidé, à une seconde de production près
    run(s, list, 5);
    expect(s.bases[3].owner).toBe(PLAYER); // 36 contre 30 : aucun des trois n'y serait arrivé seul
    expect(s.bases[2].troops).toBeLessThan(GUARD + 4);
  });
  it("les assauts d'un même plan arrivent ensemble", () => {
    const s = field();
    const list = [once(0, 1, 2, 3), once(4, 3)];
    syncMarches(s, list, PLAYER);
    expect(list[0].wait).toBe(0);
    expect(list[1].wait).toBeCloseTo(marchSeconds(s, [0, 1, 2, 3], PLAYER) - marchSeconds(s, [4, 3], PLAYER));
    run(s, list, marchSeconds(s, [0, 1, 2, 3], PLAYER) - 0.1);
    expect(s.squads.map((q) => q.path)).toEqual([[3], [3]]);
  });
  it("saute un départ trop faible, et part du suivant", () => {
    const s = field();
    s.bases[0].troops = 2;
    s.bases[0].capacity = 2;
    run(s, [once(0, 1, 2, 3)], 0.1);
    expect(s.squads[0].from).toBe(1);
  });
});

describe("flux", () => {
  it("renvoie une colonne chaque fois que le départ s'est rempli", () => {
    const s = field(200);
    s.bases[2].capacity = 200; // de la place à l'arrivée
    const list: March[] = [{ nodes: [0, 1, 2], loop: true, wait: 0 }];
    const before = s.bases[2].troops;
    run(s, list, 40);
    expect(list).toHaveLength(1);
    expect(s.nextSquadId).toBeGreaterThan(3);
    expect(s.bases[2].troops).toBeGreaterThan(before + 3 * FLOW_MIN); // les troupes se regroupent au bout
  });
  it("ne part pas au compte-gouttes", () => {
    const s = field();
    s.bases[0].troops = GUARD + FLOW_MIN - 2;
    run(s, [{ nodes: [0, 1], loop: true, wait: 0 }], 0.6);
    expect(s.squads).toHaveLength(0);
  });
  it("se raccourcit si le départ est perdu, et disparaît avec le dernier allié", () => {
    const s = field();
    const list: March[] = [{ nodes: [0, 1, 2], loop: true, wait: 0 }];
    s.bases[0].owner = ENEMY;
    run(s, list, 0.1);
    expect(list[0].nodes).toEqual([1, 2]);
    s.bases[1].owner = NEUTRAL;
    run(s, list, 0.1);
    expect(list).toHaveLength(0);
  });
});

describe("un flux suit le front", () => {
  const flow = (...nodes: number[]): March => ({ nodes, loop: true, wait: 0 });
  /** file de `n` territoires dont les `mine` premiers sont au joueur, les autres à l'adversaire */
  const row = (n: number, mine: number, foe = 4): GameState =>
    createState(
      Array.from({ length: n }, (_, i) => ({ x: i * 20, y: 0, owner: i < mine ? PLAYER : ENEMY, troops: i < mine ? 30 : foe, capacity: i < mine ? 45 : 10 })),
      Array.from({ length: n - 1 }, (_, i): Edge => [i, i + 1]),
    );

  it("sa cible prise, il y rassemble les troupes sans attaquer plus loin", () => {
    const s = row(5, 2, 4);
    const list = [flow(0, 1, 2)];
    run(s, list, 40);
    expect(s.bases.map((b) => b.owner)).toEqual([PLAYER, PLAYER, PLAYER, ENEMY, ENEMY]);
    // sa cible est petite (10) : une fois pleine, les colonnes attendent au départ au lieu d'y fondre
    expect(s.bases[0].troops).toBeGreaterThan(40);
  });

  it("quand le front s'éloigne, il avance avec lui", () => {
    const s = row(5, 2, 30);
    const list = [flow(0, 1)];
    run(s, list, 5);
    expect(list[0].nodes).toEqual([0, 1]);
    s.bases[2].owner = s.bases[3].owner = PLAYER; // le joueur prend la suite lui-même
    run(s, list, 5);
    expect(list[0].nodes).toEqual([0, 1, 2, 3]);
  });

  it("tracé vers l'arrière, il reste où le joueur l'a voulu", () => {
    const s = row(5, 4, 30);
    const list = [flow(0, 1)];
    run(s, list, 10);
    expect(list[0].nodes).toEqual([0, 1]);
  });

  it("s'il perd le terrain gagné, il recule d'une étape", () => {
    const s = row(5, 2);
    s.bases[3].troops = s.bases[3].capacity = 200;
    const list = [flow(0, 1, 2)];
    run(s, list, 20);
    expect(list[0].nodes).toEqual([0, 1, 2]);
    s.bases[2].owner = ENEMY;
    s.bases[2].troops = 100;
    run(s, list, 1);
    expect(list[0].nodes).toEqual([0, 1]);
  });
});
