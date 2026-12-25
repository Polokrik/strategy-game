import "@fontsource/fredoka/500.css";
import "@fontsource/fredoka/600.css";
import "@fontsource/fredoka/700.css";
import "@fontsource/lilita-one/400.css";
import "@fontsource/pixelify-sans/700.css";

import { createArcade } from "./arcade/screen";
import { initArmy } from "./army";
import { music, refreshAudio, sfx, unlockAudio } from "./audio";
import { type BattleRequest, createBattle } from "./battle";
import { CAMPAIGN_WORLD } from "./campaign/render";
import { createCampaignScreen } from "./campaign/screen";
import { Fx } from "./fx";
import { type Lang, lang, t } from "./i18n";
import { fillIcons } from "./icons";
import { type View, drawBackdrop, drawBattle, frameOf, pixelRatio } from "./render";
import { change, settings } from "./settings";
import { applyTheme } from "./theme";
import { $, type ResultSpec, applyStrings, copyText, initAsk, segmented, showResult } from "./ui";
import { createWorldScreen } from "./world/screen";

/** Chef d'orchestre : quel écran est affiché, où va la carte, et la boucle d'affichage. Chaque écran gère le reste. */

type Mode = "menu" | "game" | "result" | "campaign" | "chronicle" | "pick" | "world";
type Tab = "play" | "campaign" | "world";
const TABS: readonly Tab[] = ["play", "campaign", "world"];

const canvas = $("game") as HTMLCanvasElement;
const ctx = canvas.getContext("2d", { alpha: false })!;
/** Les planches de la carte du Monde (voir world/render.ts). */
const planisphere = $("world-map");
const still = window.matchMedia("(prefers-reduced-motion: reduce)");
const noFx = new Fx();

let mode: Mode = "menu";
let tab: Tab = "play";
let view: View = { w: 1, h: 1, scale: 1, offX: 0, offY: 0 };
/** Place laissée à la carte, en pixels CSS. */
let room = { w: 1, h: 1 };

/* ---------- mise en page ---------- */

/** Écran large (PC, tablette ou téléphone couché) : les commandes passent dans une colonne à droite, la carte prend le reste. */
const wide = window.matchMedia("(orientation: landscape) and (min-width: 560px)");
const isWide = (): boolean => wide.matches;
/** Largeur de la colonne de droite en écran large ; le CSS lit la même valeur dans --side. */
const sideWidth = (): number => Math.round(Math.min(400, Math.max(280, window.innerWidth * 0.32)));

/** Zone du canvas laissée à la carte, en pixels CSS, selon ce que l'interface recouvre. */
function insets(): { top: number; bottom: number; left: number; right: number } {
  const height = (id: string): number => $(id).getBoundingClientRect().height;
  const top = (id: string): number => $(id).getBoundingClientRect().bottom + 6;
  const side = sideWidth() + 20;
  const phase = campaign.inPhase();
  if (mode === "game" && battle.paused()) return isWide() ? { top: top("hud"), bottom: 4, left: 4, right: side } : { top: top("hud"), bottom: height("plan") + 14, left: 4, right: 4 };
  if (mode === "game" || mode === "result") return { top: top("hud"), bottom: isWide() || $("dock").hidden ? 4 : height("dock") + 18, left: 4, right: 4 };
  if (isWide()) {
    if (mode === "menu") return { top: 14, bottom: 14, left: 10, right: side };
    if (mode === "world") return { top: top("world-hud"), bottom: 12, left: 10, right: side };
    if (mode === "pick") return { top: top("pick-hud"), bottom: 12, left: 10, right: side };
    return { top: top("camp-hud"), bottom: phase ? 64 : 12, left: 10, right: side };
  }
  if (mode === "menu") return { top: top("menu-top"), bottom: height("menu-bottom") + 8, left: 0, right: 0 };
  if (mode === "world") return { top: top("world-hud"), bottom: height("world-panel") + 18, left: 0, right: 0 };
  if (mode === "pick") return { top: top("pick-hud"), bottom: height("camp-panel") + 18, left: 0, right: 0 };
  return { top: top("camp-hud"), bottom: phase ? 64 : height("camp-panel") + 18, left: 0, right: 0 };
}

/** Étendue de ce qui est affiché, en unités monde, et décalage de son origine. */
function extent(): { w: number; h: number; ox: number; oy: number } {
  if (mode === "game") return battle.extent();
  if (mode === "world" || (mode === "menu" && tab === "world")) return world.extent();
  if (mode !== "menu" && mode !== "result") return { ...CAMPAIGN_WORLD, ox: 0, oy: 0 };
  if (tab === "campaign") return { ...CAMPAIGN_WORLD, ox: 0, oy: 0 };
  return frameOf(arcade.preview());
}

