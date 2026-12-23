import { sfx } from "./audio";
import { AUTO_THRESHOLDS, autoStatus, makeAutoReinforce, suggestFlags } from "./engine/auto";
import { type LevelDef, makeLevelAis } from "./engine/level";
import { orient } from "./engine/orient";
import { OVERTIME_START, SEND_RATIO, findPath, send, step } from "./engine/sim";
import { type Base, type GameState, PLAYER, type Point } from "./engine/types";
import { Fx } from "./fx";
import { t } from "./i18n";
import { icon } from "./icons";
import { type AutoMark, type Preview, type View, drawBattle, drawHand, frameOf, shares } from "./render";
import { buzz } from "./settings";
import { store } from "./store";
import { GOLD, OWNER } from "./theme";
import { $, btn, fmtTime, toast } from "./ui";

/**
 * L'écran de bataille : il fait tourner le moteur, lit les gestes, déclenche sons et effets, et rend l'issue à celui qui
 * l'a lancé (échelle, campagne, monde). Il ne sait rien de ce qui se joue autour.
 */
export interface BattleResult {
  won: boolean;
  /** le joueur s'est retiré */
  retreated: boolean;
  seconds: number;
  captures: number;
  /** territoires perdus en route */
  lost: number;
  land: number;
  total: number;
  /** instants des ordres donnés, en secondes de jeu */
  orders: number[];
  /** seuil des renforts automatiques, 0 s'ils étaient coupés */
  auto: number;
}
export interface BattleRequest {
  def: LevelDef;
  /** ce que coûte l'abandon, dit dans la pause */
  pauseText: string;
  /** quitter compte pour une défaite (campagnes) ; sinon on revient simplement au menu */
  retreat: boolean;
  done(r: BattleResult): void;
  quit?(): void;
}
export interface BattleHost {
  /** passe à l'écran de bataille et recalcule la mise en page */
  enter(): void;
  layout(): void;
  isWide(): boolean;
  reducedMotion(): boolean;
}

const FIXED_DT = 1 / 60;
/** Un toucher compte pour un territoire s'il tombe à moins de cette distance (unités monde) de son centre. */
const TOUCH_RANGE = 19;
/** Pour ajouter un territoire au geste, il faut passer franchement dessus. */
const SWEEP_RANGE = 8.5;
const INTRO_SECONDS = 1.1;
const OUTRO_SECONDS = 1.35;
const COMBO_SECONDS = 5;
const KEY_AUTO = "conquete.auto";
const KEY_SPEED = "conquete.vitesse";

interface Drag {
  sources: number[];
  x: number;
  y: number;
}

