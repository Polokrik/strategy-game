import { describe, expect, it } from "vitest";
import { AUTO_RATIO, type AutoFlag, assaultCap, autoCap, autoStatus, makeAutoReinforce, suggestFlags, tapFlag } from "./auto";

/** un tiers : un plafond assez large pour tester la mécanique sur de petites cartes */
const THIRD = 1 / 3;
import { createState, step } from "./sim";
import type { Edge } from "./types";
import { NEUTRAL, PLAYER } from "./types";

const ENEMY = 2;
const guards = (...ids: number[]): AutoFlag[] => ids.map((id) => ({ id, role: "guard" }));
const assaults = (...ids: number[]): AutoFlag[] => ids.map((id) => ({ id, role: "assault" }));
const idsOf = (list: readonly AutoFlag[]): number[] => list.map((f) => f.id);
/** n territoires alliés en file, puis un ennemi : seul le dernier allié est au front */
const chain = (n: number, troops = 40) =>
  createState(
    [
      ...Array.from({ length: n }, (_, i) => ({ x: i * 20, y: 0, owner: PLAYER, troops, capacity: 60 })),
      { x: n * 20, y: 0, owner: ENEMY, troops: 30, capacity: 60 },
    ],
    Array.from({ length: n }, (_, i): Edge => [i, i + 1]),
  );

describe("plafond", () => {
  it("un dixième des territoires de la carte, au moins un", () => {
    expect(AUTO_RATIO).toBeCloseTo(1 / 4);
    // petites cartes : toujours 1 ; 25 territoires : 2 ; une grande carte monde : beaucoup
    expect([3, 5, 7].map((n) => autoCap(n))).toEqual([1, 1, 1]);
    expect([12, 20, 25, 200].map((n) => autoCap(n))).toEqual([3, 5, 6, 50]);
    expect(autoCap(12, AUTO_RATIO, 2)).toBe(5); // cases achetées
    expect([2, 5, 6, 9, 14].map((n) => autoCap(n, THIRD))).toEqual([1, 1, 2, 3, 4]);
  });

  it("ne retient que les territoires cochés qui nous appartiennent, dans le plafond", () => {
    const s = chain(7); // 8 territoires, plafond 2 à un tiers
    const st = autoStatus(s, PLAYER, guards(0, 1, 2), THIRD);
    expect(st.cap).toBe(2);
    expect(idsOf(st.flagged)).toEqual([0, 1]);
    s.bases[0].owner = ENEMY; // un coché est perdu
    expect(autoStatus(s, PLAYER, guards(0, 1, 2), THIRD).flagged.map((f) => f.id)).toEqual([1, 2]);
  });

  it("seuls les cochés de l'arrière envoient : le front reçoit", () => {
    const s = chain(6); // le front est le territoire 5
    const st = autoStatus(s, PLAYER, guards(0, 5), THIRD);
    expect(idsOf(st.flagged)).toEqual([0, 5]);
    expect(st.active).toEqual([0]);
  });

  it("propose les plus gros territoires de l'arrière, jamais ceux du front", () => {
    const s = createState(
      [
        { x: 0, y: 0, owner: PLAYER, troops: 10, capacity: 30 },
        { x: 20, y: 0, owner: PLAYER, troops: 10, capacity: 60 },
        { x: 40, y: 0, owner: PLAYER, troops: 10, capacity: 45 },
        { x: 60, y: 0, owner: PLAYER, troops: 10, capacity: 60 }, // front
        { x: 80, y: 0, owner: ENEMY, troops: 30, capacity: 60 },
      ],
      [[0, 1], [1, 2], [2, 3], [3, 4]],
    );
    expect(idsOf(suggestFlags(s, PLAYER, 0.4))).toEqual([1, 2]);
    expect(idsOf(suggestFlags(s, PLAYER, 0.1))).toEqual([1]); // un seul à 1/10
  });
});

