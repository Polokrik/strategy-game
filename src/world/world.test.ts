import { describe, expect, it } from "vitest";
import { AGES, LAST_YEAR, PERIODS, START_YEAR, ageAt, formatYear, fromBCE, nextYear, stepAt, turnsBetween } from "./calendar";
import { GIFT, MAX_PACTS, SUPPORT, TRUCE_TURNS, answer, bond, breakPact, diplomacyTurn, gift, moodOf, propose, refusalOf, supportOf, trustOf } from "./diplomacy";
import {
  MAX_CHANCE,
  MIN_CHANCE,
  FLOW_KEEP,
  MAX_RAIDS,
  atFront,
  canMarch,
  continentsOf,
  enough,
  growthOf,
  loreGain,
  march,
  muster,
  plannedMoves,
  setFlow,
  sourcesFor,
  spareOf,
  split,
  canAttack,
  capacityOf,
  deserialize,
  endTurn,
  newWorld,
  playerAttack,
  serialize,
  targetsOf,
  LORE_MAX,
  holdChance,
  learn,
  loreCost,
  loreOf,
  attackOf,
  defenseOf,
  sparedOf,
  loreCap,
  chanceOf,
  forcesOf,
  settleRaid,
  winChance,
} from "./rules";
import { dotAt, stepOf } from "./markers";
import { battleFor, contextOf, defenseContext, foeHandicap, startingForces } from "./battle";
import { CONTINENTS, type Forces, REGIONS, type RegionId, THEATRES, type WorldState, regionsOf, societies, troopsOf } from "./state";

/** Attaque avec `n` troupes prises aux régions voisines de la cible. */
const force = (w: WorldState, to: RegionId, n: number): Forces => split(w, sourcesFor(w, w.player, to), n);
const reach = (w: WorldState, to: RegionId): number => muster(w, sourcesFor(w, w.player, to));

