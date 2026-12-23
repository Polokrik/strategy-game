import { pips } from "../army";
import { sfx } from "../audio";
import type { BattleRequest, BattleResult } from "../battle";
import { percent, t } from "../i18n";
import { type IconName, icon } from "../icons";
import { type View, pixelRatio } from "../render";
import { buzz } from "../settings";
import { store } from "../store";
import { $, type ResultSpec, ask, btn, chip, el, fmtTime, label, segmented, toast } from "../ui";
import { battleFor, contextOf, defenseContext } from "./battle";
import { START_YEAR, formatYear, stepAt } from "./calendar";
import { PULSE_TIME, type WorldOrder, type WorldPulse, WORLD_MARGIN, drawWorld, regionAt, sizeOfTheatre, toneOf } from "./render";
import {
  LORE_MAX,
  type Move,
  CONTINENT_LORE,
  atFront,
  baseCapacity,
  canAttack,
  canLearn,
  canMarch,
  capacityOf,
  chanceOf,
  continentsOf,
  deserialize,
  endTurn,
  enough,
  growthOf,
  holdChance,
  learn,
  loreCost,
  loreGain,
  loreOf,
  march,
  muster,
  newWorld,
  plannedMoves,
  playerAttack,
  powerOf,
  routeOf,
  serialize,
  setFlow,
  settleRaid,
  sourcesFor,
  spareOf,
  split,
  targetsOf,
} from "./rules";
import {
  CONTINENTS,
  type ContinentId,
  LORES,
  type LoreId,
  REGIONS,
  type RegionId,
  THEATRES,
  type TheatreId,
  type WorldEvent,
  type WorldState,
  regionName,
  regionsOf,
  sizeOf,
  societyName,
  troopsOf,
} from "./state";

/** Une partie par théâtre : l'Europe garde la clé d'origine, donc les parties déjà commencées. */
const KEYS: Record<TheatreId, string> = { monde: "conquete.monde.entier", "europe-ouest": "conquete.monde" };
const KEY_THEATRE = "conquete.monde.theatre";
const KEY_LESSON = "conquete.monde.geste";
const THEATRE_IDS: readonly TheatreId[] = ["monde", "europe-ouest"];
/** Grossissement, en pixels d'écran par unité de carte : celui d'une région confortable au doigt, et le plus fort. */
const ZOOM_PLAY = 7;
const ZOOM_MAX = 15;
/** Largeur de carte visible au début, sur un écran étroit. */
const SPAN = 62;
const LORE_ICONS: Record<LoreId, IconName> = { fields: "wheat", tools: "hammer", council: "council" };

/** Ce que l'écran Monde demande au reste du jeu : il ne connaît ni l'échelle ni la campagne de France. */
export interface WorldHost {
  mode(m: "world" | "menu"): void;
  layout(): void;
  /** place laissée à la carte par l'interface, en pixels d'écran */
  area(): { w: number; h: number };
  battle(r: BattleRequest): void;
  result(r: ResultSpec): void;
}

