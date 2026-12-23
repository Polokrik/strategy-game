import { describe, expect, it } from "vitest";
import { LEVELS } from "./level";
import { orient } from "./orient";
import { PLAYER } from "./types";

describe("orientation des cartes", () => {
  it("couche la carte sans rien changer aux distances, aux liens ni aux troupes, joueur à gauche", () => {
    for (const l of LEVELS) {
      const s = l.build();
      const o = l.build();
      orient(o, true);
      const d = (g: typeof s, i: number, j: number) => Math.hypot(g.bases[i].x - g.bases[j].x, g.bases[i].y - g.bases[j].y);
      for (let i = 0; i < s.bases.length; i++) for (let j = 0; j < i; j++) expect(d(o, i, j)).toBeCloseTo(d(s, i, j), 6);
      expect(o.links).toEqual(s.links);
      expect(o.bases.map((b) => [b.owner, b.troops])).toEqual(s.bases.map((b) => [b.owner, b.troops]));
      const me = o.bases.find((b) => b.owner === PLAYER)!;
      const xs = o.bases.map((b) => b.x);
      expect(me.x).toBeLessThan((Math.min(...xs) + Math.max(...xs)) / 2);
    }
  });
});