function layout(): void {
  const dpr = pixelRatio();
  document.documentElement.style.setProperty("--side", `${sideWidth()}px`);
  const w = Math.round(window.innerWidth * dpr);
  const h = Math.round(window.innerHeight * dpr);
  if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
  // en écran large, les renforts se logent au bout de la barre du haut : toute la hauteur va à la carte
  const dock = $("dock");
  $("hud").style.right = mode === "game" && isWide() && !dock.hidden ? `${dock.offsetWidth + 16}px` : "";
  const land = extent();
  const { top, bottom, left, right } = insets();
  const areaW = Math.max(80, window.innerWidth - left - right) * dpr;
  const areaH = Math.max(80, window.innerHeight - top - bottom) * dpr;
  const scale = Math.min(areaW / land.w, areaH / land.h);
  room = { w: areaW / dpr, h: areaH / dpr };
  view = {
    w,
    h,
    scale,
    offX: left * dpr + (areaW - land.w * scale) / 2 + land.ox * scale,
    offY: top * dpr + (areaH - land.h * scale) / 2 + land.oy * scale,
  };
}

const toWorld = (e: PointerEvent): [number, number] => {
  const dpr = pixelRatio();
  return [(e.clientX * dpr - view.offX) / view.scale, (e.clientY * dpr - view.offY) / view.scale];
};

/* ---------- écrans ---------- */

function setMode(next: Mode): void {
  mode = next;
  const show = (id: string, on: boolean): void => void ($(id).hidden = !on);
  show("menu", next === "menu");
  show("hud", next === "game");
  show("overlay", next === "result");
  show("chronicle", next === "chronicle");
  show("camp-hud", next === "campaign");
  show("camp-panel", next === "campaign" || next === "pick");
  show("pick-hud", next === "pick");
  show("world-hud", next === "world");
  show("world-panel", next === "world");
  show("camp-banner", false);
  show("missions", false);
  show("lore", false);
  if (next !== "game") show("dock", false);
  music(next === "game" ? "battle" : "menu");
  if (next === "menu") refreshMenu();
  layout();
  showCanvas();
}
/** Le Monde a ses propres planches ; tous les autres écrans se dessinent dans le même canvas. */
function showCanvas(): void {
  const planet = mode === "world" || (mode === "menu" && tab === "world");
  canvas.hidden = planet;
  planisphere.hidden = !planet;
}

function refreshMenu(): void {
  for (const k of TABS) {
    $(`tab-${k}`).setAttribute("aria-selected", String(tab === k));
    $(`pane-${k}`).hidden = tab !== k;
  }
  $("coins").hidden = tab !== "play";
  if (tab === "play") arcade.renderMenu();
  else if (tab === "campaign") campaign.renderMenu();
  else world.renderMenu();
  layout();
  showCanvas();
}

function openTab(next: Tab): void {
  tab = next;
  setMode("menu");
}

const startBattle = (r: BattleRequest): void => battle.start(r);
const showEnd = (r: ResultSpec): void => {
  showResult(r);
  setMode("result");
};

const battle = createBattle({ enter: () => setMode("game"), layout, isWide, reducedMotion: () => still.matches });
const arcade = createArcade({ mode: setMode, layout, refreshMenu, battle: startBattle, result: showEnd, isWide });
const campaign = createCampaignScreen({ mode: setMode, layout, refreshMenu, battle: startBattle, result: showEnd });
const world = createWorldScreen({ mode: setMode, layout, area: () => room, battle: startBattle, result: showEnd });

/* ---------- gestes ---------- */

planisphere.addEventListener("pointerdown", (e) => {
  if (mode !== "world") return;
  planisphere.setPointerCapture(e.pointerId);
  world.down(e);
});
planisphere.addEventListener("pointermove", (e) => mode === "world" && world.move(e));
planisphere.addEventListener("pointerup", (e) => mode === "world" && world.up(e));
planisphere.addEventListener("pointercancel", (e) => world.cancel(e));
planisphere.addEventListener("wheel", (e) => mode === "world" && world.wheel(e), { passive: true });

canvas.addEventListener("pointerdown", (e) => {
  canvas.setPointerCapture(e.pointerId);
  if (mode === "pick" || mode === "campaign") campaign.tap(...toWorld(e), mode);
  else if (mode === "game") battle.down(e.pointerId, ...toWorld(e));
});
canvas.addEventListener("pointermove", (e) => {
  if (mode === "game") battle.move(e.pointerId, ...toWorld(e));
});
canvas.addEventListener("pointerup", (e) => {
  if (mode === "game") battle.up(e.pointerId, ...toWorld(e));
});
canvas.addEventListener("pointercancel", (e) => {
  battle.cancel(e.pointerId);
});
window.addEventListener("resize", layout);
// un panneau change de taille (texte, police qui arrive, langue) : la carte se recadre d'elle-même
const watcher = new ResizeObserver(layout);
for (const id of ["hud", "dock", "plan", "camp-hud", "camp-panel", "world-hud", "world-panel", "menu-top", "menu-bottom"]) watcher.observe($(id));
wide.addEventListener("change", () => (mode === "menu" ? refreshMenu() : layout()));
for (const k of TABS)
  $(`tab-${k}`).addEventListener("click", () => {
    sfx("click");
    openTab(k);
  });
