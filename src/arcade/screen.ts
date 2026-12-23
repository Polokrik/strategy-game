import { openArmy } from "../army";
import { sfx } from "../audio";
import type { BattleRequest, BattleResult } from "../battle";
import { orient } from "../engine/orient";
import type { GameState } from "../engine/types";
import { type Key, lang, percent, t } from "../i18n";
import { icon } from "../icons";
import { store } from "../store";
import { $, type ResultSpec, btn, el, copyText, fmtTime, label, toast } from "../ui";
import { type Stage, dailyStage, isBoss, stage } from "./ladder";
import {
  type Outcome,
  RANKS,
  UPGRADES,
  buy,
  canBuy,
  costOf,
  dailyDone,
  dayKey,
  finishDaily,
  finishLevel,
  nextLevel,
  rankIndex,
  readProgress,
  starsFor,
  starsOf,
  streakOn,
} from "./progress";

const KEY = "conquete.progression";
const KEY_OLD = "conquete.done"; // chapitres terminés, avant l'échelle
const TIPS: readonly Key[] = ["end.tip.sweep", "end.tip.full", "end.tip.intercept", "end.tip.neutral"];
const UP_ICONS = { garrison: "helmet", farms: "wheat", boots: "boots", walls: "wall" } as const;

export interface ArcadeHost {
  mode(m: "menu"): void;
  layout(): void;
  refreshMenu(): void;
  battle(r: BattleRequest): void;
  result(r: ResultSpec): void;
  isWide(): boolean;
}

