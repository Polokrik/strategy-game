import { sfx } from "./audio";
import { type Key, t } from "./i18n";
import { type IconName, hero, icon, launchConfetti } from "./icons";

/** Petites briques d'interface, partagées par tous les écrans. */

export const $ = (id: string): HTMLElement => document.getElementById(id)!;
export const btn = (id: string): HTMLButtonElement => $(id) as HTMLButtonElement;

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...children);
  return e;
}

export const chip = (text: string, cls = ""): HTMLElement => el("span", `chip ${cls}`.trim(), text);
export const fmtTime = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** Bouton à deux lignes : l'action, puis son prix ou son effet. */
export function label(b: HTMLElement, main: string, small?: string): void {
  b.replaceChildren(main, ...(small ? [el("small", "", small)] : []));
}

export function segmented(host: HTMLElement, items: readonly string[], pressed: number, onPick: (i: number) => void): void {
  host.replaceChildren(
    ...items.map((text, i) => {
      const b = el("button", "", text);
      b.setAttribute("aria-pressed", String(i === pressed));
      b.addEventListener("click", () => onPick(i));
      return b;
    }),
  );
}

/** Écrit les textes fixes de la page dans la langue courante (`data-i18n`, `data-i18n-label`). */
export function applyStrings(root: ParentNode = document): void {
  for (const e of root.querySelectorAll<HTMLElement>("[data-i18n]")) e.textContent = t(e.dataset.i18n as Key);
  for (const e of root.querySelectorAll<HTMLElement>("[data-i18n-label]")) e.setAttribute("aria-label", t(e.dataset.i18nLabel as Key));
}

/* ---------- question et message passager ---------- */

let answer: ((ok: boolean) => void) | null = null;
export function ask(text: string, ok: string): Promise<boolean> {
  $("ask-text").textContent = text;
  $("ask-ok").textContent = ok;
  $("ask").hidden = false;
  btn("ask-no").focus();
  return new Promise((resolve) => (answer = resolve));
}
export function initAsk(): void {
  const close = (ok: boolean) => {
    $("ask").hidden = true;
    answer?.(ok);
    answer = null;
  };
  $("copy-ok").addEventListener("click", () => ($("copy").hidden = true));
  $("ask-ok").addEventListener("click", () => close(true));
  $("ask-no").addEventListener("click", () => close(false));
}

/** Copie un texte ; là où l'appareil le refuse, le montre dans le jeu pour qu'on le sélectionne à la main. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = $("copy-text") as HTMLTextAreaElement;
    area.value = text;
    $("copy").hidden = false;
    area.focus();
    area.select();
    return false;
  }
}

let toastTimer = 0;
export function toast(text: string): void {
  const e = $("toast");
  e.textContent = text;
  e.hidden = false;
  e.classList.remove("in");
  void e.offsetWidth; // relance l'animation
  e.classList.add("in");
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (e.hidden = true), 2600);
}

/* ---------- écran de fin ---------- */

export interface ResultSpec {
  won: boolean;
  title: string;
  stats: readonly { label: string; value: string }[];
  /** objectifs du niveau, étoile gagnée ou non */
  goals?: readonly { text: string; done: boolean }[];
  coins?: number;
  /** bonne nouvelle à mettre en avant (rang, record, niveau ouvert) */
  news?: string;
  tip?: string;
  actions: readonly { text: string; kind: "green" | "blue" | "gold" | "link"; icon?: IconName; run: () => void }[];
}

export function showResult(r: ResultSpec): void {
  $("hero").replaceChildren(hero(r.won));
  $("ribbon").className = `ribbon${r.won ? "" : " lose"}`;
  $("result").textContent = r.title;
  $("res-stats").replaceChildren(...r.stats.map((s) => el("div", "stat", el("span", "eyebrow", s.label), el("strong", "", s.value))));
  const goals = $("res-goals");
  goals.hidden = !r.goals;
  goals.replaceChildren(
    ...(r.goals ?? []).map((g, i) => {
      const li = el("li", g.done ? "done" : "", icon(g.done ? "star" : "starOff", 3), el("span", "", g.text));
      li.style.setProperty("--i", String(i));
      if (g.done) window.setTimeout(() => sfx("star", i), 520 + i * 260);
      return li;
    }),
  );
  const coins = $("res-coins");
  coins.hidden = !r.coins;
  if (r.coins) {
    const n = el("b", "", "+0");
    coins.replaceChildren(icon("coin", 3), n);
    countUp(n, r.coins, 1300);
  }
  $("res-news").hidden = !r.news;
  $("res-news").textContent = r.news ?? "";
  $("res-tip").hidden = !r.tip;
  $("res-tip").textContent = r.tip ?? "";
  $("res-actions").replaceChildren(
    ...r.actions.map((a) => {
      const b = el("button", a.kind === "link" ? "link" : `btn btn-${a.kind}`);
      if (a.icon) b.append(icon(a.icon, 2));
      b.append(a.text);
      b.addEventListener("click", a.run);
      return b;
    }),
  );
  if (r.won) launchConfetti($("confetti"));
  else $("confetti").replaceChildren();
}

/** Fait défiler un nombre jusqu'à sa valeur, avec le tintement des pièces. */
function countUp(e: HTMLElement, to: number, delay: number): void {
  const start = performance.now() + delay;
  const tick = (now: number) => {
    const k = Math.min(1, Math.max(0, (now - start) / 600));
    const v = Math.round(to * k);
    if (e.textContent !== `+${v}` && k > 0) sfx("coin");
    e.textContent = `+${v}`;
    if (k < 1 && e.isConnected) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