describe("calendrier", () => {
  it("affiche les dates sans année zéro", () => {
    expect(formatYear(START_YEAR)).toBe("3000 av. J.-C.");
    expect(formatYear(0)).toBe("1 av. J.-C.");
    expect(formatYear(1)).toBe("1 apr. J.-C.");
    expect(formatYear(1492)).toBe("1492");
  });
  it("avance de 200 ans au début, et ne dépend que de la date", () => {
    expect(stepAt(START_YEAR)).toBe(200);
    expect(formatYear(nextYear(START_YEAR))).toBe("2800 av. J.-C.");
  });
  it("change de pas aux seuils, sans jamais sauter par-dessus", () => {
    // de 1000 av. J.-C. à 500 il y a 1 499 ans (pas d'année zéro) : le dernier tour est écourté pour tomber sur 500
    expect(nextYear(351)).toBe(500);
    expect(stepAt(500)).toBe(80);
    for (const p of PERIODS.slice(0, -1)) expect(stepAt(p.until - 1)).toBe(1);
  });
  it("traverse six âges de dix tours, onze pour le dernier, et s'arrête pile en 2026", () => {
    expect(AGES).toHaveLength(6);
    expect(AGES.map((from, i) => turnsBetween(from, AGES[i + 1] ?? LAST_YEAR))).toEqual([10, 10, 10, 10, 10, 11]);
    expect(AGES.map(ageAt)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(ageAt(AGES[1] - 1)).toBe(1);
    let y = START_YEAR;
    while (y < LAST_YEAR) y = nextYear(y);
    expect(y).toBe(LAST_YEAR);
  });
  it("traverse le passage à notre ère sans date impossible", () => {
    let y = fromBCE(150);
    y = nextYear(y);
    expect(formatYear(y)).toBe("1 apr. J.-C.");
  });
});

describe.each(Object.values(THEATRES))("carte du théâtre $id", (th) => {
  it("a des voisinages réciproques, et aucune région isolée", () => {
    for (const r of th.regions) {
      expect(r.neighbors.length, r.id).toBeGreaterThan(0);
      for (const n of r.neighbors) expect(REGIONS[n].neighbors, `${r.id} / ${n}`).toContain(r.id);
    }
  });
  it("est d'un seul tenant : toute région est joignable depuis toute autre", () => {
    const seen = new Set([th.regions[0].id]);
    const todo = [th.regions[0].id];
    while (todo.length) for (const n of REGIONS[todo.pop()!].neighbors) if (!seen.has(n)) (seen.add(n), todo.push(n));
    expect(seen.size).toBe(th.regions.length);
  });
  it("ne porte aucun nom d'État", () => {
    for (const r of th.regions) expect(r.name).not.toMatch(/France|Espagne|Allemagne|Royaume|Empire|Italie|Angleterre|Mongolie|Chine|Inde$|Russie|Brésil$|Corée|Inde|Canada|États/);
  });
});

describe("carte du monde", () => {
  it("ne partage aucun identifiant avec l'autre théâtre", () => {
    const all = Object.values(THEATRES).flatMap((th) => th.regions.map((r) => r.id));
    expect(new Set(all).size).toBe(all.length);
  });
  it("couvre six continents, chacun avec plusieurs régions", () => {
    expect(Object.keys(CONTINENTS)).toHaveLength(6);
    for (const ids of Object.values(CONTINENTS)) expect(ids.length).toBeGreaterThanOrEqual(6);
    expect(Object.values(CONTINENTS).flat()).toHaveLength(THEATRES.monde.regions.length);
  });
  it("un continent entier rapporte du savoir", () => {
    const w = newWorld("nil", 3);
    const before = loreGain(w, w.player);
    for (const id of CONTINENTS.afrique) w.owner[id] = w.player;
    expect(continentsOf(w, w.player)).toEqual(["afrique"]);
    expect(loreGain(w, w.player)).toBeGreaterThan(before + 3);
  });
});

describe("chances de victoire", () => {
  it("suit le rapport de forces : 50 % à égalité, 90 % à dix contre un", () => {
    expect(winChance(100, 100)).toBeCloseTo(0.5, 5);
    expect(winChance(250, 25)).toBe(0.9);
    expect(winChance(200, 100)).toBeGreaterThan(0.7);
    expect(winChance(200, 100)).toBeLessThan(0.8);
  });
  it("ne garantit jamais rien, dans un sens ni dans l'autre", () => {
    expect(winChance(100000, 1)).toBe(MAX_CHANCE);
    expect(winChance(1, 100000)).toBe(MIN_CHANCE);
  });
  it("vaut pour les deux camps : la puissance joue symétriquement", () => {
    expect(winChance(100, 100, 2, 1)).toBeCloseTo(winChance(200, 100), 5);
    expect(winChance(100, 100, 1, 2)).toBeCloseTo(winChance(50, 100), 5);
  });
  it("le tirage automatique respecte la chance affichée", () => {
    let wins = 0;
    const N = 400;
    for (let seed = 1; seed <= N; seed++) {
      const w = newWorld("bassin-parisien", seed);
      const target = targetsOf(w, w.player)[0];
      const sent = w.troops[target]; // à égalité : 50 %
      if (playerAttack(w, target, force(w, target, sent))?.won) wins++;
    }
    expect(wins / N).toBeGreaterThan(0.42);
    expect(wins / N).toBeLessThan(0.58);
  });
});

describe("partie", () => {
  it("commence en 3000 av. J.-C. avec une région, des rivaux éloignés et des communautés locales", () => {
    const w = newWorld("armorique", 7);
    expect(formatYear(w.year)).toBe("3000 av. J.-C.");
    expect(regionsOf(w, w.player)).toEqual(["armorique"]);
    expect(societies(w)).toHaveLength(5);
    for (const s of societies(w)) if (s !== w.player) expect(REGIONS[s].neighbors).not.toContain("armorique");
    expect(Object.values(w.owner).filter((o) => o === null).length).toBe(THEATRES["europe-ouest"].regions.length - 5);
  });
  it("n'attaque que les voisines, avec des troupes qu'on a", () => {
    const w = newWorld("armorique", 7);
    expect(targetsOf(w, w.player)).toEqual(["val-de-loire"]);
    expect(canAttack(w, w.player, "provence", [["armorique", 10]])).toBe(false);
    expect(canAttack(w, w.player, "val-de-loire", [["armorique", spareOf(w, "armorique") + 1]])).toBe(false);
    expect(canAttack(w, w.player, "val-de-loire", [["armorique", spareOf(w, "armorique")]])).toBe(true);
    expect(canAttack(w, w.player, "val-de-loire", [])).toBe(false);
  });
  it("une victoire donne la région et coûte des troupes ; un échec en coûte aussi", () => {
    const w = newWorld("armorique", 7);
    const before = troopsOf(w, w.player);
    const e = playerAttack(w, "val-de-loire", force(w, "val-de-loire", 40), true)!;
    expect(e.won).toBe(true);
    expect(w.owner["val-de-loire"]).toBe(w.player);
    expect(troopsOf(w, w.player)).toBeLessThan(before);
    const w2 = newWorld("armorique", 7);
    playerAttack(w2, "val-de-loire", force(w2, "val-de-loire", 40), false);
    expect(w2.owner["val-de-loire"]).toBeNull();
    expect(troopsOf(w2, w2.player)).toBeLessThan(before);
    expect(troopsOf(w2, w2.player)).toBeGreaterThan(0);
  });
  it("le temps avance à chaque tour, que le joueur conquière ou non", () => {
    const w = newWorld("armorique", 7);
    const r = endTurn(w);
    expect(r.years).toBe(200);
    expect(formatYear(w.year)).toBe("2800 av. J.-C.");
    expect(w.turn).toBe(1);
  });
  it("garde des effectifs entiers, positifs et sous la capacité pendant 300 tours", () => {
    const w = newWorld("bassin-parisien", 3);
    for (let i = 0; i < 300 && w.status === "playing"; i++) {
      endTurn(w);
      for (const id of Object.keys(w.troops)) {
        expect(Number.isInteger(w.troops[id])).toBe(true);
        expect(w.troops[id]).toBeGreaterThanOrEqual(1);
      }
    }
    expect(w.turn).toBeGreaterThan(0);
    for (const id of Object.keys(w.troops)) if (w.owner[id] === null) expect(w.troops[id]).toBeLessThanOrEqual(capacityOf(w, id));
  });
  it("est reproductible : même graine et mêmes ordres, même histoire, y compris après sauvegarde", () => {
    const play = (reload: boolean) => {
      let w = newWorld("meseta-nord", 99);
      for (let i = 0; i < 30 && w.status === "playing"; i++) {
        const t = targetsOf(w, w.player).sort()[0];
        if (t) playerAttack(w, t, force(w, t, Math.floor(reach(w, t) / 2)));
        w.reserves = true;
        endTurn(w);
        if (reload) w = deserialize(serialize(w))!;
      }
      return serialize(w);
    };
    expect(play(true)).toBe(play(false));
  });
  it("refuse une version inconnue, reprend la version 1", () => {
    const w = newWorld("armorique", 1);
    expect(deserialize(serialize(w))).toEqual(w);
    expect(deserialize(serialize({ ...w, version: 0 as never }))).toBeNull();
    expect(deserialize("n'importe quoi")).toBeNull();
    const { spent: _s, lore: _l, raids: _r, flows: _f, reserves: _e, ...old } = w;
    const back = deserialize(JSON.stringify({ ...old, version: 1 }))!;
    expect(back.owner).toEqual(w.owner);
    expect(attackOf(back, back.player)).toBe(1);
    endTurn(back);
    expect(back.turn).toBe(1);
  });
  it("reprend la version 2 : une attaque en attente, sans lieu de départ, est levée", () => {
    const { flows: _f, reserves: _e, ...old } = newWorld("armorique", 1);
    const back = deserialize(JSON.stringify({ ...old, version: 2, raids: [{ attacker: old.rivals[0], target: "armorique", sent: 20 }] }))!;
    expect(back).toMatchObject({ version: 4, flows: {}, reserves: false, raids: [], pacts: [], offers: [] });
    endTurn(back);
    expect(back.turn).toBe(1);
  });
  it("une armée victorieuse se repose : on ne conquiert pas le monde en un tour", () => {
    const w = newWorld("massif-central", 5);
    const first = targetsOf(w, w.player)[0];
    playerAttack(w, first, force(w, first, reach(w, first)), true);
    expect(spareOf(w, first)).toBe(0);
    for (const id of targetsOf(w, w.player)) expect(reach(w, id)).toBe(0);
    endTurn(w);
    while (w.raids.length) settleRaid(w, true);
    expect(spareOf(w, first)).toBeGreaterThan(0);
  });
});

describe("déplacements et flux", () => {
  /** trois régions en chaîne : Nil, désert Libyque, Maghreb ; les deux premières touchent aussi la Nubie */
  const chain = () => {
    const w = newWorld("nil", 5);
    for (const id of ["desert-libyque", "maghreb"]) w.owner[id] = "nil";
    w.owner.nubie = null;
    Object.assign(w.troops, { nil: 60, "desert-libyque": 40, maghreb: 5, nubie: 25 });
    return w;
  };
  it("déplace autant de troupes qu'on veut, à travers ses terres, une fois par tour", () => {
    const w = chain();
    const total = troopsOf(w, "nil");
    expect(march(w, "nil", "maghreb", 50)).toBe(true);
    expect(w.troops).toMatchObject({ nil: 10, maghreb: 55 });
    expect(troopsOf(w, "nil")).toBe(total);
    expect(spareOf(w, "maghreb")).toBe(4); // les cinquante arrivées se reposent, un gardien reste
    expect(march(w, "maghreb", "desert-libyque", 10)).toBe(false);
  });
  it("refuse de traverser des terres qui ne sont pas à soi, et de vider une région", () => {
    const w = chain();
    w.owner["desert-libyque"] = null;
    expect(canMarch(w, "nil", "maghreb")).toBe(false);
    expect(canMarch(w, "nil", "nil")).toBe(false);
    expect(march(chain(), "nil", "desert-libyque", 60)).toBe(false);
  });
  it("une attaque regroupe plusieurs régions voisines, chacune à proportion", () => {
    const w = chain();
    const from = sourcesFor(w, "nil", "nubie");
    expect(from).toEqual(["nil", "desert-libyque"]);
    const f = split(w, from, 50);
    expect(f.reduce((n, [, k]) => n + k, 0)).toBe(50);
    expect(canAttack(w, "nil", "nubie", f)).toBe(true);
    playerAttack(w, "nubie", f, true);
    expect(w.owner.nubie).toBe("nil");
    expect(w.troops.nil + w.troops["desert-libyque"]).toBe(50);
  });
  it("propose de quoi être favori, sans vider ses régions", () => {
    const w = chain();
    const n = enough(w, "nil", "nubie", reach(w, "nubie"));
    expect(n).toBeLessThan(reach(w, "nubie"));
    expect(winChance(n, w.troops.nubie)).toBeGreaterThanOrEqual(0.85);
  });
  it("un flux envoie le surplus à chaque tour et garde une garnison", () => {
    const w = chain();
    expect(setFlow(w, "nil", "maghreb")).toBe(true);
    const keep = Math.ceil(capacityOf(w, "nil") * FLOW_KEEP);
    expect(plannedMoves(w)).toEqual([{ from: "nil", to: "maghreb", n: 60 - keep }]);
    expect(endTurn(w).moves).toHaveLength(1);
    expect(deserialize(serialize(w))!.flows).toEqual(w.flows);
  });
  it("deux flux opposés s'annulent, et un flux meurt avec la région qu'il visait", () => {
    const w = chain();
    setFlow(w, "nil", "desert-libyque");
    setFlow(w, "desert-libyque", "nil");
    expect(w.flows).toEqual({ "desert-libyque": "nil" });
    setFlow(w, "desert-libyque", "maghreb");
    w.owner.maghreb = null;
    expect(plannedMoves(w)).toEqual([]);
  });
  it("les réserves de l'arrière montent au front, celles du front ne bougent pas", () => {
    const w = newWorld("nil", 5);
    for (const id of ["sahara", ...REGIONS.sahara.neighbors]) w.owner[id] = "nil";
    w.troops.sahara = 50;
    expect(atFront(w, "sahara")).toBe(false);
    expect(plannedMoves(w)).toEqual([]);
    w.reserves = true;
    const m = plannedMoves(w);
    expect(m.map((x) => x.from)).toEqual(["sahara"]);
    expect(atFront(w, m[0].to)).toBe(true);
  });
  it("la croissance annoncée est celle qui arrive ; une région trop pleine fond doucement", () => {
    const w = newWorld("nouvelle-zelande", 5);
    const id = w.player;
    const n = w.troops[id];
    const g = growthOf(w, id);
    endTurn(w);
    if (w.owner[id] === id && !w.raids.length) expect(w.troops[id]).toBe(n + g);
    w.troops[id] = capacityOf(w, id) + 50;
    expect(growthOf(w, id)).toBe(-10);
  });
  it("on gagne le monde en tenant l'objectif, sans attendre le tour suivant", () => {
    const w = chain();
    for (const r of THEATRES.monde.regions.filter((r) => w.owner[r.id] !== "nil" && r.id !== "nubie").slice(0, THEATRES.monde.goal - 4)) w.owner[r.id] = "nil";
    playerAttack(w, "nubie", force(w, "nubie", 40), true);
    expect(w.status).toBe("won");
  });
  it("jamais plus de deux attaques à la fois contre le joueur", () => {
    for (let seed = 1; seed <= 4; seed++) {
      const w = newWorld("anatolie", seed);
      for (let i = 0; i < 40 && w.status === "playing"; i++) {
        endTurn(w);
        expect(w.raids.length).toBeLessThanOrEqual(MAX_RAIDS);
        while (w.raids.length) settleRaid(w, true);
      }
    }
  });
});

describe("unités et savoirs", () => {
  it("rapportent des points à chaque tour, et coûtent de plus en plus cher", () => {
    const w = newWorld("bassin-parisien", 2);
    expect(learn(w, w.player, "fields")).toBe(false);
    loreOf(w, w.player).points = loreCost(0);
    expect(learn(w, w.player, "fields")).toBe(true);
    expect(loreOf(w, w.player)).toMatchObject({ points: 0, fields: 1 });
    expect(loreCost(1)).toBeGreaterThan(loreCost(0));
    expect(loreCost(1, "foot")).toBeGreaterThan(loreCost(1));
    endTurn(w);
    expect(loreOf(w, w.player).points).toBeGreaterThan(0);
  });
  it("un rang d'unités n'est ouvert que par son âge, jamais par la conquête", () => {
    const w = newWorld("nil", 2);
    loreOf(w, "nil").points = 999;
    for (const r of THEATRES.monde.regions.slice(0, 40)) w.owner[r.id] = "nil";
    expect(loreCap(w, "foot")).toBe(1);
    expect(learn(w, "nil", "foot")).toBe(false);
    w.year = AGES[1];
    expect(learn(w, "nil", "foot")).toBe(true);
    expect(learn(w, "nil", "foot")).toBe(false);
    expect(loreOf(w, "nil").foot).toBe(2);
  });
  it("chaque lignée a son rôle : résister, frapper, épargner des pertes", () => {
    const w = newWorld("nil", 2);
    const target = REGIONS.nil.neighbors[0];
    w.owner[target] = null;
    w.troops[target] = 50;
    const before = chanceOf(w, "nil", target, 50);
    loreOf(w, "nil").siege = 3;
    expect(attackOf(w, "nil")).toBeCloseTo(1.4);
    expect(chanceOf(w, "nil", target, 50)).toBeGreaterThan(before);
    loreOf(w, "nil").foot = 4;
    expect(defenseOf(w, "nil")).toBeCloseTo(1.6);
    const lost = (horse: number) => {
      const x = newWorld("nil", 2);
      Object.assign(x.troops, { nil: 120, [target]: 50 });
      x.owner[target] = null;
      loreOf(x, "nil").horse = horse;
      const total = troopsOf(x, "nil");
      playerAttack(x, target, [["nil", 100]], true);
      return total - troopsOf(x, "nil");
    };
    expect(sparedOf(w, "nil")).toBe(0);
    expect(lost(6)).toBeLessThan(lost(1));
  });
  it("la date annonce le nouvel âge, et les communautés locales se défendent mieux", () => {
    const w = newWorld("nil", 2);
    const first = defenseOf(w, null);
    const ages: number[] = [];
    for (let i = 0; i < 20 && w.status === "playing"; i++) {
      const r = endTurn(w);
      if (r.age) ages.push(r.age);
      while (w.raids.length) settleRaid(w, true);
    }
    expect(ages).toEqual([2, 3]);
    expect(defenseOf(w, null)).toBeGreaterThan(first);
  });
  it("les autres peuples s'équipent aussi, sans jamais dépasser l'âge", () => {
    const w = newWorld("nil", 4);
    for (let i = 0; i < 25 && w.status === "playing"; i++) {
      endTurn(w);
      while (w.raids.length) settleRaid(w, true);
    }
    const ranks = w.rivals.map((s) => loreOf(w, s)).flatMap((l) => [l.foot, l.horse, l.siege]);
    expect(Math.max(...ranks)).toBeGreaterThan(1);
    expect(Math.max(...ranks)).toBeLessThanOrEqual(ageAt(w.year));
  });
  it("les greniers augmentent la capacité, avec un plafond", () => {
    const w = newWorld("bassin-parisien", 2);
    const cap = capacityOf(w, w.player);
    Object.assign(loreOf(w, w.player), { fields: 2 });
    expect(capacityOf(w, w.player)).toBeGreaterThan(cap);
    Object.assign(loreOf(w, w.player), { points: 999, fields: LORE_MAX });
    expect(learn(w, w.player, "fields")).toBe(false);
  });
});

describe("accords entre peuples", () => {
  /** le joueur et un rival, voisins ; un second rival touche les deux */
  const met = () => {
    const w = newWorld("nil", 5);
    for (const id of Object.keys(w.owner)) w.owner[id] = null;
    const [a, b] = w.rivals;
    Object.assign(w.owner, { nil: "nil", nubie: a, "desert-libyque": b });
    Object.assign(w.troops, { nil: 80, nubie: 40, "desert-libyque": 40, tchad: 30 });
    return { w, a, b };
  };
  it("une réponse se voit d'avance : pas de tirage au sort, et une raison en cas de refus", () => {
    const { w, a } = met();
    expect(refusalOf(w, a, "ally")).toBe("first");
    expect(refusalOf(w, a, "truce")).toBeNull();
    w.trust[a] = -60;
    expect(refusalOf(w, a, "truce")).toBe("cold");
    expect(propose(w, a, "truce")).toBe(false);
    expect(refusalOf(w, w.rivals[4], "truce")).toBe("far");
  });
  it("une trêve interdit d'attaquer, dans les deux sens, puis s'éteint", () => {
    const { w, a } = met();
    expect(targetsOf(w, "nil")).toContain("nubie");
    expect(propose(w, a, "truce")).toBe(true);
    expect(targetsOf(w, "nil")).not.toContain("nubie");
    expect(targetsOf(w, a)).not.toContain("nil");
    expect(canAttack(w, "nil", "nubie", [["nil", 10]])).toBe(false);
    w.turn += TRUCE_TURNS;
    diplomacyTurn(w);
    expect(bond(w, "nil", a)).toBeUndefined();
    expect(targetsOf(w, "nil")).toContain("nubie");
  });
  it("la confiance mène à l'alliance, et un allié pèse dans les combats voisins", () => {
    const { w, a } = met();
    loreOf(w, "nil").points = 10 * GIFT;
    propose(w, a, "truce");
    const theirs = loreOf(w, a).points;
    const before = moodOf(w, a);
    expect(gift(w, a)).toBe(true);
    expect(loreOf(w, a).points).toBe(theirs + GIFT);
    expect(moodOf(w, a)).toBeGreaterThan(before);
    gift(w, a);
    expect(propose(w, a, "ally")).toBe(true);
    // la Nubie, alliée, touche le Tchad : une part de ses troupes compte dans l'attaque
    w.owner["desert-libyque"] = "nil";
    const alone = chanceOf(newWorld("nil", 5), "nil", "tchad", 0);
    expect(alone).toBe(0);
    expect(supportOf(w, "nil", "tchad", null)).toBe(Math.floor(40 * SUPPORT));
    expect(forcesOf(w, "nil", "tchad", 30).attack).toBe(30 + Math.floor(40 * SUPPORT));
    w.turn += 50;
    diplomacyTurn(w);
    expect(bond(w, "nil", a)?.kind).toBe("ally"); // l'alliance du joueur dure jusqu'à la rupture
  });
  it("rompre laisse un tour de répit et coûte la confiance de tous", () => {
    const { w, a, b } = met();
    propose(w, a, "truce");
    expect(breakPact(w, a)).toBe(true);
    expect(canAttack(w, "nil", "nubie", [["nil", 10]])).toBe(false);
    expect(trustOf(w, a)).toBe(-40);
    expect(trustOf(w, b)).toBe(-10);
    expect(breakPact(w, a)).toBe(false);
    w.turn++;
    diplomacyTurn(w);
    expect(bond(w, "nil", a)).toBeUndefined();
  });
  it("pas plus de trois accords, et un peuple trop puissant fait peur", () => {
    const { w } = met();
    const near = ["nubie", "desert-libyque", "cote-du-levant", "arabie"];
    near.forEach((id, i) => {
      w.owner[id] = w.rivals[i];
      w.trust[w.rivals[i]] = 60;
    });
    near.forEach((_, i) => expect(propose(w, w.rivals[i], "truce")).toBe(i < MAX_PACTS));
    expect(refusalOf(w, w.rivals[3], "truce")).toBe("full");
    w.pacts = [];
    for (const r of THEATRES.monde.regions.filter((r) => !near.includes(r.id)).slice(0, 75)) w.owner[r.id] = "nil";
    w.trust = {};
    expect(refusalOf(w, w.rivals[0], "truce")).toBe("fear");
  });
  it("une proposition attend la réponse, et bloque les attaques jusque-là", () => {
    const { w, a } = met();
    w.offers = [{ from: a, kind: "truce" }];
    expect(canAttack(w, "nil", "desert-libyque", [["nil", 10]])).toBe(false);
    answer(w, true);
    expect(bond(w, "nil", a)?.kind).toBe("truce");
    expect(canAttack(w, "nil", "desert-libyque", [["nil", 10]])).toBe(true);
  });
  it("aucun peuple n'attaque celui avec qui il a un accord, pendant toute une partie", () => {
    const w = newWorld("nil", 3);
    let seen = 0;
    for (let i = 0; i < 40 && w.status === "playing"; i++) {
      seen = Math.max(seen, w.pacts.length);
      const pacts = w.pacts.map((p) => ({ ...p }));
      for (const e of endTurn(w).events) expect(pacts.some((p) => [p.a, p.b].includes(e.attacker) && [p.a, p.b].includes(e.defender!) && e.attacker !== e.defender), `${e.attacker} / ${e.defender}`).toBe(false);
      while (w.offers.length) answer(w, true);
      for (const r of w.raids) expect(bond(w, r.attacker, "nil")).toBeUndefined();
      while (w.raids.length) settleRaid(w, true);
    }
    expect(seen).toBeGreaterThan(0);
  });
});

describe("fin de partie", () => {
  it("en 2026, le peuple le plus étendu l'emporte", () => {
    const end = (mine: number) => {
      const w = newWorld("nil", 5);
      for (const id of Object.keys(w.owner)) w.owner[id] = null;
      const ids = Object.keys(w.owner).filter((id) => id !== "nil");
      w.owner.nil = "nil";
      for (const id of ids.slice(0, mine - 1)) w.owner[id] = "nil";
      for (const id of ids.slice(-15)) w.owner[id] = w.rivals[0];
      w.year = 2020;
      endTurn(w);
      expect(w.year).toBe(LAST_YEAR);
      return w.status;
    };
    expect(end(40)).toBe("won");
    expect(end(3)).toBe("lost");
  });
});

describe("anciennes parties du monde", () => {
  it("une partie à 64 régions passe à 133 sans perdre une terre, et l'outillage est remboursé", () => {
    const w = newWorld("nil", 5);
    const kept = ["nil", "sahara", "maghreb", "arabie", "congo", "gange", "tibet", "alaska", "pampa", "est-australien"];
    const owner = Object.fromEntries(kept.map((id) => [id, id === "nil" || id === "sahara" ? "nil" : id === "gange" ? "gange" : null]));
    const { pacts: _p, trust: _t, offers: _o, asked: _a, ...rest } = w;
    const old = { ...rest, version: 3, rivals: ["gange"], owner, troops: Object.fromEntries(kept.map((id) => [id, 40])), lore: { nil: { points: 3, fields: 1, tools: 2, council: 0 }, gange: { points: 0, fields: 0, tools: 0, council: 1 } }, flows: { nil: "sahara" } };
    const back = deserialize(JSON.stringify(old))!;
    expect(back.version).toBe(4);
    expect(Object.keys(back.owner)).toHaveLength(THEATRES.monde.regions.length);
    for (const id of kept) expect(back.owner[id]).toBe(owner[id]);
    expect(regionsOf(back, "nil").length).toBeGreaterThan(2);
    expect(loreOf(back, "nil")).toEqual({ points: 3 + loreCost(0) + loreCost(1), fields: 1, council: 0, foot: 1, horse: 1, siege: 1 });
    endTurn(back);
    expect(back.turn).toBe(w.turn + 1);
  });
});

describe("attaques contre le joueur", () => {
  /** une partie où un rival voisin, bien plus fort, va attaquer */
  const raided = () => {
    for (let seed = 1; seed < 200; seed++) {
      const w = newWorld("bassin-parisien", seed);
      w.owner["val-de-loire"] = w.rivals[0];
      w.troops["val-de-loire"] = 300;
      w.troops["bassin-parisien"] = 10;
      endTurn(w);
      if (w.raids.length) return w;
    }
    throw new Error("aucune attaque");
  };
  it("attendent sa réponse, et bloquent ses propres attaques tant qu'il n'a pas tranché", () => {
    const w = raided();
    expect(w.owner["bassin-parisien"]).toBe(w.player);
    expect(targetsOf(w, w.player).some((id) => canAttack(w, w.player, id, [[w.player, 1]]))).toBe(false);
    expect(holdChance(w, w.raids[0])).toBeLessThan(0.5);
  });
  it("une défense gagnée garde la région, une défense perdue la donne", () => {
    const w = raided();
    settleRaid(w, true);
    expect(w.owner["bassin-parisien"]).toBe(w.player);
    const l = raided();
    settleRaid(l, false);
    expect(l.owner["bassin-parisien"]).not.toBe(l.player);
    expect(l.status).toBe("lost"); // c'était sa seule région
  });
  it("sans réponse, le tour suivant les résout tout seul", () => {
    const w = raided();
    endTurn(w);
    expect(w.raids.every((r) => w.owner[r.target] === w.player)).toBe(true);
  });
});

describe("batailles du monde", () => {
  it("traduisent le rapport de forces, dans les deux sens", () => {
    expect(startingForces(4).player).toBeGreaterThan(startingForces(4).foe);
    expect(startingForces(1).player).toBe(startingForces(1).foe);
    expect(foeHandicap(0.5)).toBeGreaterThan(foeHandicap(2));
  });
  it("donnent un niveau jouable, en attaque comme en défense", () => {
    const w = newWorld("bassin-parisien", 3);
    const a = battleFor(contextOf(w, "val-de-loire", 40)).build();
    const d = battleFor(defenseContext(w, { attacker: w.rivals[0], target: "bassin-parisien", forces: [[w.rivals[0], 60]] })).build();
    for (const s of [a, d]) expect(new Set(s.bases.map((b) => b.owner)).size).toBe(3);
  });
  it("chaque camp y amène ses propres unités ; les montés vont plus vite", () => {
    const w = newWorld("bassin-parisien", 3);
    Object.assign(loreOf(w, w.player), { foot: 3, horse: 4, siege: 2 });
    const s = battleFor(contextOf(w, "val-de-loire", 40)).build();
    expect(s.kits?.[1]).toEqual({ foot: 3, horse: 4, siege: 2 });
    expect(s.speedMul[1]).toBeGreaterThan(s.speedMul[2]);
  });
});

describe("échelle des repères de la carte", () => {
  it("grossit par petits paliers, sans jamais reculer quand on zoome", () => {
    let last = 0;
    for (let detail = 1; detail <= 18; detail *= 1.01) {
      const step = stepOf(detail);
      // le palier le plus proche : la planche des repères ne s'étire jamais de plus de 4,5 %
      expect(Math.abs(Math.log2(detail / step))).toBeLessThan(1 / 16 + 1e-6);
      const dot = dotAt(step);
      expect(dot).toBeGreaterThanOrEqual(last);
      if (last) expect(dot - last).toBeLessThanOrEqual(0.25);
      last = dot;
    }
  });
});
