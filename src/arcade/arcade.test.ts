import { describe, expect, it } from "vitest";
import { LEVELS } from "../engine/level";
import { findPath } from "../engine/sim";
import { NEUTRAL, PLAYER } from "../engine/types";
import { SHAPES, dailyStage, isBoss, stage, threat } from "./ladder";
import { STAR_COINS, buy, canBuy, costOf, dailyDone, dayKey, finishDaily, finishLevel, newProgress, nextLevel, rankIndex, readProgress, starsFor, streakOn, totalStars, upgradeCost } from "./progress";

const G = { par: 100, allow: 3 };
const win = { won: true, seconds: 90, lost: 0 };
const NONE = newProgress().up;

describe("étoiles et pièces", () => {
  it("une étoile par objectif, aucune sans victoire", () => {
    expect(starsFor(win, G)).toBe(3);
    expect(starsFor({ ...win, seconds: 101 }, G)).toBe(2);
    expect(starsFor({ won: true, seconds: 200, lost: 9 }, G)).toBe(1);
    expect(starsFor({ ...win, won: false }, G)).toBe(0);
  });
  it("gagner ouvre le niveau suivant ; perdre ne change rien", () => {
    const p = newProgress();
    expect(finishLevel(p, 1, { ...win, won: false }, G, false).coins).toBe(0);
    expect(nextLevel(p)).toBe(1);
    const r = finishLevel(p, 1, { ...win, seconds: 200 }, G, false);
    expect(r).toMatchObject({ stars: 2, fresh: 2, unlocked: true });
    expect(nextLevel(p)).toBe(2);
    expect(p.coins).toBe(r.coins);
  });
  it("rejouer paie les étoiles manquantes, et ne fait jamais perdre un acquis", () => {
    const p = newProgress();
    finishLevel(p, 1, { won: true, seconds: 200, lost: 9 }, G, false);
    const before = p.coins;
    const r = finishLevel(p, 1, win, G, false);
    expect(r).toMatchObject({ fresh: 2, unlocked: false, record: true });
    expect(p.coins - before).toBeGreaterThanOrEqual(2 * STAR_COINS);
    finishLevel(p, 1, { won: true, seconds: 300, lost: 9 }, G, false);
    expect(p.stars[0]).toBe(3);
    expect(p.best[0]).toBe(90);
  });
  it("on ne peut pas sauter de niveau", () => {
    const p = newProgress();
    finishLevel(p, 5, win, G, false);
    expect(totalStars(p)).toBe(0);
    expect(p.coins).toBe(0);
  });
});

describe("améliorations", () => {
  it("coûtent de plus en plus cher, et s'arrêtent au maximum", () => {
    const p = newProgress();
    expect(canBuy(p, "farms")).toBe(false);
    expect(buy(p, "farms")).toBe(false);
    p.coins = 100_000;
    const first = costOf(p, "farms")!;
    expect(first).toBe(upgradeCost(0));
    while (canBuy(p, "farms")) buy(p, "farms");
    expect(p.up.farms).toBe(10);
    expect(costOf(p, "farms")).toBeNull();
  });
  it("s'appliquent aux niveaux, pas au défi du jour", () => {
    const up = { garrison: 5, farms: 5, boots: 5, walls: 5 };
    const base = stage(12, NONE).build();
    const s = stage(12, up).build();
    const mine = (x: typeof s) => x.bases.find((b) => b.owner === PLAYER)!.troops;
    expect(mine(s)).toBe(mine(base) + 10);
    expect(s.productionMul[PLAYER]).toBeCloseTo(1.2);
    expect(s.productionMul[2]).toBeUndefined();
    expect(dailyStage("2027-01-01").build().productionMul[PLAYER]).toBeUndefined();
  });
});