export function createArcade(host: ArcadeHost) {
  let old: number[] = [];
  try {
    old = JSON.parse(store(KEY_OLD) ?? "[]") as number[];
  } catch {
    /* ancienne sauvegarde illisible */
  }
  const p = readProgress(store(KEY), old);
  const save = (): void => void store(KEY, JSON.stringify(p));
  let chosen = nextLevel(p);
  let tip = Math.floor(Math.random() * TIPS.length);
  /** la carte du niveau choisi, derrière le menu */
  let shown: { key: string; state: GameState; stage: Stage } | null = null;

  const today = (): string => dayKey(new Date());
  function current(): { state: GameState; stage: Stage } {
    const key = `${chosen}|${lang()}|${JSON.stringify(p.up)}`;
    if (shown?.key !== key) {
      const st = stage(chosen, p.up);
      shown = { key, stage: st, state: st.build() };
    }
    return shown;
  }

  const goalsOf = (st: Stage): string[] => [t("play.goal.win"), t("play.goal.fast", { time: fmtTime(st.par) }), t("play.goal.clean", { n: st.allow })];

  /* ---------- menu ---------- */

  function renderMenu(): void {
    const next = nextLevel(p);
    chosen = Math.min(chosen, next);
    $("coins-n").textContent = String(p.coins);
    label($("play-army"), t("army.open"), t("army.coins", { n: p.coins }));
    btn("play-army").classList.toggle("news", affordable());

    const rank = rankIndex(next);
    $("rank-name").textContent = t(`rank.${rank}` as Key);
    const to = RANKS[rank + 1];
    $("rank-next").textContent = to ? t("play.rankNext", { rank: t(`rank.${rank + 1}` as Key), n: to }) : "";
    $("rank-fill").style.width = `${to ? ((next - RANKS[rank]) / (to - RANKS[rank])) * 100 : 100}%`;

    const track = $("track");
    track.replaceChildren(
      ...Array.from({ length: next + 4 }, (_, i) => {
        const n = i + 1;
        const stars = starsOf(p, n);
        const locked = n > next;
        const b = el("button", `node${locked ? " locked" : ""}${stars ? " done" : ""}${isBoss(n) ? " boss" : ""}`);
        b.append(isBoss(n) ? icon("crown", 2) : String(n));
        b.disabled = locked;
        b.setAttribute("aria-label", t("play.level", { n }));
        if (n === chosen) b.setAttribute("aria-current", "true");
        b.addEventListener("click", () => {
          chosen = n;
          sfx("click");
          host.refreshMenu();
        });
        const row = el("span", "mini");
        for (let k = 0; k < 3; k++) row.append(el("i", k < stars ? "on" : ""));
        return el("li", stars ? "done" : "", b, row);
      }),
    );
    const cur = track.children[chosen - 1] as HTMLElement;
    track.scrollLeft = cur.offsetLeft - track.clientWidth / 2 + cur.clientWidth / 2;

    const { stage: st } = current();
    $("m-eyebrow").textContent = st.notion ? t("play.lesson", { n: chosen }) : `${t(st.boss ? "play.boss" : "play.level", { n: chosen })}${st.boss ? ` · ${t("play.level", { n: chosen })}` : ""} · ${t("play.foes", { n: st.foes })}`;
    $("m-title").textContent = st.title;
    $("m-notion").hidden = !st.notion;
    $("m-notion").textContent = st.notion;
    const have = starsOf(p, chosen);
    const best = p.best[chosen - 1];
    $("m-goals").hidden = !!st.notion && !have;
    $("m-goals").replaceChildren(...goalsOf(st).map((g, k) => el("li", "", icon(k < have ? "star" : "starOff", 2), g)));
    $("m-best").hidden = !Number.isFinite(best) || !best;
    $("m-best").textContent = best ? `${t("end.best")} ${fmtTime(best)}` : "";

    const done = dailyDone(p, today());
    const streak = streakOn(p, today());
    btn("daily").classList.toggle("done", done);
    $("daily-text").textContent = done ? `${"★".repeat(p.daily.stars)} ${t("daily.done", { time: fmtTime(p.daily.time) })}` : t("daily.todo");
    $("daily-streak").hidden = streak < 1;
    $("daily-streak").replaceChildren(icon("flame", 2), String(streak));
  }

  /* ---------- parties ---------- */

  const outcome = (r: BattleResult): Outcome => ({ won: r.won, seconds: r.seconds, lost: r.lost });
  const goalLines = (st: Stage, o: Outcome): { text: string; done: boolean }[] => {
    const [a, b, c] = goalsOf(st);
    return [
      { text: a, done: o.won },
      { text: b, done: o.won && o.seconds <= st.par },
      { text: c, done: o.won && o.lost <= st.allow },
    ];
  };
  const stats = (r: BattleResult): ResultSpec["stats"] => [
    { label: t("end.time"), value: fmtTime(r.seconds) },
    { label: t("end.captures"), value: String(r.captures) },
    { label: t("end.land"), value: `${r.land}/${r.total}` },
  ];
  const nextTip = (): string => t(TIPS[tip++ % TIPS.length]);
  const affordable = (): boolean => UPGRADES.some((u) => canBuy(p, u.id));

  function playLevel(): void {
    const n = chosen;
    const st = stage(n, p.up);
    host.battle({
      def: st,
      pauseText: t("pause.plain"),
      retreat: false,
      quit: () => host.mode("menu"),
      done(r) {
        const o = outcome(r);
        const before = rankIndex(nextLevel(p));
        const reward = finishLevel(p, n, o, st, st.boss);
        save();
        const after = rankIndex(nextLevel(p));
        const news = after > before ? t("play.rankUp", { rank: t(`rank.${after}` as Key) }) : reward.record ? `${t("end.best")} ${fmtTime(r.seconds)}` : undefined;
        const actions: ResultSpec["actions"][number][] = [];
        if (r.won) actions.push({ text: t("play.next"), kind: "green", run: () => ((chosen = n + 1), playLevel()) });
        else actions.push({ text: t("common.replay"), kind: "green", run: playLevel });
        if (affordable()) actions.push({ text: t("play.up"), kind: "gold", run: army });
        if (r.won && starsFor(o, st) < 3) actions.push({ text: t("common.replay"), kind: "blue", run: () => ((chosen = n), playLevel()) });
        actions.push({ text: t("common.menu"), kind: "link", run: () => ((chosen = Math.min(r.won ? n + 1 : n, nextLevel(p))), host.mode("menu")) });
        host.result({ won: r.won, title: t(r.won ? "end.win" : "end.lose"), stats: stats(r), goals: r.won ? goalLines(st, o) : undefined, coins: reward.coins || undefined, news, tip: r.won ? undefined : nextTip(), actions });
      },
    });
  }

  function playDaily(): void {
    const day = today();
    const st = dailyStage(day);
    host.battle({
      def: { ...st, title: t("daily.title"), notion: "" },
      pauseText: t("pause.plain"),
      retreat: false,
      quit: () => host.mode("menu"),
      done(r) {
        const o = outcome(r);
        const reward = finishDaily(p, day, o, st);
        save();
        const actions: ResultSpec["actions"][number][] = r.won
          ? [
              { text: t("daily.share"), kind: "green", run: () => void share(day) },
              { text: t("daily.again"), kind: "blue", run: playDaily },
            ]
          : [{ text: t("common.replay"), kind: "green", run: playDaily }];
        actions.push({ text: t("common.menu"), kind: "link", run: () => host.mode("menu") });
        host.result({
          won: r.won,
          title: t(r.won ? "end.win" : "end.lose"),
          stats: stats(r),
          goals: r.won ? goalLines(st, o) : undefined,
          coins: reward.coins || undefined,
          news: r.won ? (reward.record ? `${t("end.best")} ${fmtTime(r.seconds)}` : `🔥 ${t("daily.streak", { n: p.daily.streak })}`) : undefined,
          tip: r.won ? undefined : t("daily.note"),
          actions,
        });
      },
    });
  }

  async function share(day: string): Promise<void> {
    const [y, m, d] = day.split("-").map(Number);
    const date = new Date(y, m - 1, d).toLocaleDateString(lang() === "fr" ? "fr-FR" : "en-GB", { day: "numeric", month: "long" });
    const text = t("daily.shareText", {
      date,
      stars: "⭐".repeat(p.daily.stars),
      time: fmtTime(p.daily.time),
      streak: p.daily.streak > 1 ? t("daily.shareStreak", { n: p.daily.streak }) : "",
    });
    if (navigator.share) {
      try {
        await navigator.share({ text });
        return;
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return; // le joueur a refermé la feuille de partage
      }
    }
    // pas de partage sur cet appareil : on copie, et à défaut on montre le texte à copier
    if (await copyText(text)) toast(t("daily.copied"));
  }

  function army(): void {
    openArmy({
      title: t("army.title"),
      note: t("up.note"),
      purse: () => p.coins,
      rows: () =>
        UPGRADES.map((u) => {
          const level = p.up[u.id];
          const cost = costOf(p, u.id);
          const show = (n: number): string => (u.id === "garrison" ? `+${u.step * n}` : `+${percent(Math.round(u.step * n * 100))}`);
          return {
            picture: icon(UP_ICONS[u.id], 3),
            name: t(`up.${u.id}`),
            effect: `${cost === null ? show(level) : `${show(level)} → ${show(level + 1)}`} ${t(`up.${u.id}.desc`)}`,
            level,
            max: u.max,
            cost,
            can: canBuy(p, u.id),
            buy() {
              if (!buy(p, u.id)) return false;
              save();
              return true;
            },
          };
        }),
      closed: host.refreshMenu,
    });
  }

  $("play").addEventListener("click", playLevel);
  $("play-army").addEventListener("click", army);
  $("daily").addEventListener("click", playDaily);

  return {
    renderMenu,
    /** carte montrée derrière le menu */
    preview(): GameState {
      const { state } = current();
      orient(state, host.isWide());
      return state;
    },
  };
}
export type Arcade = ReturnType<typeof createArcade>;