describe("rôles", () => {
  it("les conquêtes donnent des cases : une de plus tous les 4 territoires au-delà de 4", () => {
    expect([1, 4, 7, 8, 12, 16].map((held) => autoCap(12, AUTO_RATIO, 0, held))).toEqual([3, 3, 3, 4, 5, 6]);
  });

  it("toucher un territoire de l'arrière fait défiler renfort, assaut, libre", () => {
    const s = chain(6);
    const a = tapFlag(s, PLAYER, [], 0, THIRD)!;
    expect(a).toEqual(guards(0));
    const b = tapFlag(s, PLAYER, a, 0, THIRD)!;
    expect(b).toEqual(assaults(0));
    expect(tapFlag(s, PLAYER, b, 0, THIRD)).toEqual([]);
  });
  it("sans épée libre, un renfort de l'arrière redevient libre ; au front, on y déplace l'épée", () => {
    const s = chain(6); // le front est le 5, une seule épée
    expect(tapFlag(s, PLAYER, [...assaults(1), ...guards(0)], 0, THIRD)).toEqual(assaults(1));
    expect(tapFlag(s, PLAYER, [...assaults(1), ...guards(0)], 5, THIRD)).toEqual([...guards(0), ...assaults(5)]);
  });
  it("refuse quand toutes les cases sont prises", () => {
    expect(tapFlag(chain(6), PLAYER, guards(0, 1), 2, THIRD)).toBeNull();
  });
  it("une seule épée au début, une de plus pour un grand empire", () => {
    expect([1, 3, 7, 8, 16].map(assaultCap)).toEqual([1, 1, 1, 2, 3]);
    expect(autoStatus(chain(6), PLAYER, assaults(4, 5), THIRD).flagged).toEqual([...assaults(4), ...guards(5)]);
  });
  it("l'épée avance avec le front, et se regroupe entre deux assauts", () => {
    const s = createState(
      [
        { x: 0, y: 0, owner: PLAYER, troops: 50, capacity: 60 },
        { x: 20, y: 0, owner: ENEMY, troops: 5, capacity: 10 },
        { x: 40, y: 0, owner: ENEMY, troops: 60, capacity: 60 },
      ],
      [[0, 1], [1, 2]],
    );
    let list = assaults(0);
    const auto = makeAutoReinforce(PLAYER, () => 10, () => list, 1, 0, (from, to) => (list = list.map((f) => (f.id === from ? { ...f, id: to } : f))));
    for (let i = 0; i < 60 * 5; i++) {
      auto(s, 1 / 60);
      step(s, 1 / 60);
    }
    expect(s.bases[1].owner).toBe(PLAYER);
    expect(list).toEqual(assaults(1));
  });

  it("un territoire d'assaut attaque l'adversaire quand il est sûr de gagner, et attend sinon", () => {
    const strong = chain(3, 50);
    strong.bases[3].troops = 20;
    makeAutoReinforce(PLAYER, () => 10, () => assaults(2), THIRD)(strong, 1);
    expect(strong.squads.map((q) => q.path)).toEqual([[3]]);
    while (strong.squads.length) step(strong, 1 / 60);
    expect(strong.bases[3].owner).toBe(PLAYER);

    const weak = chain(3, 30); // 30 contre 30 : trop juste
    makeAutoReinforce(PLAYER, () => 10, () => assaults(2), THIRD)(weak, 1);
    expect(weak.squads).toHaveLength(0);
  });

  /** 0 et 1 touchent la cible (2) ; 1 touche aussi une grosse garnison (3) */
  const pincer = (threat: number) =>
    createState(
      [
        { x: 0, y: 0, owner: PLAYER, troops: 24, capacity: 60 },
        { x: 0, y: 20, owner: PLAYER, troops: 24, capacity: 60 },
        { x: 20, y: 10, owner: ENEMY, troops: 24, capacity: 30 },
        { x: 0, y: 40, owner: ENEMY, troops: threat, capacity: 60 },
      ],
      [[0, 1], [0, 2], [1, 2], [1, 3]],
    );
  it("deux territoires d'assaut additionnent leurs forces sur la même cible", () => {
    const s = pincer(4);
    makeAutoReinforce(PLAYER, () => 10, () => assaults(0), 1)(s, 1);
    expect(s.squads).toHaveLength(0); // seul, il ne suffit pas
    makeAutoReinforce(PLAYER, () => 10, () => assaults(0, 1), 1, 4)(s, 1);
    // la petite garnison du 3 tombe d'abord ; à deux, la grosse aurait été prise aussi
    expect(s.squads.map((q) => q.path[0])).toContain(3);
    const t = pincer(4);
    t.bases[3].owner = PLAYER;
    makeAutoReinforce(PLAYER, () => 10, () => assaults(0, 1), 1, 4)(t, 1);
    expect(t.squads.map((q) => q.path)).toEqual([[2], [2]]);
  });
  it("il garde de quoi tenir face à ses autres voisins", () => {
    const s = pincer(50);
    makeAutoReinforce(PLAYER, () => 10, () => assaults(0, 1), 1, 4)(s, 1);
    expect(s.squads).toHaveLength(0);
  });

  it("à l'arrière, un territoire d'assaut renforce comme les autres", () => {
    const s = chain(3, 4);
    s.bases[0].troops = 25;
    makeAutoReinforce(PLAYER, () => 20, () => assaults(0), THIRD)(s, 1);
    expect(s.squads.map((q) => q.path)).toEqual([[1, 2]]);
  });
});