// les navigateurs n'autorisent le son qu'après un geste
for (const ev of ["pointerdown", "keydown"] as const) window.addEventListener(ev, unlockAudio, { capture: true });

/* ---------- réglages ---------- */

interface InstallEvent extends Event {
  prompt(): Promise<void>;
}
let install: InstallEvent | null = null;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  install = e as InstallEvent;
});

function renderSettings(): void {
  segmented($("set-lang"), ["Français", "English"], lang() === "fr" ? 0 : 1, (i) => {
    change("lang", (["fr", "en"] as const satisfies readonly Lang[])[i]);
    sfx("click");
    relabel();
    renderSettings();
  });
  for (const key of ["sound", "music", "haptics"] as const)
    segmented($(`set-${key}`), [t("set.on"), t("set.off")], settings[key] ? 0 : 1, (i) => {
      change(key, i === 0);
      refreshAudio();
      sfx("click");
      renderSettings();
    });
  const pace = world.pace();
  $("set-pace").hidden = !pace;
  if (pace) $("set-pace").textContent = t("set.pace", pace);
  $("set-haptics-row").hidden = !("vibrate" in navigator);
  const standalone = window.matchMedia("(display-mode: standalone)").matches;
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent);
  $("set-install").hidden = !install || standalone;
  $("set-ios").hidden = !ios || standalone || !location.protocol.startsWith("http");
}

/** Tout l'écran courant, réécrit dans la langue choisie. */
function relabel(): void {
  document.documentElement.lang = lang();
  applyStrings();
  if (mode === "menu") refreshMenu();
  campaign.relabel();
  world.relabel();
}

$("open-settings").addEventListener("click", () => {
  sfx("click");
  renderSettings();
  $("settings").hidden = false;
});
$("settings-ok").addEventListener("click", () => ($("settings").hidden = true));
$("set-install").addEventListener("click", () => void install?.prompt());
$("c-journal").addEventListener("click", async () => {
  if (await copyText(campaign.journal())) $("c-journal").textContent = t("set.journalDone");
});

/* ---------- boucle d'affichage ---------- */

let last = performance.now();
/** Sommeil en cours : devant une carte du Monde immobile, douze images par seconde suffisent aux vagues (batterie, chauffe). */
let nap = 0;
const NAP = 80;
function wake(): void {
  if (!nap) return;
  clearTimeout(nap);
  nap = 0;
  requestAnimationFrame(frame);
}
for (const ev of ["pointerdown", "wheel", "keydown", "resize"] as const) window.addEventListener(ev, wake, { capture: true, passive: true });
// les boutons agissent au lâcher : l'image qui suit doit venir tout de suite
window.addEventListener("click", () => setTimeout(wake), { capture: true });
function frame(ms: number): void {
  const dt = Math.min((ms - last) / 1000, 0.25);
  last = ms;
  const now = ms / 1000;
  if (mode === "game") battle.frame(dt, now, ctx, view);
  else if (mode === "world" || (mode === "menu" && tab === "world")) world.draw(view, now, mode === "menu");
  else if (mode === "campaign" || mode === "pick" || mode === "chronicle") campaign.draw(ctx, view, now, mode);
  else if (mode === "menu" && tab === "campaign") campaign.draw(ctx, view, now, "menu");
  else if (mode === "menu") drawBattle(ctx, view, arcade.preview(), noFx, now);
  else drawBackdrop(ctx, view, now);
  if (!planisphere.hidden && world.calm())
    nap = window.setTimeout(() => {
      nap = 0;
      requestAnimationFrame(frame);
    }, NAP);
  else requestAnimationFrame(frame);
}

applyTheme();
initAsk();
initArmy();
fillIcons(document);
relabel();
setMode("menu");
$("boot")?.remove();
requestAnimationFrame(frame);
// la carte du Monde se fabrique pendant que le joueur lit le menu : ouvrir l'onglet ne fige plus l'écran
const idle = window.requestIdleCallback ?? ((f: () => void) => setTimeout(f, 200));
setTimeout(() => idle(() => world.warm()), 900);

if (import.meta.env.DEV) Object.assign(window, { cq: { battle, arcade, campaign, world, view: () => view, setMode } });
// le fichier unique (mode « single ») se suffit : ni manifeste ni travailleur hors ligne
if (import.meta.env.PROD && import.meta.env.MODE !== "single" && location.protocol.startsWith("http")) void import("./pwa").then((m) => m.registerPwa());
