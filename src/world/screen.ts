import { sfx } from "../audio";
import type { BattleRequest, BattleResult } from "../battle";
import { percent, t } from "../i18n";
import { type IconName, icon } from "../icons";
import { type View, pixelRatio } from "../render";
import { buzz } from "../settings";
import { store } from "../store";
import { $, type ResultSpec, ask, btn, chip, el, fmtTime, label } from "../ui";
import { battleFor, contextOf, defenseContext } from "./battle";
import { START_YEAR, formatYear, stepAt } from "./calendar";
import { type WorldPulse, WORLD_MARGIN, WORLD_SIZE, drawWorld, regionAt, toneOf } from "./render";
import {
  LORE_MAX,
  available,
  baseCapacity,
  canAttack,
  canLearn,
  capacityOf,
  chanceOf,
  deserialize,
  endTurn,
  holdChance,
  learn,
  loreCost,
  loreGain,
  loreOf,
  newWorld,
  playerAttack,
  powerOf,
  serialize,
  settleRaid,
  targetsOf,
} from "./rules";
import { LORES, type LoreId, REGIONS, type RegionId, THEATRE, type WorldEvent, type WorldState, regionName, regionsOf, societyName, troopsOf } from "./state";

const KEY = "conquete.monde";
const MAX_ZOOM = 3.5;
const LORE_ICONS: Record<LoreId, IconName> = { fields: "wheat", tools: "hammer", council: "council" };

/** Ce que l'écran Monde demande au reste du jeu : il ne connaît ni l'échelle ni la campagne de France. */
export interface WorldHost {
  mode(m: "world" | "menu"): void;
  layout(): void;
  battle(r: BattleRequest): void;
  result(r: ResultSpec): void;
}