export function createWorldScreen(host: WorldHost) {
  let theatre: TheatreId = store(KEY_THEATRE) === "europe-ouest" ? "europe-ouest" : "monde";
  const worlds: Record<TheatreId, WorldState | null> = { monde: deserialize(store(KEYS.monde)), "europe-ouest": deserialize(store(KEYS["europe-ouest"])) };
  let world = worlds[theatre];
  let picking = false;
  let pick: RegionId | null = null;
  /** région dont la fiche est ouverte */
  let selected: RegionId | null = null;
  /** ordre en préparation : d'où partent les troupes, et vers où */
  let order: { from: RegionId[]; off: Set<RegionId>; to: RegionId } | null = null;
  /** région qui attend qu'on touche sa destination (l'autre façon de donner un ordre, sans glisser) */
  let aim: RegionId | null = null;
  let sent = 0;
  let moves: Pick<Move, "from" | "to">[] = [];

  /* la caméra : grossissement en pixels d'écran par unité (null : automatique) et point visé */
  let zoom: number | null = null;
  let center = { x: 0, y: 0 };
  let base: View = { w: 1, h: 1, scale: 1, offX: 0, offY: 0 };
  /** doigts posés : un seul donne un ordre depuis une région à soi, ou déplace la carte ; deux la déplacent et la zooment */
  const fingers = new Map<number, { x: number; y: number }>();
  let gesture = { moved: false, spread: 0, zoom: 1, x: 0, y: 0 };
  /** régions traversées par le doigt pendant un ordre */
  let trail: RegionId[] | null = null;
  let taught = store(KEY_LESSON) !== null;
  /** mouvements du dernier tour, montrés un instant sur la carte */
  let pulses: WorldPulse[] = [];
  let grown: { list: [RegionId, number][]; start: number } = { list: [], start: -9 };
  let now = 0;

  const save = (): void => {
    if (world) store(KEYS[theatre], serialize(world));
  };
  const map = () => THEATRES[theatre];

  /* ---------- caméra ---------- */

  const fit = (): number => base.scale / pixelRatio();
  function auto(): number {
    const a = host.area();
    // au choix du départ on montre toute la hauteur du monde ; en jeu, des régions assez grandes pour le doigt
    return picking ? Math.min(ZOOM_PLAY, a.h / sizeOfTheatre(map()).h) : Math.min(ZOOM_PLAY, a.w / SPAN);
  }
  const scaleNow = (): number => Math.min(ZOOM_MAX, Math.max(fit(), zoom ?? auto()));
  /** La vue de base (carte entière) transformée par le zoom et le déplacement du joueur, sans jamais sortir de la carte. */
  function viewOf(): View {
    const size = sizeOfTheatre(map());
    const cx = base.offX + (size.w * base.scale) / 2;
    const cy = base.offY + (size.h * base.scale) / 2;
    const s = scaleNow();
    const a = host.area();
    const hold = (v: number, len: number, room: number): number => {
      const half = room / 2 / s;
      return half * 2 >= len ? len / 2 : Math.min(len - half, Math.max(half, v));
    };
    center = { x: hold(center.x, size.w, a.w), y: hold(center.y, size.h, a.h) };
    const scale = s * pixelRatio();
    return { ...base, scale, offX: cx - center.x * scale, offY: cy - center.y * scale };
  }
  /** Point de la carte sous un point de l'écran. */
  function under(x: number, y: number): { x: number; y: number } {
    const v = viewOf();
    const k = pixelRatio();
    return { x: (x * k - v.offX) / v.scale, y: (y * k - v.offY) / v.scale };
  }
  const regionUnder = (x: number, y: number): RegionId | null => {
    const p = under(x, y);
    return regionAt(map(), p.x - WORLD_MARGIN, p.y - WORLD_MARGIN);
  };
  /** Change le grossissement en gardant sous le doigt ce qui y était. */
  function setZoom(next: number, x?: number, y?: number): void {
    const p = x === undefined ? null : under(x, y!);
    zoom = Math.min(ZOOM_MAX, Math.max(fit(), next));
    if (!p) return;
    const q = under(x!, y!);
    center.x += p.x - q.x;
    center.y += p.y - q.y;
  }
  const pan = (dx: number, dy: number): void => {
    center.x -= dx / scaleNow();
    center.y -= dy / scaleNow();
  };
  const lookAt = (id: RegionId): void => void (center = { x: REGIONS[id].x + WORLD_MARGIN, y: REGIONS[id].y + WORLD_MARGIN });

  /* ---------- fiche ---------- */

  const face = (color: string | null, head: string, title: string, note: string): void => {
    $("wp-dot").hidden = color === null;
    if (color) $("wp-dot").style.background = color;
    $("wp-faction").textContent = head;
    $("wp-name").textContent = title;
    $("wp-note").textContent = note;
  };

  const signed = (n: number): string => (n > 0 ? `+${n}` : String(n));
  const live = (): boolean => !picking && world?.status === "playing";
  /** Régions qui participent vraiment à l'ordre : celles que le joueur n'a pas écartées. */
  const givers = (): RegionId[] => (order ? order.from.filter((id) => !order!.off.has(id)) : []);

  function render(): void {
    const main = btn("wp-main");
    const second = btn("wp-auto");
    const end = btn("wp-end");
    const chips = $("wp-chips");
    chips.replaceChildren();
    $("wp-from").replaceChildren();
    $("wp-send").hidden = true;
    second.hidden = true;
    second.disabled = false;
    main.hidden = true;
    main.disabled = false;
    end.hidden = true;
    $("wp-log").replaceChildren();
    $("world-panel").classList.remove("raid");
    for (const id of ["world-troops", "world-land", "world-lore"]) $(id).hidden = picking;
    // un flux reste dessiné même quand il n'a rien à envoyer ce tour : sinon on le croirait effacé
    moves = !live() || world!.raids.length ? [] : [...Object.entries(world!.flows).map(([from, to]) => ({ from, to })), ...plannedMoves(world!).filter((m) => !world!.flows[m.from])];

    if (picking) {
      const head = t(`world.theatre.${theatre}`);
      $("world-when").textContent = formatYear(START_YEAR);
      main.hidden = false;
      main.textContent = t("camp.startHere");
      main.disabled = pick === null;
      if (!pick) return face(null, head, t("world.pick"), t("world.pickNote"));
      face(null, head, regionName(pick), t("world.pickHint"));
      chips.append(chip(t("world.feeds", { n: baseCapacity(pick) })), chip(t("camp.neighbors", { n: REGIONS[pick].neighbors.length })));
      return;
    }

    const w = world!;
    const lands = regionsOf(w, w.player);
    $("world-when").textContent = t("world.when", { year: formatYear(w.year), n: w.turn + 1 });
    $("world-troops").textContent = t("world.army", { n: troopsOf(w, w.player), up: signed(lands.reduce((n, id) => n + growthOf(w, id), 0)) });
    $("world-land").textContent = t("world.regions", { n: lands.length, total: map().goal });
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
      face(toneOf(w, raid.attacker).fill, t("world.raid"), regionName(raid.target), t("world.raidText", { who: societyName(raid.attacker), name: regionName(raid.target), n: sizeOf(raid.forces), def: w.troops[raid.target] }));
      chips.append(chip(t("world.raidOdds", { n: p }), p < 50 ? "alert" : p >= 75 ? "good" : ""));
      main.hidden = false;
      main.textContent = t("world.defend");
      second.hidden = false;
      label(second, t("world.resolve"), percent(p));
      return;
    }

    end.hidden = false;
    label(end, t("world.end"), t("world.years", { n: stepAt(w.year) }));
    if (order) return renderOrder(w);
    if (aim) return face(toneOf(w, w.player).fill, t("world.from", { name: regionName(aim) }), t("world.aim"), t("world.aimNote"));
    if (!selected) {
      face(toneOf(w, w.player).fill, t("world.yours"), t("world.choose"), t("world.chooseNote"));
      if (lands.length > 2) {
        second.hidden = false;
        label(second, t("world.reserves"), t(w.reserves ? "world.reservesOn" : "world.reservesOff"));
      }
      $("wp-log").replaceChildren(...w.log.slice(-2).map((l) => el("li", "", l)));
      return;
    }

    const owner = w.owner[selected];
    const own = owner === w.player;
    face(toneOf(w, owner).fill, own ? t("world.yours") : societyName(owner), regionName(selected), "");
    chips.append(chip(t("world.troops", { n: w.troops[selected] })));
    if (!own) {
      if (powerOf(w, owner) > 1) chips.append(chip(t("world.power", { n: Math.round(powerOf(w, owner) * 100) })));
      $("wp-note").textContent = t(targetsOf(w, w.player).includes(selected) ? "world.empty" : "world.far");
      return;
    }
    const grow = growthOf(w, selected);
    const cap = capacityOf(w, selected);
    const rest = w.spent[selected] ?? 0;
    chips.append(chip(t("world.growth", { n: signed(grow) }), grow < 0 ? "alert" : grow > 0 ? "good" : ""), chip(t("world.capacity", { n: cap })));
    if (rest > 0) chips.append(chip(t("world.resting", { n: rest })));
    const flow = w.flows[selected];
    $("wp-note").textContent = flow ? t("world.flowNote", { name: regionName(flow) }) : grow < 0 ? t("world.crowded", { n: cap }) : t("world.own");
    main.hidden = false;
    main.textContent = t("world.move");
    main.disabled = spareOf(w, selected) < 1;
    if (flow) {
      second.hidden = false;
      second.textContent = t("world.flowStop");
    }
  }

  /** Fiche d'un ordre : d'où partent les troupes, combien, et ce que ça donnera. */
  function renderOrder(w: WorldState): void {
    const o = order!;
    const own = w.owner[o.to] === w.player;
    const from = givers();
    const max = muster(w, from);
    sent = Math.min(max, Math.max(Math.min(1, max), sent));
    face(toneOf(w, w.owner[o.to]).fill, own ? t("world.toOwn") : t("world.toFoe", { who: societyName(w.owner[o.to]) }), regionName(o.to), t(own ? "world.moveNote" : "world.oddsNote"));
    if (o.from.length > 1)
      $("wp-from").replaceChildren(
        ...o.from.map((id) => {
          const b = el("button", "chip pick", `${regionName(id)} ${spareOf(w, id)}`);
          b.setAttribute("aria-pressed", String(!o.off.has(id)));
          b.addEventListener("click", () => {
            const all = sent >= muster(w, givers());
            if (!o.off.delete(id)) o.off.add(id);
            if (!givers().length) o.off.delete(id); // il faut bien que quelqu'un parte
            if (all) sent = Infinity;
            refresh();
          });
          return b;
        }),
      );
    $("wp-send").hidden = max < 1;
    const range = $("wp-range") as HTMLInputElement;
    range.max = String(max);
    range.value = String(sent);
    range.style.setProperty("--fill", `${max ? (sent / max) * 100 : 0}%`);
    $("wp-sent").textContent = t("world.sent", { n: sent, max });
    const main = btn("wp-main");
    const second = btn("wp-auto");
    main.hidden = second.hidden = false;
    main.disabled = sent < 1;
    if (own) {
      const after = w.troops[o.to] + sent;
      const cap = capacityOf(w, o.to);
      $("wp-chips").append(chip(`${w.troops[o.to]} → ${after}`, after > cap ? "alert" : "good"), chip(t("world.capacity", { n: cap })));
      label(main, t("world.move"), t("world.once"));
      label(second, t("world.flow"), t("world.flowEach"));
      return;
    }
    const p = Math.round(chanceOf(w, w.player, o.to, sent) * 100);
    $("wp-chips").append(chip(t("world.odds", { n: p }), p < 50 ? "alert" : p >= 75 ? "good" : ""), chip(t("world.defenders", { n: w.troops[o.to] })));
    if (powerOf(w, w.owner[o.to]) > 1) $("wp-chips").append(chip(t("world.power", { n: Math.round(powerOf(w, w.owner[o.to]) * 100) })));
    main.textContent = t("world.play");
    second.disabled = sent < 1;
    label(second, t("world.resolve"), percent(p));
  }

  function refresh(): void {
    render();
    host.layout();
  }

  /* ---------- ordres ---------- */

  /** Prépare un ordre depuis ces régions vers la cible. Renvoie faux, et dit pourquoi, s'il est impossible. */
  function prepare(from: readonly RegionId[], to: RegionId): boolean {
    const w = world!;
    const own = w.owner[to] === w.player;
    const able = from.filter((id) => id !== to && (own ? canMarch(w, id, to) : REGIONS[id].neighbors.includes(to)));
    if (!able.length) {
      toast(t(own ? "world.noPath" : targetsOf(w, w.player).includes(to) ? "world.closer" : "world.far"));
      return false;
    }
    if (!own && muster(w, able) < 1) {
      toast(t("world.empty"));
      return false;
    }
    order = { from: able, off: new Set(), to };
    selected = aim = null;
    sent = own ? muster(w, able) : enough(w, w.player, to, muster(w, able));
    if (!taught) store(KEY_LESSON, "1");
    taught = true;
    return true;
  }

  function marchNow(each: boolean): void {
    const w = world!;
    const o = order!;
    const from = givers();
    for (const [id, n] of split(w, from, sent)) {
      const route = routeOf(w, id, o.to);
      if (march(w, id, o.to, n)) pulses.push({ route, tone: toneOf(w, w.player), start: now });
    }
    if (each) for (const id of from) setFlow(w, id, o.to);
    sfx("send");
    buzz(12);
    selected = o.to;
    order = null;
    save();
    refresh();
  }

  function pulse(events: readonly (WorldEvent | null)[]): void {
    const w = world!;
    for (const e of events) if (e) pulses.push({ route: [e.from, e.target], won: e.won, tone: toneOf(w, e.attacker), start: now });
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
      order = null;
      save();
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
    if (!order) {
      if (!selected) {
        if (play) return;
        w.reserves = !w.reserves; // les réserves de l'arrière montent d'elles-mêmes au front
      } else if (play) {
        aim = selected;
        selected = null;
      } else setFlow(w, selected, null);
      sfx("click");
      save();
      return refresh();
    }
    if (w.owner[order.to] === w.player) return marchNow(!play);
    const target = order.to;
    const forces = split(w, givers(), sent);
    if (!canAttack(w, w.player, target, forces)) return;
    if (!play) {
      report(playerAttack(w, target, forces), false);
      order = null;
      save();
      refresh();
      return checkEnd();
    }
    host.battle({
      def: { ...battleFor(contextOf(w, target, sent)), notion: "" },
      pauseText: t("pause.world"),
      retreat: true,
      done: (r) => comeBack(r, t(r.won ? "end.regionWon" : "end.repelled"), () => report(playerAttack(w, target, forces, r.won), false)),
    });
  }

  function checkEnd(): void {
    const w = world!;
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
        { label: t("end.land"), value: `${regionsOf(w, w.player).length}/${map().regions.length}` },
      ],
      actions: [{ text: t("common.menu"), kind: "green", run: () => host.mode("menu") }],
    });
  }

  function nextTurn(): void {
    const w = world;
    if (!w || picking || w.raids.length) return;
    const r = endTurn(w);
    sfx("turn");
    for (const m of r.moves) pulses.push({ route: routeOf(w, m.from, m.to), tone: toneOf(w, w.player), start: now });
    pulse(r.events);
    grown = { list: r.grown, start: now + 0.3 };
    if (w.raids.length) {
      sfx("warn");
      buzz([40, 60, 40]);
    }
    save();
    selected = aim = order = null;
    if (w.raids.length) lookAt(w.raids[0].target);
    refresh();
    checkEnd();
  }

  /* ---------- savoirs ---------- */

  function renderLore(): void {
    const w = world!;
    const l = loreOf(w, w.player);
    $("lore-points").textContent = `${t("world.lorePoints", { n: l.points })} · ${t("world.loreGain", { n: loreGain(w, w.player) })}`;
    $("lore-note").textContent = `${theatre === "monde" ? `${t("world.continent", { n: CONTINENT_LORE })} ` : ""}${t("world.loreNote")}`;
    // sur la carte du monde, un continent entier rapporte du savoir : on montre où on en est
    const whole = continentsOf(w, w.player);
    $("lore-lands").replaceChildren(
      ...(theatre === "monde" ? (Object.keys(CONTINENTS) as ContinentId[]) : []).map((k) =>
        chip(`${t(`world.land.${k}`)} ${CONTINENTS[k].filter((id) => w.owner[id] === w.player).length}/${CONTINENTS[k].length}`, whole.includes(k) ? "good" : ""),
      ),
    );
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
    world = worlds[theatre] = newWorld(pick);
    picking = false;
    selected = aim = order = null;
    zoom = null;
    lookAt(pick);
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
  $("world-plus").addEventListener("click", () => setZoom(scaleNow() * 1.35));
  $("world-minus").addEventListener("click", () => setZoom(scaleNow() / 1.35));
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
    pick = selected = aim = order = trail = null;
    pulses = [];
    zoom = null;
    const w = world;
    // au choix du départ, on ouvre sur l'Ancien Monde ; ensuite, sur la région la plus forte du joueur
    if (picking) center = { x: map().width * 0.56, y: map().height / 2 };
    else if (w) lookAt([...regionsOf(w, w.player)].sort((a, b) => w.troops[b] - w.troops[a])[0]);
    host.mode("world");
    refresh();
  }

  function select(id: RegionId | null): void {
    const w = world;
    if (id) sfx("click");
    if (picking) pick = id;
    else if (live() && w && !w.raids.length) {
      const from = aim;
      order = aim = null;
      selected = id;
      if (id && from && id !== from) {
        if (prepare([from], id)) selected = null;
      } else if (id && w.owner[id] !== w.player) {
        // toucher une cible suffit : toutes les régions voisines qui ont des troupes proposent les leurs
        const near = sourcesFor(w, w.player, id);
        if (near.length) prepare(near, id);
      }
    }
    refresh();
  }

  const pair = (): { d: number; x: number; y: number } => {
    const [a, b] = [...fingers.values()];
    return { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  };

  /** Ce que donnerait l'ordre si le doigt se levait ici. */
  function draft(): WorldOrder | null {
    const w = world!;
    if (order) {
      const from = givers();
      const own = w.owner[order.to] === w.player;
      return { from, to: order.to, good: own || chanceOf(w, w.player, order.to, Math.max(1, sent)) >= 0.5 };
    }
    const f = [...fingers.values()][0];
    if (!trail || !gesture.moved || !f) return null;
    const p = under(f.x, f.y);
    const at = { x: p.x - WORLD_MARGIN, y: p.y - WORLD_MARGIN };
    const over = regionAt(map(), at.x, at.y);
    const to = over && trail.some((id) => id !== over) ? over : null;
    if (!to) return { from: trail, to: null, at };
    const own = w.owner[to] === w.player;
    const from = trail.filter((id) => id !== to && (own ? canMarch(w, id, to) : REGIONS[id].neighbors.includes(to)));
    if (!from.length) return { from: trail, to: null, at };
    const n = muster(w, from);
    const good = own || (n > 0 && chanceOf(w, w.player, to, n) >= 0.5);
    return { from, to, good, text: own ? `+${n}` : `${n} ${good ? ">" : "<"} ${w.troops[to]}` };
  }

  /** Le geste à montrer : de la région la plus forte vers sa voisine la plus faible. */
  function lesson(w: WorldState): [RegionId, RegionId] | null {
    const from = regionsOf(w, w.player).filter((id) => atFront(w, id)).sort((a, b) => spareOf(w, b) - spareOf(w, a))[0];
    const to = from && REGIONS[from].neighbors.filter((id) => w.owner[id] !== w.player).sort((a, b) => w.troops[a] - w.troops[b])[0];
    return to && spareOf(w, from) > 0 ? [from, to] : null;
  }

  /** Près du bord, la carte défile toute seule pendant un ordre : on peut viser plus loin que l'écran. */
  function drift(dt: number): void {
    const f = [...fingers.values()][0];
    if (!trail || !gesture.moved || !f) return;
    const a = host.area();
    const k = pixelRatio();
    const size = sizeOfTheatre(map());
    const cx = (base.offX + (size.w * base.scale) / 2) / k;
    const cy = (base.offY + (size.h * base.scale) / 2) / k;
    const push = (d: number, half: number): number => (Math.abs(d) > half - 34 ? Math.sign(d) * Math.min(34, Math.abs(d) - half + 34) * 9 * dt : 0);
    pan(-push(f.x - cx, a.w / 2), -push(f.y - cy, a.h / 2));
  }

  return {
    /** où une région se trouve à l'écran, pour les essais automatisés */
    where(id: RegionId): { x: number; y: number } {
      const v = viewOf();
      const k = pixelRatio();
      return { x: ((REGIONS[id].x + WORLD_MARGIN) * v.scale + v.offX) / k, y: ((REGIONS[id].y + WORLD_MARGIN) * v.scale + v.offY) / k };
    },
    extent: () => ({ ...sizeOfTheatre(map()), ox: 0, oy: 0 }),
    renderMenu(): void {
      const s = saved();
      segmented($("w-theatre"), THEATRE_IDS.map((id) => t(`world.theatre.${id}`)), THEATRE_IDS.indexOf(theatre), (i) => {
        theatre = THEATRE_IDS[i];
        world = worlds[theatre];
        store(KEY_THEATRE, theatre);
        sfx("click");
        host.mode("menu");
      });
      $("w-blurb").textContent = t(`world.blurb.${theatre}`);
      const cont = btn("w-continue");
      cont.hidden = !s;
      cont.textContent = s ? t("world.continue", { year: formatYear(s.year) }) : "";
      btn("w-new").className = `btn ${s ? "btn-blue" : "btn-green"}`;
    },
    relabel(): void {
      if (picking || world) render();
    },
    draw(ctx: CanvasRenderingContext2D, view: View, time: number, preview: boolean): void {
      const dt = Math.min(0.1, time - now);
      now = time;
      base = view;
      pulses = pulses.filter((p) => time - p.start < PULSE_TIME);
      const w = preview ? world : picking ? null : world;
      const playing = !preview && live() && w !== null;
      if (playing) drift(dt);
      const free = playing && !w.raids.length;
      const plan = free ? draft() : null;
      const targets = free && !plan ? targetsOf(w, w.player).filter((id) => muster(w, sourcesFor(w, w.player, id)) > 0) : [];
      drawWorld(ctx, preview ? base : viewOf(), map(), w, {
        selected: preview ? null : picking ? pick : (aim ?? selected),
        attackable: targets,
        raid: playing ? (w.raids[0] ?? null) : null,
        moves: free ? moves : [],
        order: plan,
        pulses: preview ? [] : pulses,
        grown: preview ? { list: [], start: -9 } : grown,
        lesson: free && !taught && !plan && !selected ? lesson(w) : null,
        time,
      });
    },
    down(e: PointerEvent): void {
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (fingers.size === 1) {
        gesture = { moved: false, spread: 0, zoom: scaleNow(), x: e.clientX, y: e.clientY };
        const w = world;
        const id = live() && w && !w.raids.length && e.button === 0 ? regionUnder(e.clientX, e.clientY) : null;
        trail = id && w!.owner[id] === w!.player && spareOf(w!, id) > 0 ? [id] : null;
      } else if (fingers.size === 2) {
        trail = null;
        const p = pair();
        gesture = { moved: true, spread: p.d, zoom: scaleNow(), x: p.x, y: p.y };
      }
    },
    move(e: PointerEvent): void {
      const f = fingers.get(e.pointerId);
      if (!f) return;
      const dx = e.clientX - f.x;
      const dy = e.clientY - f.y;
      if (fingers.size === 1 && !gesture.moved && Math.hypot(dx, dy) < 8) return;
      f.x = e.clientX;
      f.y = e.clientY;
      if (fingers.size === 2 && gesture.spread > 0) {
        const p = pair();
        pan(p.x - gesture.x, p.y - gesture.y);
        setZoom(gesture.zoom * (p.d / gesture.spread), p.x, p.y);
        gesture.x = p.x;
        gesture.y = p.y;
        return;
      }
      if (fingers.size > 1) return;
      if (!gesture.moved && trail) {
        order = aim = selected = null;
        refresh();
      }
      gesture.moved = true;
      if (!trail) return pan(dx, dy);
      const id = regionUnder(f.x, f.y);
      if (id && world!.owner[id] === world!.player && !trail.includes(id)) {
        trail.push(id);
        sfx("gather", trail.length);
        buzz(8);
      }
    },
    up(e: PointerEvent): void {
      if (!fingers.delete(e.pointerId) || fingers.size > 0) return;
      const path = trail;
      trail = null;
      const id = regionUnder(e.clientX, e.clientY);
      if (!gesture.moved) return select(id);
      if (!path || !id || !path.some((k) => k !== id)) return;
      prepare(path, id);
      refresh();
    },
    cancel(e: PointerEvent): void {
      fingers.delete(e.pointerId);
      trail = null;
    },
    wheel(e: WheelEvent): void {
      setZoom(scaleNow() * (e.deltaY < 0 ? 1.12 : 1 / 1.12), e.clientX, e.clientY);
    },
  };
}