describe("renforts automatiques", () => {
  const flags = (...ids: number[]) => () => guards(...ids);

  it("envoie l'arrière coché vers le front une fois le seuil atteint, sans perte", () => {
    const s = chain(3, 4); // plafond 1
    s.bases[0].troops = 25;
    makeAutoReinforce(PLAYER, () => 20, flags(0), THIRD)(s, 1);
    expect(s.squads).toHaveLength(1);
    expect(s.squads[0].path).toEqual([1, 2]);
    expect(s.squads[0].count).toBe(24);
    expect(s.bases[0].troops).toBeCloseTo(1);
  });

  it("n'envoie rien depuis un territoire non coché", () => {
    const s = chain(3, 4);
    s.bases[0].troops = 25;
    makeAutoReinforce(PLAYER, () => 20, flags(), THIRD)(s, 1);
    expect(s.squads).toHaveLength(0);
  });

  it("n'envoie rien sous le seuil", () => {
    const s = chain(3, 4);
    s.bases[0].troops = 15;
    makeAutoReinforce(PLAYER, () => 20, flags(0), THIRD)(s, 1);
    expect(s.squads).toHaveLength(0);
  });

  it("ne fait rien quand il est désactivé (seuil 0)", () => {
    const s = chain(3, 50);
    makeAutoReinforce(PLAYER, () => 0, flags(0), THIRD)(s, 1);
    expect(s.squads).toHaveLength(0);
  });

  it("ne choisit jamais d'attaquer", () => {
    const s = chain(3, 50); // le front est plein : il ne sert qu'à recevoir
    makeAutoReinforce(PLAYER, () => 10, flags(2), THIRD)(s, 1);
    expect(s.squads).toHaveLength(0);
    expect(s.bases[3].owner).toBe(ENEMY);
  });

  it("respecte la cadence d'une seconde", () => {
    const s = chain(3, 40);
    const auto = makeAutoReinforce(PLAYER, () => 10, flags(0), THIRD);
    auto(s, 0.4);
    expect(s.squads).toHaveLength(0);
    auto(s, 0.7);
    expect(s.squads).toHaveLength(1);
  });

  it("ne fait rien sans front (plus aucun voisin hostile)", () => {
    const s = createState(
      [
        { x: 0, y: 0, owner: PLAYER, troops: 40, capacity: 60 },
        { x: 30, y: 0, owner: PLAYER, troops: 40, capacity: 60 },
        { x: 60, y: 0, owner: PLAYER, troops: 40, capacity: 60 },
        { x: 99, y: 0, owner: NEUTRAL, troops: 5, capacity: 30 },
      ],
      [[0, 1], [1, 2]],
    );
    makeAutoReinforce(PLAYER, () => 10, flags(0), THIRD)(s, 1);
    expect(s.squads).toHaveLength(0);
  });

  it("traverse plusieurs territoires alliés pour rejoindre le front le plus proche", () => {
    const s = chain(6, 2); // front = 5, plafond 2
    s.bases[0].troops = 30;
    makeAutoReinforce(PLAYER, () => 20, flags(0), THIRD)(s, 1);
    expect(s.squads).toHaveLength(1);
    expect(s.squads[0].path).toEqual([1, 2, 3, 4, 5]);
  });

  describe("près des villages neutres", () => {
    /** 0 (coché) touche un village neutre ; 2 fait face à l'adversaire */
    const mixed = (village: number) =>
      createState(
        [
          { x: 0, y: 0, owner: PLAYER, troops: 20, capacity: 45 },
          { x: 20, y: 0, owner: PLAYER, troops: 5, capacity: 45 },
          { x: 40, y: 0, owner: PLAYER, troops: 5, capacity: 45 },
          { x: 60, y: 0, owner: ENEMY, troops: 30, capacity: 45 },
          { x: 0, y: 20, owner: NEUTRAL, troops: village, capacity: 30 },
        ],
        [[0, 1], [1, 2], [2, 3], [0, 4]],
      );

    it("un territoire coché prend le village à sa portée au lieu de rester bloqué", () => {
      const s = mixed(12);
      makeAutoReinforce(PLAYER, () => 10, flags(0), THIRD)(s, 1);
      expect(s.squads.map((q) => q.path)).toEqual([[4]]);
    });
    it("si le village est trop fort, il renforce le front face à l'adversaire", () => {
      const s = mixed(28);
      expect(autoStatus(s, PLAYER, guards(0), THIRD).active).toEqual([0]);
      makeAutoReinforce(PLAYER, () => 10, flags(0), THIRD)(s, 1);
      expect(s.squads.map((q) => q.path)).toEqual([[1, 2]]);
    });
    it("n'envoie pas deux colonnes au même village", () => {
      const s = mixed(5);
      const auto = makeAutoReinforce(PLAYER, () => 10, flags(0), THIRD);
      auto(s, 1);
      s.bases[0].troops = 20;
      auto(s, 1);
      expect(s.squads.map((q) => q.path[q.path.length - 1])).toEqual([4, 2]);
    });
    it("sans adversaire au contact, l'arrière pousse vers le bord le plus proche", () => {
      const s = createState(
        [
          { x: 0, y: 0, owner: PLAYER, troops: 30, capacity: 45 },
          { x: 20, y: 0, owner: PLAYER, troops: 5, capacity: 45 },
          { x: 40, y: 0, owner: NEUTRAL, troops: 40, capacity: 45 },
        ],
        [[0, 1], [1, 2]],
      );
      makeAutoReinforce(PLAYER, () => 10, flags(0), THIRD)(s, 1);
      expect(s.squads.map((q) => q.path)).toEqual([[1]]);
    });
  });

  it("aide d'abord le front le plus menacé, même s'il est un peu plus loin", () => {
    const s = createState(
      [
        { x: 0, y: 0, owner: PLAYER, troops: 30, capacity: 60 },
        { x: 20, y: 0, owner: PLAYER, troops: 40, capacity: 60 },
        { x: 0, y: 26, owner: PLAYER, troops: 4, capacity: 60 },
        { x: 40, y: 0, owner: ENEMY, troops: 5, capacity: 60 },
        { x: 0, y: 50, owner: ENEMY, troops: 40, capacity: 60 },
      ],
      [[0, 1], [0, 2], [1, 3], [2, 4]],
    );
    makeAutoReinforce(PLAYER, () => 10, flags(0), THIRD)(s, 1);
    expect(s.squads.map((q) => q.path)).toEqual([[2]]);
  });

  it("une petite place envoie une fois pleine, même si le seuil dépasse sa capacité", () => {
    const s = chain(3, 4);
    s.bases[0].capacity = 25;
    s.bases[0].troops = 25;
    makeAutoReinforce(PLAYER, () => 30, flags(0), THIRD)(s, 1);
    expect(s.squads).toHaveLength(1);
  });
});