describe("échelle", () => {
  it("commence par les leçons, puis enchaîne sans fin", () => {
    expect(stage(1, NONE).notion).not.toBe("");
    expect(stage(LEVELS.length + 1, NONE).notion).toBe("");
    expect(stage(500, NONE).build().bases.length).toBeGreaterThan(5);
  });
  it.each(Array.from({ length: 40 }, (_, i) => i + 1))("niveau %i : jouable, chaque camp a sa place et un chemin vers les autres", (n) => {
    const st = stage(n, NONE);
    const s = st.build();
    const owners = new Set(s.bases.map((b) => b.owner).filter((o) => o !== NEUTRAL));
    expect([...owners].sort()).toEqual([PLAYER, ...st.ais.map((a) => a.owner)].sort());
    expect(st.foes).toBe(st.ais.length);
    const seen = new Set([0]);
    const todo = [0];
    while (todo.length) for (const v of s.links[todo.pop()!]) if (!seen.has(v)) (seen.add(v), todo.push(v));
    expect(seen.size).toBe(s.bases.length);
    const me = s.bases.find((b) => b.owner === PLAYER)!;
    expect(s.links[me.id].some((id) => findPath(s, me.id, id, PLAYER))).toBe(true);
  });
  it("est la même pour tout le monde", () => {
    expect(JSON.stringify(stage(23, NONE).build())).toBe(JSON.stringify(stage(23, NONE).build()));
  });
  it("durcit avec les niveaux, avec une forteresse tous les cinq niveaux après les leçons", () => {
    expect(threat(40)).toBeGreaterThan(threat(12));
    expect([5, 10, 11, 15, 20].map(isBoss)).toEqual([false, true, false, true, true]);
    const boss = stage(20, NONE).build();
    expect(boss.bases.filter((b) => b.owner === 2).length).toBeGreaterThan(1);
  });
  it("change de forme d'un niveau à l'autre", () => {
    for (let n = LEVELS.length + 1; n < 60; n++) if (!isBoss(n) && !isBoss(n + 1)) expect(stage(n, NONE).title).not.toBe(stage(n + 1, NONE).title);
    expect(SHAPES.length).toBeGreaterThanOrEqual(8);
  });
});

describe("défi du jour", () => {
  it("est le même toute la journée, et change le lendemain", () => {
    expect(JSON.stringify(dailyStage("2027-03-04").build())).toBe(JSON.stringify(dailyStage("2027-03-04").build()));
    expect(JSON.stringify(dailyStage("2027-03-04").build())).not.toBe(JSON.stringify(dailyStage("2027-03-05").build()));
  });
  it("la série monte jour après jour, et retombe si l'on en saute un", () => {
    const p = newProgress();
    finishDaily(p, "2027-02-27", win, G);
    finishDaily(p, "2027-02-28", win, G);
    expect(finishDaily(p, "2027-03-01", win, G).unlocked).toBe(true); // passage de mois
    expect(p.daily.streak).toBe(3);
    expect(streakOn(p, "2027-03-02")).toBe(3);
    expect(streakOn(p, "2027-03-03")).toBe(0);
    finishDaily(p, "2027-03-03", win, G);
    expect(p.daily.streak).toBe(1);
  });
  it("se rejoue pour améliorer son temps, sans repayer la récompense", () => {
    const p = newProgress();
    finishDaily(p, "2027-03-01", { won: true, seconds: 150, lost: 9 }, G);
    const coins = p.coins;
    const r = finishDaily(p, "2027-03-01", { won: true, seconds: 120, lost: 9 }, G);
    expect(r).toMatchObject({ record: true, coins: 0 });
    expect(p.coins).toBe(coins);
    expect(p.daily).toMatchObject({ time: 120, streak: 1 });
    expect(dailyDone(p, "2027-03-01")).toBe(true);
  });
  it("suit la date locale", () => expect(dayKey(new Date(2027, 0, 5, 23, 59))).toBe("2027-01-05"));
});

describe("sauvegarde", () => {
  it("se relit à l'identique, et survit à un contenu abîmé", () => {
    const p = newProgress();
    finishLevel(p, 1, win, G, false);
    expect(readProgress(JSON.stringify(p))).toEqual(p);
    expect(readProgress("{oups")).toEqual(newProgress());
    expect(readProgress(null)).toEqual(newProgress());
  });
  it("reprend les chapitres déjà terminés de l'ancienne version", () => {
    const p = readProgress(null, [0, 1, 2, 4]);
    expect(p.stars).toEqual([1, 1, 1]); // le chapitre 5 sans le 4 ne compte pas : l'échelle se monte dans l'ordre
    expect(nextLevel(p)).toBe(4);
  });
  it("le rang monte avec le niveau", () => {
    expect(rankIndex(1)).toBe(0);
    expect(rankIndex(13)).toBe(3);
    expect(rankIndex(999)).toBe(8);
  });
});