export function createBattle(host: BattleHost) {
  let req: BattleRequest | null = null;
  let state: GameState | null = null;
  let ais: ((s: GameState, dt: number) => void)[] = [];
  let auto: ((s: GameState, dt: number) => void) | null = null;
  let autoOn = false;
  let autoThreshold = Number(store(KEY_AUTO) ?? 0);
  if (!(AUTO_THRESHOLDS as readonly number[]).includes(autoThreshold)) autoThreshold = 0;
  /** territoires cochés pour les renforts, dans l'ordre */
  let autoFlags: number[] = [];
  let speed = Number(store(KEY_SPEED)) === 2 ? 2 : 1;
  let paused = false;
  let intro = 0;
  let outro: { left: number; won: boolean } | null = null;
  let acc = 0;
  const drags = new Map<number, Drag>();
  const fx = new Fx();
  let tally = { captures: 0, lost: 0, combo: 0, comboAt: -99, orders: [] as number[], overtime: false, swept: false, warned: new Set<number>() };
  let seen = new WeakSet<object>();
  let lastSquad = 0;

  function start(r: BattleRequest): void {
    req = r;
    state = r.def.build();
    ais = makeLevelAis(r.def);
    autoFlags = [];
    autoOn = false;
    auto = r.def.auto ? makeAutoReinforce(PLAYER, () => (autoOn ? autoThreshold : 0), () => autoFlags, undefined, r.def.autoBonus) : null;
    drags.clear();
    fx.clear();
    fx.calm = host.reducedMotion();
    tally = { captures: 0, lost: 0, combo: 0, comboAt: -99, orders: [], overtime: false, swept: false, warned: new Set() };
    seen = new WeakSet();
    lastSquad = 0;
    outro = null;
    acc = 0;
    intro = INTRO_SECONDS;
    shareKey = "";
    $("intro-title").textContent = r.def.title;
    $("intro-text").textContent = r.def.notion;
    $("intro").hidden = false;
    $("intro").classList.toggle("long", r.def.notion.length > 0);
    // un niveau qui explique quelque chose attend que le joueur ait lu ; les autres partent tout seuls
    if (r.def.notion) intro = Infinity;
    renderDock();
    renderSpeed();
    $("dock").hidden = !r.def.auto;
    host.enter();
  }

  /* ---------- pause et fin ---------- */

  function setPaused(on: boolean): void {
    paused = on && state !== null && outro === null;
    $("pause").hidden = !paused;
    if (!paused || !req) return;
    drags.clear();
    $("pause-text").textContent = req.pauseText;
    $("pause-quit").textContent = t(req.retreat ? "pause.retreat" : "pause.quit");
  }

  function finish(won: boolean, retreated = false): void {
    if (!state || !req) return;
    const s = state;
    const r = req;
    const result: BattleResult = {
      won,
      retreated,
      seconds: s.time,
      captures: tally.captures,
      lost: tally.lost,
      land: s.bases.filter((b) => b.owner === PLAYER).length,
      total: s.bases.length,
      orders: tally.orders,
      auto: autoOn ? autoThreshold : 0,
    };
    leave();
    r.done(result);
  }
  function leave(): void {
    state = null;
    req = null;
    outro = null;
    setPaused(false);
    $("intro").hidden = true;
  }

  function quit(): void {
    if (!req) return;
    if (req.retreat) return finish(false, true);
    const back = req.quit;
    leave();
    back?.();
  }

  /* ---------- ce qui vient de se passer : sons, effets, comptes ---------- */

  const tones = (owner: number): string[] => [OWNER[owner].fill, OWNER[owner].dark, "#ffffff"];

  function watch(s: GameState): void {
    for (const q of s.squads)
      if (q.id > lastSquad) {
        lastSquad = q.id;
        const b = s.bases[q.from];
        fx.pop(b.id);
        fx.burst(b.x, b.y + 3, ["#d9c9a0", "#ffffff"], 5, 9, { life: 0.4, g: 0 });
        const to = s.bases[q.path[q.path.length - 1]];
        if (q.owner !== PLAYER && to.owner === PLAYER && q.count > to.troops && !tally.warned.has(q.id)) {
          tally.warned.add(q.id);
          sfx("warn");
        }
      }
    for (const h of s.hits) {
      if (seen.has(h)) continue;
      seen.add(h);
      const b = s.bases[h.base];
      const mine = h.by === PLAYER;
      const against = h.was === PLAYER;
      fx.pop(b.id);
      if (h.captured) {
        fx.burst(b.x, b.y, tones(h.by), 26, 34, { up: 12, g: 46, life: 0.8 });
        fx.ring(b.x, b.y, OWNER[h.by].fill, 17);
        if (mine) {
          tally.captures++;
          tally.combo = s.time - tally.comboAt < COMBO_SECONDS ? tally.combo + 1 : 1;
          tally.comboAt = s.time;
          fx.float(b.x, b.y - 11, tally.combo >= 3 ? t("game.combo", { n: tally.combo }) : t("game.taken"), GOLD, tally.combo >= 3 ? 7 : 6);
          fx.shake(1.1);
          sfx("capture", tally.combo);
          buzz(22);
        } else if (against) {
          tally.lost++;
          tally.combo = 0;
          fx.float(b.x, b.y - 11, t("game.lost"), "#ff8a7a", 6);
          fx.shake(1.6);
          sfx("lost");
          buzz([30, 40, 30]);
        } else sfx("hit");
      } else {
        fx.burst(b.x, b.y, tones(h.by), 10, 24, { up: 8, g: 40, life: 0.55 });
        fx.float(b.x, b.y - 10, `-${Math.max(1, Math.round(h.amount))}`, "#ff8a7a", 5);
        if (mine || against) {
          fx.shake(Math.min(1, h.amount / 22));
          sfx("hit");
        }
      }
    }
    for (const f of s.fights) {
      if (seen.has(f)) continue;
      seen.add(f);
      fx.burst(f.x, f.y, [GOLD, "#ffffff", "#ff7a66"], 22, 36, { up: 6, g: 30, life: 0.6 });
      fx.ring(f.x, f.y, "#ffffff", 9);
      fx.shake(0.9);
      sfx("clash");
      buzz(12);
    }
    if (!tally.overtime && s.time > OVERTIME_START) {
      tally.overtime = true;
      toast(t("game.overtime"));
      sfx("warn");
    }
  }

  function conclude(won: boolean): void {
    outro = { left: OUTRO_SECONDS, won };
    drags.clear();
    $("intro").hidden = true;
    sfx(won ? "win" : "lose");
    buzz(won ? [30, 50, 30, 50, 90] : 160);
  }

  /* ---------- boucle ---------- */

  function frame(dt: number, now: number, ctx: CanvasRenderingContext2D, view: View): void {
    if (!state) return;
    const s = state;
    if (!paused) fx.update(dt);
    if (intro > 0) {
      if (intro !== Infinity) intro -= dt;
      if (intro <= 0) $("intro").hidden = true;
    } else if (outro) {
      outro.left -= dt;
      // feu d'artifice sur les terres conquises, pendant que tout ralentit
      if (outro.won && Math.random() < dt * 9) {
        const b = s.bases[Math.floor(Math.random() * s.bases.length)];
        const o = 1 + Math.floor(Math.random() * 4);
        fx.burst(b.x, b.y - 8, tones(o), 18, 30, { g: 34, life: 0.9 });
      }
      if (outro.left <= 0) return finish(outro.won);
    } else if (!paused) {
      acc += Math.min(dt, 0.25) * speed;
      while (acc >= FIXED_DT && !outro) {
        for (const ai of ais) ai(s, FIXED_DT);
        auto?.(s, FIXED_DT);
        step(s, FIXED_DT);
        acc -= FIXED_DT;
        watch(s);
        if (s.winner !== null) conclude(s.winner === PLAYER);
        // sans terre ni troupe en marche, c'est fini, même si d'autres camps se battent encore
        else if (!s.bases.some((b) => b.owner === PLAYER) && !s.squads.some((q) => q.owner === PLAYER)) conclude(false);
      }
    }
    if (outro || paused) acc = 0;

    $("timer").textContent = fmtTime(s.time);
    updateShare(s);
    let marks: AutoMark[] = [];
    if (auto && autoOn && !outro) {
      const st = autoStatus(s, PLAYER, autoFlags, undefined, req?.def.autoBonus);
      marks = s.bases.filter((b) => b.owner === PLAYER).map((b) => ({ id: b.id, flagged: st.flagged.includes(b.id), active: st.active.includes(b.id) }));
      const count = $("auto-count");
      const text = t("game.slots", { have: st.flagged.length, cap: st.cap });
      if (count.textContent !== text) count.textContent = text;
      count.classList.toggle("full", st.flagged.length >= st.cap);
    }
    const guide = guideDrag(s, now);
    const shown = [...drags.values(), ...(guide ? [guide.drag] : [])];
    drawBattle(ctx, view, s, fx, now, paused ? [] : shown.map((d) => previewOf(s, d)), marks);
    if (guide && !paused) drawHand(ctx, view, guide.drag.x, guide.drag.y, guide.pressed);
  }

  /** Le geste de la leçon, rejoué en boucle par une main tant que le joueur ne l'a pas fait lui-même. */
  function guideDrag(s: GameState, now: number): { drag: Drag; pressed: boolean } | null {
    const kind = req?.def.guide;
    if (!kind || intro > 0 || outro || drags.size > 0 || (kind === "drag" ? tally.orders.length > 0 : tally.swept)) return null;
    const mine = s.bases.filter((b) => b.owner === PLAYER);
    // le geste à plusieurs ne se montre que quand il y a plusieurs territoires à balayer
    if (kind === "sweep" && mine.length < 2) return null;
    const last = mine[mine.length - 1];
    const to = last && s.links[last.id].map((id) => s.bases[id]).filter((b) => b.owner !== PLAYER).sort((a, b) => a.troops - b.troops)[0];
    if (!to) return null;
    const stops = [...(kind === "sweep" ? mine.slice(-3) : [last]), to];
    const k = (now % 2.2) / 2.2;
    const along = Math.min(1, Math.max(0, (k - 0.15) / 0.55)) * (stops.length - 1);
    const i = Math.min(stops.length - 2, Math.floor(along));
    const f = along - i;
    const [a, b] = [stops[i], stops[i + 1]];
    return { drag: { sources: stops.slice(0, i + 1).map((b) => b.id), x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f }, pressed: k > 0.1 && k < 0.85 };
  }

  let shareKey = "";
  function updateShare(s: GameState): void {
    const parts = shares(s);
    const key = parts.map((p) => `${p.owner}:${p.count}`).join("|");
    if (key === shareKey) return;
    shareKey = key;
    const bar = $("share");
    // on garde les segments existants : leur largeur s'anime au lieu de sauter
    const old = new Map([...bar.children].map((c) => [(c as HTMLElement).dataset.owner, c as HTMLElement]));
    bar.replaceChildren(
      ...parts.map((p) => {
        const span = old.get(String(p.owner)) ?? document.createElement("span");
        span.dataset.owner = String(p.owner);
        span.style.flexGrow = String(p.count);
        span.style.background = `var(--owner-${p.owner})`;
        return span;
      }),
    );
  }

  /* ---------- gestes ---------- */

  function nearest(s: GameState, x: number, y: number, range: number): Base | null {
    let best: Base | null = null;
    let bestD = range;
    for (const b of s.bases) {
      const d = Math.hypot(b.x - x, b.y - y);
      if (d < bestD) [best, bestD] = [b, d];
    }
    return best;
  }

  function previewOf(s: GameState, d: Drag): Preview {
    const sources = d.sources.map((id) => s.bases[id]).filter((b) => b.owner === PLAYER);
    const hover = nearest(s, d.x, d.y, TOUCH_RANGE);
    const alone = sources.length === 1 && hover === sources[0];
    const to = hover && !alone ? hover : null;
    const routes: Point[][] = [];
    let sent = 0;
    if (to)
      for (const b of sources) {
        if (b === to) continue;
        const route = findPath(s, b.id, to.id, PLAYER);
        if (!route) continue;
        routes.push([[b.x, b.y], ...route.path.map((id): Point => [s.bases[id].x, s.bases[id].y])]);
        sent += Math.floor(b.troops * SEND_RATIO);
      }
    const force = to ? (sent * (s.attackMul[PLAYER] ?? 1)) / (s.defenseMul[to.owner] ?? 1) : 0;
    return { sources, routes, to, x: d.x, y: d.y, sent, force };
  }

  function down(id: number, x: number, y: number): void {
    if (intro > 0) return skipIntro();
    if (!state || paused || outro) return;
    const b = nearest(state, x, y, TOUCH_RANGE);
    if (b?.owner !== PLAYER) return;
    drags.set(id, { sources: [b.id], x, y });
    sfx("gather", 0);
  }
  function move(id: number, x: number, y: number): void {
    const d = drags.get(id);
    if (!d || !state) return;
    d.x = x;
    d.y = y;
    const b = nearest(state, x, y, SWEEP_RANGE);
    if (b?.owner === PLAYER && !d.sources.includes(b.id)) {
      d.sources.push(b.id);
      sfx("gather", d.sources.length - 1);
      buzz(8);
    }
  }
  function up(id: number, x: number, y: number): void {
    const d = drags.get(id);
    drags.delete(id);
    if (!d || !state) return;
    const s = state;
    const to = nearest(s, x, y, TOUCH_RANGE);
    if (!to) return;
    if (d.sources.length === 1 && to.id === d.sources[0]) {
      if (auto && autoOn) toggleFlag(to.id); // un simple toucher coche ou décoche le territoire
      return;
    }
    let sent = false;
    for (const from of d.sources) if (from !== to.id && send(s, from, to.id, PLAYER)) sent = true;
    if (!sent) return;
    tally.orders.push(s.time);
    if (d.sources.length > 1) tally.swept = true;
    sfx("send");
  }
  const cancel = (id: number): void => void drags.delete(id);

  function skipIntro(): void {
    intro = 0;
    $("intro").hidden = true;
  }

  /* ---------- renforts et vitesse ---------- */

  function toggleFlag(id: number): void {
    if (!state) return;
    const st = autoStatus(state, PLAYER, autoFlags, undefined, req?.def.autoBonus);
    if (autoFlags.includes(id)) autoFlags = autoFlags.filter((f) => f !== id);
    else if (st.flagged.length < st.cap) autoFlags = [...st.flagged, id];
    else {
      const e = $("auto-count");
      e.classList.remove("shake");
      void e.offsetWidth; // relance l'animation
      e.classList.add("shake");
      return;
    }
    sfx("click");
  }

  /** Active ou coupe les renforts : à l'activation, les meilleurs territoires de l'arrière sont cochés d'office. */
  function toggleAuto(): void {
    autoOn = !autoOn;
    if (autoOn) {
      if (autoThreshold === 0) autoThreshold = 20;
      if (state && autoFlags.length === 0) autoFlags = suggestFlags(state, PLAYER, undefined, req?.def.autoBonus);
    }
    renderDock();
    host.layout(); // le bandeau change de taille
  }

  function renderDock(): void {
    btn("auto-toggle").setAttribute("aria-pressed", String(autoOn));
    $("auto-opts").hidden = !autoOn;
    $("auto").replaceChildren(
      ...AUTO_THRESHOLDS.filter((n) => n > 0).map((n) => {
        const b = document.createElement("button");
        b.textContent = String(n);
        b.setAttribute("aria-pressed", String(n === autoThreshold));
        b.setAttribute("aria-label", t("game.autoAt", { n }));
        b.addEventListener("click", () => {
          autoThreshold = n;
          store(KEY_AUTO, String(n));
          renderDock();
        });
        return b;
      }),
    );
  }

  function renderSpeed(): void {
    $("speed").replaceChildren(icon(speed === 2 ? "fast" : "play", 2));
    btn("speed").setAttribute("aria-label", t("game.speed", { n: speed }));
    btn("speed").setAttribute("aria-pressed", String(speed === 2));
  }

  $("auto-toggle").addEventListener("click", toggleAuto);
  $("speed").addEventListener("click", () => {
    speed = speed === 1 ? 2 : 1;
    store(KEY_SPEED, String(speed));
    renderSpeed();
  });
  $("intro").addEventListener("click", skipIntro);
  $("pause-btn").addEventListener("click", () => setPaused(true));
  $("pause-resume").addEventListener("click", () => setPaused(false));
  $("pause-quit").addEventListener("click", quit);
  window.addEventListener("keydown", (e) => {
    if (!state) return;
    if (e.key === "Escape" || e.key === "p") setPaused(!paused);
    else if ((e.key === " " || e.key === "Enter") && intro > 0) skipIntro();
  });
  // un appel, un autre onglet : la bataille attend
  document.addEventListener("visibilitychange", () => document.hidden && state && intro <= 0 && setPaused(true));

  return {
    start,
    frame,
    down,
    move,
    up,
    cancel,
    active: () => state !== null,
    /** étendue à montrer, marges comprises (les châteaux du haut dépassent de leur territoire) */
    extent(): { w: number; h: number; ox: number; oy: number } {
      if (state) orient(state, host.isWide());
      return state ? frameOf(state) : { w: 100, h: 160, ox: 0, oy: 0 };
    },
    /** état courant, pour les outils de développement */
    peek: () => state,
  };
}
export type BattleScreen = ReturnType<typeof createBattle>;