export function createWorldScreen(host: WorldHost) {
  let world = deserialize(store(KEY));
  let picking = false;
  let pick: RegionId | null = null;
  let selected: RegionId | null = null;
  let sent = 0;
  let zoom = 1;
  let center = { x: WORLD_SIZE.w / 2, y: WORLD_SIZE.h / 2 };
  /** doigts posés : un seul déplace la carte, deux la zooment */
  const fingers = new Map<number, { x: number; y: number }>();
  let gesture = { moved: false, spread: 0, zoom: 1 };
  /** attaques du dernier tour, montrées un instant sur la carte */
  let pulses: WorldPulse[] = [];
  let now = 0;

  const save = (): void => {
    if (world) store(KEY, serialize(world));
  };

  /** La vue de base (carte entière) transformée par le zoom et le déplacement du joueur. */
  function viewOf(base: View): View {
    const cx = base.offX + (WORLD_SIZE.w * base.scale) / 2;
    const cy = base.offY + (WORLD_SIZE.h * base.scale) / 2;
    const scale = base.scale * zoom;
    return { ...base, scale, offX: cx - center.x * scale, offY: cy - center.y * scale };
  }
  function setZoom(next: number): void {
    zoom = Math.min(MAX_ZOOM, Math.max(1, next));
    if (zoom === 1) center = { x: WORLD_SIZE.w / 2, y: WORLD_SIZE.h / 2 };
  }

  /* ---------- fiche ---------- */

  const face = (color: string | null, head: string, title: string, note: string): void => {
    $("wp-dot").hidden = color === null;
    if (color) $("wp-dot").style.background = color;
    $("wp-faction").textContent = head;
    $("wp-name").textContent = title;
    $("wp-note").textContent = note;
  };

  function render(): void {
    const main = btn("wp-main");
    const auto = btn("wp-auto");
    const end = btn("wp-end");
    const chips = $("wp-chips");
    chips.replaceChildren();
    $("wp-send").hidden = true;
    auto.hidden = true;
    main.hidden = true;
    main.disabled = false;
    end.hidden = true;
    $("wp-log").replaceChildren();
    $("world-panel").classList.remove("raid");
    for (const id of ["world-troops", "world-land", "world-lore"]) $(id).hidden = picking;

    if (picking) {
      $("world-when").textContent = formatYear(START_YEAR);
      main.hidden = false;
      main.textContent = t("camp.startHere");
      main.disabled = pick === null;
      if (!pick) return face(null, t("world.theatre"), t("world.pick"), t("world.pickNote"));
      face(null, t("world.theatre"), regionName(pick), t("world.pickHint"));
      chips.append(chip(t("world.feeds", { n: baseCapacity(pick) })), chip(t("camp.neighbors", { n: REGIONS[pick].neighbors.length })));
      return;
    }

    const w = world!;
    $("world-when").textContent = t("world.when", { year: formatYear(w.year), n: w.turn + 1 });
    $("world-troops").textContent = t("world.troops", { n: troopsOf(w, w.player) });
    $("world-land").textContent = t("world.regions", { n: regionsOf(w, w.player).length, total: THEATRE.regions.length });
    const mine = loreOf(w, w.player);
    $("lore-n").textContent = String(mine.points);
    btn("world-lore").classList.toggle("ready", LORES.some((id) => canLearn(w, w.player, id)));

    if (w.status !== "playing") {
      face(null, formatYear(w.year), t(w.status === "won" ? "world.wonTitle" : "world.lostTitle"), t("world.over"));
      return;
    }

    const raid = w.raids[0];
    if (raid) {
      const p = Math.round(holdChance(w, raid) * 100);
      $("world-panel").classList.add("raid");
      face(toneOf(w, raid.attacker).fill, t("world.raid"), regionName(raid.target), t("world.raidText", { who: societyName(raid.attacker), name: regionName(raid.target), n: raid.sent, def: w.troops[raid.target] }));
      chips.append(chip(t("world.raidOdds", { n: p }), p < 50 ? "alert" : p >= 75 ? "good" : ""));
      main.hidden = false;
      main.textContent = t("world.defend");
      auto.hidden = false;
      label(auto, t("world.resolve"), percent(p));
      return;
    }

    end.hidden = false;
    label(end, t("world.end"), t("world.years", { n: stepAt(w.year) }));
    if (!selected) {
      face(toneOf(w, w.player).fill, t("world.yours"), t("world.choose"), t("world.chooseNote"));
      $("wp-log").replaceChildren(...w.log.slice(-3).map((l) => el("li", "", l)));
      return;
    }

    const owner = w.owner[selected];
    const own = owner === w.player;
    face(toneOf(w, owner).fill, own ? t("world.yours") : societyName(owner), regionName(selected), "");
    chips.append(chip(t("world.troops", { n: w.troops[selected] })), chip(t("world.capacity", { n: capacityOf(w, selected) })));
    if (powerOf(w, owner) > 1) chips.append(chip(t("world.power", { n: Math.round(powerOf(w, owner) * 100) })));
    const say = (key: "world.own" | "world.far" | "world.empty" | "world.oddsNote"): void => void ($("wp-note").textContent = t(key));
    if (own) return say("world.own");
    if (!targetsOf(w, w.player).includes(selected)) return say("world.far");
    const max = available(w, w.player);
    if (max < 1) return say("world.empty");
    sent = Math.min(max, Math.max(1, sent || Math.ceil(max / 2)));
    const range = $("wp-range") as HTMLInputElement;
    range.max = String(max);
    range.value = String(sent);
    range.style.setProperty("--fill", `${(sent / max) * 100}%`);
    $("wp-send").hidden = false;
    $("wp-sent").textContent = t("world.sent", { n: sent, max });
    const p = Math.round(chanceOf(w, w.player, selected, sent) * 100);
    chips.append(chip(t("world.odds", { n: p }), p < 50 ? "alert" : p >= 75 ? "good" : ""));
    say("world.oddsNote");
    main.hidden = false;
    main.textContent = t("world.play");
    auto.hidden = false;
    label(auto, t("world.resolve"), percent(p));
  }

  function refresh(): void {
    render();
    host.layout();
  }

  /* ---------- ordres ---------- */

  function pulse(events: readonly (WorldEvent | null)[]): void {
    const w = world!;
    for (const e of events) if (e) pulses.push({ from: e.attacker, to: e.target, won: e.won, tone: toneOf(w, e.attacker), start: now });
  }

  function report(e: WorldEvent | null, defending: boolean): void {
    if (!e) return;
    const good = defending ? !e.won : e.won;
    sfx(good ? "capture" : "lost", 1);
    buzz(good ? 22 : [30, 40, 30]);
    pulse([e]);
  }

  /** Après une bataille jouée : l'écran de fin, puis retour à la carte. */
  function comeBack(r: BattleResult, title: string, then: () => void): void {
    const go = (): void => {
      host.mode("world");
      then();
      save();
      sent = 0;
      refresh();
      checkEnd();
    };
    if (r.retreated) return go();
    host.result({
      won: r.won,
      title,
      stats: [
        { label: t("end.time"), value: fmtTime(r.seconds) },
        { label: t("end.captures"), value: String(r.captures) },
        { label: t("end.land"), value: `${r.land}/${r.total}` },
      ],
      actions: [{ text: t("common.continue"), kind: "green", run: go }],
    });
  }

  function act(play: boolean): void {
    const w = world;
    if (!w) return;
    const raid = w.raids[0];
    if (raid) {
      if (!play) {
        report(settleRaid(w), true);
        save();
        refresh();
        return checkEnd();
      }
      return host.battle({
        def: { ...battleFor(defenseContext(w, raid)), notion: "" },
        pauseText: t("pause.worldDefend"),
        retreat: true,
        done: (r) => comeBack(r, t(r.won ? "end.regionHeld" : "end.regionLost"), () => report(settleRaid(w, r.won), true)),
      });
    }
    if (!selected || !canAttack(w, w.player, selected, sent)) return;
    const target = selected;
    const n = sent;
    if (!play) {
      report(playerAttack(w, target, n), false);
      save();
      sent = 0;
      refresh();
      return checkEnd();
    }
    host.battle({
      def: { ...battleFor(contextOf(w, target, n)), notion: "" },
      pauseText: t("pause.world"),
      retreat: true,
      done: (r) => comeBack(r, t(r.won ? "end.regionWon" : "end.repelled"), () => report(playerAttack(w, target, n, r.won), false)),
    });
  }

  function checkEnd(): void {
    const w = world!;
    // tout prendre met fin à la partie sans attendre le tour suivant
    if (w.status === "playing" && regionsOf(w, w.player).length === THEATRE.regions.length) w.status = "won";
    if (w.status === "playing") return;
    save();
    render();
    const won = w.status === "won";
    sfx(won ? "win" : "lose");
    host.result({
      won,
      title: t(won ? "world.wonTitle" : "world.lostTitle"),
      stats: [
        { label: t("end.time"), value: t("end.years", { n: w.year - START_YEAR }) },
        { label: t("end.land"), value: `${regionsOf(w, w.player).length}/${THEATRE.regions.length}` },
      ],
      actions: [{ text: t("common.menu"), kind: "green", run: () => host.mode("menu") }],
    });
  }

  function nextTurn(): void {
    const w = world;
    if (!w || picking || w.raids.length) return;
    const r = endTurn(w);
    sfx("turn");
    pulse(r.events);
    if (w.raids.length) {
      sfx("warn");
      buzz([40, 60, 40]);
    }
    save();
    sent = 0;
    selected = null;
    refresh();
    checkEnd();
  }

  /* ---------- savoirs ---------- */

  function renderLore(): void {
    const w = world!;
    const l = loreOf(w, w.player);
    $("lore-points").textContent = `${t("world.lorePoints", { n: l.points })} · ${t("world.loreGain", { n: loreGain(w, w.player) })}`;
    $("lore-list").replaceChildren(
      ...LORES.map((id) => {
        const b = el("button", "btn btn-gold");
        const maxed = l[id] >= LORE_MAX;
        if (maxed) b.textContent = t("common.max");
        else b.append(icon("hammer", 2), String(loreCost(l[id])));
        b.disabled = !canLearn(w, w.player, id);
        b.addEventListener("click", () => {
          if (!learn(w, w.player, id)) return;
          sfx("build");
          buzz(15);
          save();
          renderLore();
          render();
        });
        return el("li", "", icon(LORE_ICONS[id], 3), el("div", "mtext", t(`lore.${id}`), el("small", "", t(`lore.${id}.desc`)), pips(l[id], LORE_MAX)), b);
      }),
    );
  }

  /* ---------- branchements ---------- */

  $("wp-main").addEventListener("click", () => {
    if (!picking) return act(true);
    if (!pick) return;
    world = newWorld(pick);
    picking = false;
    selected = null;
    sfx("build");
    save();
    refresh();
  });
  $("wp-auto").addEventListener("click", () => act(false));
  $("wp-end").addEventListener("click", nextTurn);
  $("wp-range").addEventListener("input", (e) => {
    sent = Number((e.target as HTMLInputElement).value);
    render();
  });
  $("world-plus").addEventListener("click", () => setZoom(zoom + 0.6));
  $("world-minus").addEventListener("click", () => setZoom(zoom - 0.6));
  $("world-back").addEventListener("click", () => host.mode("menu"));
  $("world-lore").addEventListener("click", () => {
    if (!world || picking) return;
    sfx("click");
    renderLore();
    $("lore").hidden = false;
  });
  $("lore-ok").addEventListener("click", () => ($("lore").hidden = true));
  $("w-continue").addEventListener("click", () => open(false));
  $("w-new").addEventListener("click", async () => {
    if (saved() && !(await ask(t("world.replace"), t("camp.replaceOk")))) return;
    open(true);
  });

  const saved = (): WorldState | null => (world?.status === "playing" ? world : null);

  function open(fresh: boolean): void {
    picking = fresh || !saved();
    pick = null;
    selected = null;
    pulses = [];
    setZoom(1);
    host.mode("world");
    refresh();
  }

  function select(id: RegionId | null): void {
    if (id) sfx("click");
    if (picking) pick = id;
    else {
      if (id !== selected) sent = 0;
      selected = id;
    }
    refresh();
  }

  const spread = (): number => {
    const [a, b] = [...fingers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

  return {
    renderMenu(): void {
      const s = saved();
      const cont = btn("w-continue");
      cont.hidden = !s;
      cont.textContent = s ? t("world.continue", { year: formatYear(s.year) }) : "";
      btn("w-new").className = `btn ${s ? "btn-blue" : "btn-green"}`;
    },
    relabel(): void {
      if (picking || world) render();
    },
    draw(ctx: CanvasRenderingContext2D, base: View, time: number, preview: boolean): void {
      now = time;
      pulses = pulses.filter((p) => time - p.start < 1.6);
      const w = preview ? world : picking ? null : world;
      const live = !preview && !picking && w !== null && w.status === "playing";
      drawWorld(ctx, preview ? base : viewOf(base), w, {
        selected: preview ? null : picking ? pick : selected,
        attackable: live && w.raids.length === 0 && available(w, w.player) > 0 ? targetsOf(w, w.player) : [],
        raid: live ? (w.raids[0] ?? null) : null,
        pulses: preview ? [] : pulses,
        zoom: preview ? 1 : zoom,
        time,
      });
    },
    down(e: PointerEvent): void {
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (fingers.size === 1) gesture = { moved: false, spread: 0, zoom };
      else if (fingers.size === 2) gesture = { moved: true, spread: spread(), zoom };
    },
    move(e: PointerEvent, base: View): void {
      const f = fingers.get(e.pointerId);
      if (!f) return;
      const dx = e.clientX - f.x;
      const dy = e.clientY - f.y;
      if (fingers.size === 1 && !gesture.moved && Math.hypot(dx, dy) < 8) return;
      f.x = e.clientX;
      f.y = e.clientY;
      if (fingers.size === 2 && gesture.spread > 0) return setZoom(gesture.zoom * (spread() / gesture.spread));
      gesture.moved = true;
      if (zoom <= 1 || fingers.size > 1) return;
      const k = pixelRatio() / (base.scale * zoom);
      center.x = Math.min(WORLD_SIZE.w, Math.max(0, center.x - dx * k));
      center.y = Math.min(WORLD_SIZE.h, Math.max(0, center.y - dy * k));
    },
    up(e: PointerEvent, base: View): void {
      if (!fingers.delete(e.pointerId) || gesture.moved || fingers.size > 0) return;
      const v = viewOf(base);
      const k = pixelRatio();
      select(regionAt((e.clientX * k - v.offX) / v.scale - WORLD_MARGIN, (e.clientY * k - v.offY) / v.scale - WORLD_MARGIN));
    },
    cancel(e: PointerEvent): void {
      fingers.delete(e.pointerId);
    },
    wheel(e: WheelEvent): void {
      setZoom(zoom * (e.deltaY < 0 ? 1.12 : 1 / 1.12));
    },
  };
}

/** Pastilles de niveau : pleines jusqu'à `n`, vides ensuite. */
export function pips(n: number, max: number): HTMLElement {
  const box = el("span", "pips");
  for (let i = 0; i < max; i++) box.append(el("i", i < n ? "on" : ""));
  return box;
}
