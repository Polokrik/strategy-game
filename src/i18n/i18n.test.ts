import { afterEach, describe, expect, it } from "vitest";
import { MAP, SCENARIOS } from "../campaign/france";
import { factionText, historyNote, provinceName } from "../campaign/names";
import { LEVELS } from "../engine/level";
import { THEATRES, regionName } from "../world/state";
import { EN } from "./en";
import { FR, type Key } from "./fr";
import { detectLang, setLang, t, tight } from "./index";

afterEach(() => setLang("fr"));
const holes = (s: string): string[] => [...new Set([...s.matchAll(/\{(\w+)/g)].map((m) => m[1]))].sort();
/** identiques dans les deux langues, à raison */
const SAME = new Set(["nav.play", "pause.title", "camp.missions", "camp.diff.0", "camp.diff.2", "common.menu", "common.max", "era.0.perk", "era.3", "nav.label", "up.farms.desc", "world.land.europe", "game.pause", "camp.missionsOf", "camp.provinces", "camp.held", "camp.heldStyle", "diplo.ally", "diplo.mood.0", "unit.siege.1"]);

describe("dictionnaires", () => {
  const keys = Object.keys(FR) as Key[];
  it("ont les mêmes clés et les mêmes trous", () => {
    expect(Object.keys(EN).sort()).toEqual([...keys].sort());
    for (const k of keys) expect(holes(EN[k]), k).toEqual(holes(FR[k]));
  });
  it("n'oublient aucune traduction", () => {
    const forgotten = keys.filter((k) => EN[k] === FR[k] && !SAME.has(k) && /[a-zà-ÿ]{4}/i.test(FR[k].replace(/\{[^}]*\}/g, "")));
    expect(forgotten).toEqual([]);
  });
  it("l'anglais ne garde aucun accent français", () => {
    for (const k of keys) expect(EN[k].replace("Conquête", ""), k).not.toMatch(/[àâçèéêëîïôùûœ«»]/i);
  });
});

describe("t", () => {
  it("accorde selon la langue : zéro est singulier en français, pluriel en anglais", () => {
    expect(t("game.slots", { have: 0, cap: 1 })).toBe("0/1 case");
    expect(t("play.foes", { n: 0 })).toBe("0 adversaire");
    expect(t("play.foes", { n: 2 })).toBe("2 adversaires");
    setLang("en");
    expect(t("play.foes", { n: 0 })).toBe("0 opponents");
    expect(t("play.foes", { n: 1 })).toBe("1 opponent");
  });
  it("colle la ponctuation double au mot, en français seulement", () => {
    expect(t("end.win")).toBe("Victoire\u00a0!");
    expect(tight("« ici » : 5 %")).toBe("«\u00a0ici\u00a0»\u00a0: 5\u00a0%");
    setLang("en");
    expect(t("end.win")).toBe("Victory!");
  });
  it("suit la langue du navigateur, anglais par défaut", () => {
    expect(detectLang(["fr-CA", "en"])).toBe("fr");
    expect(detectLang(["de", "en-US", "fr"])).toBe("en");
    expect(detectLang(["pt-BR"])).toBe("en");
  });
});

describe("contenu", () => {
  it("chaque province, camp, région, leçon et scénario a son nom anglais", () => {
    setLang("en");
    for (const p of MAP.provinces) {
      expect(provinceName(p.id)).toBeTruthy();
      expect(historyNote(p.id, "FR")).not.toBe("FR");
    }
    expect(provinceName("normandie")).toBe("Normandy");
    expect(factionText("plantagenets")).toMatchObject({ name: "The Plantagenets", pl: 2 });
    for (const r of Object.values(THEATRES).flatMap((th) => th.regions)) expect(regionName(r.id)).not.toMatch(/^(Vallée|Plaine|Bassin|Côte)/);
    for (const l of LEVELS) expect(l.notion.en).not.toBe(l.notion.fr);
    for (const s of SCENARIOS) expect(s.blurb.en).not.toBe(s.blurb.fr);
  });
});
