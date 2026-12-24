import { digitsWidth, drawDigits } from "../digits";
import { FLOW_COLOR, type View, pixelRatio, plate } from "../render";
import { drawGulls, drawSea } from "../sea";
import { type DecorKind, blit, building, footman, hand } from "../sprites";
import { Terrain } from "../terrain";
import { FACTION, FONT_BODY, GOLD, INK, OWNER, type Tone, UNCLAIMED } from "../theme";
import { bond } from "./diplomacy";
import { type Move, baseCapacity, capacityOf, routeOf, spareOf } from "./rules";
import { type Biome, REGIONS, type Raid, type RegionId, type SocietyId, type Theatre, type WorldState, regionName, regionsOf } from "./state";

/** Marge autour du théâtre, en unités monde. */
export const WORLD_MARGIN = 4;
export const sizeOfTheatre = (th: Theatre): { w: number; h: number } => ({ w: th.width + 2 * WORLD_MARGIN, h: th.height + 2 * WORLD_MARGIN });

const RES = 3;

/** Le relief, à grands traits : de la géographie physique, aucune donnée sur les sociétés. */
const RELIEF: Record<RegionId, readonly DecorKind[]> = {
  "arc-alpin": ["peak", "peak", "peak", "pine"],
  "massif-central": ["hill", "hill", "peak", "oak"],
  "cote-cantabrique": ["peak", "oak", "hill"],
  galice: ["hill", "oak", "stones"],
  "meseta-nord": ["bush", "rock", "bush"],
  "meseta-sud": ["bush", "rock", "bush"],
  "vallee-de-l-ebre": ["bush", "peak", "bush"],
  catalogne: ["peak", "bush"],
  provence: ["peak", "bush", "hill"],
  "delta-du-rhin": ["reed", "reed", "oak"],
  "plaine-du-po": ["reed", "oak", "oak"],
  "plaine-germanique": ["pine", "pine", "oak"],
  "haut-danube": ["pine", "oak", "pine", "hill"],
  "rhin-moyen": ["pine", "hill", "pine"],
  "plateau-lorrain": ["pine", "oak"],
  armorique: ["stones", "oak", "bush"],
  "galles-cornouailles": ["hill", "stones", "hill"],
};
const BIOME: Record<Biome, { decor: readonly DecorKind[]; tone: Tone }> = {
  froid: { decor: ["fir", "fir", "fir", "rock"], tone: { fill: "#e6edf1", dark: "#8797a5" } },
  foret: { decor: ["oak", "oak", "pine", "hill"], tone: { fill: "#c6d6a0", dark: "#76865a" } },
  jungle: { decor: ["palm", "palm", "oak", "bush"], tone: { fill: "#a9c98a", dark: "#5c7c46" } },
  steppe: { decor: ["bush", "hill", "bush", "rock"], tone: { fill: "#ddd8a4", dark: "#8c8556" } },
  desert: { decor: ["dune", "dune", "cactus", "rock"], tone: { fill: "#f0dfb0", dark: "#a08a58" } },
  montagne: { decor: ["peak", "peak", "hill", "pine"], tone: { fill: "#d3cdbb", dark: "#837c6a" } },
};

const lands = new Map<string, Terrain>();
function terrainOf(th: Theatre): Terrain {
  const known = lands.get(th.id);
  if (known) return known;
  const made = new Terrain(
    th.regions.map((r) => r.shapes),
    {
      w: th.width,
      h: th.height,
      res: RES,
      pad: 7,
      warp: th.id === "monde" ? 0.7 : 1.3, // les limites de régions sont une abstraction : on les adoucit
      seed: 8,
      keepClear: th.regions.map((r) => ({ x: r.x, y: r.y - 0.4, w: 3, h: 5 })),
      decor: (i) => {
        const r = th.regions[i];
        return { kinds: (r.biome && BIOME[r.biome].decor) ?? RELIEF[r.id] ?? ["oak", "oak", "pine", "bush"], count: Math.min(9, 2 + Math.round(r.area / 55)) };
      },
    },
  );
  lands.set(th.id, made);
  return made;
}
const plotOf = (th: Theatre, id: RegionId): number => th.regions.findIndex((r) => r.id === id);

const RIVAL_TONES: Tone[] = [OWNER[2], OWNER[3], OWNER[4], FACTION.empire, FACTION.toulouse, { fill: "#8ddb5a", dark: "#356f1c" }, { fill: "#a0a5cf", dark: "#3f4678" }, { fill: "#ff9a4a", dark: "#97470c" }, { fill: "#4db592", dark: "#12523f" }, { fill: "#bf8a5e", dark: "#5e3a1c" }, { fill: "#e2ea62", dark: "#747a0e" }];

/** Couleur d'une société : le joueur est toujours bleu ; les autres gardent la couleur de leur rang de départ. */
export function toneOf(w: WorldState, s: SocietyId | null): Tone {
  if (s === null) return UNCLAIMED;
  if (s === w.player) return OWNER[1];
  return RIVAL_TONES[Math.max(0, w.rivals.indexOf(s)) % RIVAL_TONES.length];
}

/** Un mouvement du dernier tour, montré un instant : une colonne, puis son verdict s'il s'agit d'une attaque. */
export interface WorldPulse {
  route: readonly RegionId[];
  /** absent : un simple déplacement */
  won?: boolean;
  tone: Tone;
  /** rang des fantassins qui marchent en tête */
  rank: number;
  start: number;
}

/** L'ordre en préparation : les régions qui donnent leurs troupes, et la cible. */
export interface WorldOrder {
  from: readonly RegionId[];
  to: RegionId | null;
  /** doigt du joueur pendant le glissement, en coordonnées du théâtre */
  at?: { x: number; y: number };
  /** bilan affiché au-dessus de la cible */
  text?: string;
  good?: boolean;
}

export interface WorldScene {
  selected: RegionId | null;
  /** régions que le joueur peut attaquer ce tour */
  attackable: readonly RegionId[];
  /** l'attaque contre le joueur qui attend sa réponse */
  raid: Raid | null;
  /** flux tracés, et réserves qui partiront à la fin du tour */
  moves: readonly Pick<Move, "from" | "to">[];
  order: WorldOrder | null;
  pulses: readonly WorldPulse[];
  /** gains de troupes du dernier tour, qui s'envolent des régions du joueur */
  grown: { list: readonly [RegionId, number][]; start: number };
  /** geste montré au débutant : d'une région vers une autre */
  lesson: readonly [RegionId, RegionId] | null;
  time: number;
  /** change à chaque fois que la partie a pu changer : les calques ne sont comparés qu'à ce moment-là */
  version: number;
  /** la carte bouge sous le doigt : on déplace les calques au lieu de les repeindre */
  moving: boolean;
  /** simple aperçu dans le menu : pas de chiffres en vue éloignée */
  preview: boolean;
}
export const PULSE_TIME = 1.6;

/** Région sous le point (coordonnées du théâtre), ou null en mer. */
export function regionAt(th: Theatre, x: number, y: number): RegionId | null {
  const hit = terrainOf(th).plotAt(x, y);
  return hit >= 0 ? th.regions[hit].id : null;
}

/* ---------- trajets ---------- */

type Point = readonly [number, number];
/** Le tracé d'un trajet ; une traversée par le bord de la carte sort d'un côté et rentre de l'autre. */
function linesOf(th: Theatre, route: readonly RegionId[]): Point[][] {
  const at = (id: RegionId): Point => [REGIONS[id].x, REGIONS[id].y - 0.6];
  const out: Point[][] = [[at(route[0])]];
  for (let i = 1; i < route.length; i++) {
    const [a, b] = [at(route[i - 1]), at(route[i])];
    if (th.wraps.some((p) => p.includes(route[i - 1]) && p.includes(route[i]))) {
      const turn = a[0] < b[0] ? -th.width : th.width;
      out.at(-1)!.push([b[0] + turn, b[1]]);
      out.push([[a[0] - turn, a[1]]]);
    }
    out.at(-1)!.push(b);
  }
  return out;
}

/** Colonne de carrés le long d'un trajet, jusqu'à la part `progress`. */
function column(ctx: CanvasRenderingContext2D, lines: readonly Point[][], color: string, progress: number, time: number, size = 1): void {
  for (const pts of lines) {
    const lengths = pts.slice(1).map(([x, y], i) => Math.hypot(x - pts[i][0], y - pts[i][1]));
    const end = lengths.reduce((a, b) => a + b, 0) * progress;
    for (let d = (time * 5) % 1.8; d < end; d += 1.8) {
      let k = d;
      let i = 0;
      while (i < lengths.length - 1 && k > lengths[i]) k -= lengths[i++];
      const f = k / (lengths[i] || 1);
      const x = pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f;
      const y = pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f;
      ctx.fillStyle = INK;
      ctx.fillRect(x - 0.65 * size, y - 0.65 * size, 1.3 * size, 1.3 * size);
      ctx.fillStyle = color;
      ctx.fillRect(x - 0.35 * size, y - 0.35 * size, 0.7 * size, 0.7 * size);
    }
  }
}

/** Point d'un tracé, à la part `f` de sa longueur, et s'il va vers la gauche à cet endroit. */
function along(pts: readonly Point[], f: number): readonly [number, number, boolean] {
  const lengths = pts.slice(1).map(([x, y], i) => Math.hypot(x - pts[i][0], y - pts[i][1]));
  let k = lengths.reduce((a, b) => a + b, 0) * f;
  let i = 0;
  while (i < lengths.length - 1 && k > lengths[i]) k -= lengths[i++];
  const g = Math.min(1, k / (lengths[i] || 1));
  const [a, b] = [pts[i], pts[i + 1]];
  return [a[0] + (b[0] - a[0]) * g, a[1] + (b[1] - a[1]) * g, b[0] < a[0]];
}

/** Flèche pleine : un ordre ou un flux, avec sa pointe aux deux tiers de la dernière étape. */
function arrow(ctx: CanvasRenderingContext2D, lines: readonly Point[][], color: string, size: number): void {
  ctx.lineJoin = ctx.lineCap = "round";
  for (const [w, c] of [[1.7, INK], [0.9, color]] as const) {
    ctx.lineWidth = w * size;
    ctx.strokeStyle = c;
    for (const pts of lines) {
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
    }
  }
  const [[ax, ay], [bx, by]] = lines.at(-1)!.slice(-2);
  const len = Math.hypot(bx - ax, by - ay) || 1;
  const [dx, dy] = [(bx - ax) / len, (by - ay) / len];
  const [tx, ty] = [ax + dx * len * 0.66, ay + dy * len * 0.66];
  for (const [r, c] of [[2.4, INK], [1.5, color]] as const) {
    const q = r * size;
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.moveTo(tx + dx * q, ty + dy * q);
    ctx.lineTo(tx - dx * q * 0.7 - dy * q, ty - dy * q * 0.7 + dx * q);
    ctx.lineTo(tx - dx * q * 0.7 + dy * q, ty - dy * q * 0.7 - dx * q);
    ctx.fill();
  }
}

/** Cartouche de texte à pixels, centré sur un point. */
function tag(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, fill: string, color: string): void {
  const w = digitsWidth(text, 0.33 * size) + 1.8 * size;
  plate(ctx, x - w / 2, y - 1.8 * size, w, 3.6 * size, fill, INK, 0.3 * size);
  drawDigits(ctx, text, x, y, color, 0.33 * size);
}

function drawPulse(ctx: CanvasRenderingContext2D, th: Theatre, p: WorldPulse, time: number, size: number): void {
  const k = (time - p.start) / PULSE_TIME;
  ctx.globalAlpha = k > 0.75 ? Math.max(0, (1 - k) * 4) : 1;
  const lines = linesOf(th, p.route);
  const done = Math.min(1, k / 0.45);
  column(ctx, lines, p.tone.fill, done, time, size);
  // un fantassin de son époque ouvre la marche
  const [x, y, left] = along(lines.at(-1)!, done);
  if (k < 0.5) blit(ctx, footman(p.tone, Math.floor(time * 8), p.rank), x, y + 1.6, 0.24 * size, left);
  if (k > 0.45 && p.won !== undefined) {
    const r = REGIONS[p.route.at(-1)!];
    const pop = Math.min(1, (k - 0.45) / 0.1) * size;
    plate(ctx, r.x - 2.6 * pop, r.y - 7.5 - 2.6 * pop, 5.2 * pop, 5.2 * pop, p.won ? p.tone.fill : "#ffffff", INK, 0.33);
    drawDigits(ctx, p.won ? "!" : "x", r.x, r.y - 7.5, p.won ? "#ffffff" : "#b3261e", 0.36 * pop, p.won ? INK : null);
  }
  ctx.globalAlpha = 1;
}

/* ---------- bâtiments et comptes ---------- */

/** Grossissements (pixels d'écran par unité) : en dessous du premier, un seul total par peuple ; puis les comptes ; puis les bâtiments ; puis les noms. */
const DETAIL_TROOPS = 3.2;
const DETAIL_BUILDINGS = 4.4;
const DETAIL_NAMES = 10;
/** Taille des cartouches : la même à l'écran quel que soit le grossissement, soit des chiffres hauts de 17 pixels. */
const sizeAt = (detail: number): number => Math.max(0.9, 7.4 / detail);

interface Token {
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  tone: Tone | null;
  /** toutes ses troupes se reposent : le cartouche est grisé, inutile d'essayer de la faire marcher */
  tired?: boolean;
  /** cerne d'un peuple qui a un accord avec le joueur */
  pact?: string;
  /** part de la capacité occupée, pour les régions du joueur */
  full?: number;
}

const widthOf = (label: string, size: number, least: number): number => Math.max(digitsWidth(label, 0.33 * size) + 1.6 * size, least * size);

function drawToken(ctx: CanvasRenderingContext2D, k: Token, size: number): void {
  const left = k.x - k.w / 2;
  if (k.pact) plate(ctx, left - 0.55 * size, k.y - 0.55 * size, k.w + 1.1 * size, k.h + 1.1 * size, k.pact, INK, 0.3 * size);
  plate(ctx, left, k.y, k.w, k.h, k.tired ? "#6d7690" : k.tone ? k.tone.dark : "#f6f1df", k.tone ? INK : "#6b6350", 0.3 * size);
  drawDigits(ctx, k.label, k.x, k.y + 1.8 * size, k.tone ? "#fff" : "#3d3a30", 0.33 * size);
  if (k.full === undefined) return;
  // la jauge dit combien la région peut encore nourrir ; rouge, elle déborde et ses troupes fondent
  const inner = k.w - 1.2 * size;
  ctx.fillStyle = "rgba(0, 0, 0, 0.4)";
  ctx.fillRect(k.x - inner / 2, k.y + 3.3 * size, inner, 0.6 * size);
  ctx.fillStyle = k.full > 1 ? "#ff6b5c" : "#8fe36a";
  ctx.fillRect(k.x - inner / 2, k.y + 3.3 * size, inner * Math.min(1, k.full), 0.6 * size);
}

/** Vue éloignée : un total par peuple, posé sur sa région la plus centrale. */
function totals(w: WorldState, size: number): Token[] {
  const placed: Token[] = [];
  const peoples = [w.player, ...w.rivals].map((s) => ({ s, ids: regionsOf(w, s) })).filter((p) => p.ids.length > 0);
  peoples.sort((a, b) => Number(b.s === w.player) - Number(a.s === w.player) || b.ids.length - a.ids.length);
  for (const { s, ids } of peoples) {
    const mx = ids.reduce((n, id) => n + REGIONS[id].x, 0) / ids.length;
    const my = ids.reduce((n, id) => n + REGIONS[id].y, 0) / ids.length;
    const off = (id: RegionId): number => Math.hypot(REGIONS[id].x - mx, REGIONS[id].y - my);
    const at = REGIONS[ids.reduce((a, b) => (off(b) < off(a) ? b : a))];
    const label = String(ids.reduce((n, id) => n + w.troops[id], 0));
    const k: Token = { x: at.x, y: at.y - 1.8 * size, w: widthOf(label, size, 5), h: 3.6 * size, label, tone: toneOf(w, s), pact: pactColor(w, s) };
    if (placed.every((o) => overlap(k, o) <= 0)) placed.push(k);
  }
  return placed;
}

const pactColor = (w: WorldState, s: SocietyId | null): string | undefined => {
  const pact = s && s !== w.player ? bond(w, w.player, s) : undefined;
  return pact && (pact.kind === "ally" ? "#8fe36a" : "#ffffff");
};
/** Surface commune à deux cartouches. */
const overlap = (a: Token, b: Token): number =>
  Math.max(0, Math.min(a.x + a.w / 2, b.x + b.w / 2) - Math.max(a.x - a.w / 2, b.x - b.w / 2)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/** Écarts essayés, dans l'ordre, quand un cartouche en gênerait un autre. */
const NUDGES: readonly Point[] = [[0, 0], [0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, 1], [1, -1], [-1, -1], [0, 2], [0, -2], [2, 0], [-2, 0]];

/**
 * Un compte par région, sans que deux se couvrent : les régions du joueur se servent d'abord, puis leurs voisines, puis les
 * autres peuples. Un cartouche se décale dans sa région, et disparaît s'il n'y a vraiment pas la place (il revient en zoomant).
 */
export function placeTokens(th: Theatre, w: WorldState, size: number, buildings: boolean): Token[] {
  const land = terrainOf(th);
  const near = new Set(regionsOf(w, w.player).flatMap((id) => REGIONS[id].neighbors));
  const rank = (id: RegionId): number => (w.owner[id] === w.player ? 0 : near.has(id) ? 1 : w.owner[id] ? 2 : 3);
  const placed: Token[] = [];
  const list = th.regions.map((r, plot) => ({ r, plot, rank: rank(r.id) })).sort((a, b) => a.rank - b.rank || a.r.y - b.r.y);
  for (const { r, plot, rank: order } of list) {
    const owner = w.owner[r.id];
    const mine = owner === w.player;
    const label = String(w.troops[r.id]);
    const h = (mine ? 4.4 : 3.6) * size;
    const k: Token = { x: r.x, y: 0, w: widthOf(label, size, mine ? 5 : 4.4), h, label, tone: owner ? toneOf(w, owner) : null, pact: pactColor(w, owner) };
    if (mine) Object.assign(k, { tired: spareOf(w, r.id) < 1, full: w.troops[r.id] / capacityOf(w, r.id) });
    const top = buildings ? r.y + 0.5 : r.y - h / 2;
    let best: { x: number; y: number; cost: number } | null = null;
    for (const [dx, dy] of NUDGES) {
      const at = { x: r.x + dx * 1.3 * size, y: top + dy * 1.3 * size };
      if ((dx || dy) && land.plotAt(at.x, at.y + h / 2) !== plot) continue;
      const cost = placed.reduce((n, o) => n + overlap({ ...k, ...at }, o), 0);
      if (!best || cost < best.cost - 0.01) best = { ...at, cost };
      if (cost === 0) break;
    }
    // un léger chevauchement se lit encore ; au-delà, seules les régions du joueur et leurs voisines restent affichées de près
    if (best!.cost > k.w * k.h * (buildings && order < 2 ? 0.3 : 0.06)) continue;
    placed.push({ ...k, x: best!.x, y: best!.y });
  }
  return placed.sort((a, b) => a.y - b.y);
}

function drawBuildings(ctx: CanvasRenderingContext2D, th: Theatre, w: WorldState | null, frame: number, seen: (x: number, y: number) => boolean): void {
  for (const r of rowsOf(th)) {
    if (!seen(r.x, r.y)) continue;
    const owner = w ? w.owner[r.id] : null;
    // un château marque la région d'origine d'un peuple ; ailleurs, un bourg là où la terre nourrit beaucoup de monde
    const level = owner === r.id ? 3 : baseCapacity(r.id) >= 72 ? 2 : 1;
    blit(ctx, building(level, w && owner ? toneOf(w, owner) : null, frame), r.x, r.y + 0.8, level === 1 ? 0.27 : 0.23);
  }
}
const rows = new Map<string, Theatre["regions"][number][]>();
function rowsOf(th: Theatre): Theatre["regions"][number][] {
  let list = rows.get(th.id);
  if (!list) rows.set(th.id, (list = [...th.regions].sort((a, b) => a.y - b.y)));
  return list;
}

/** Traversées : un pointillé blanc, seulement sur l'eau. Calculé une fois par théâtre. */
const wakes = new Map<string, Point[]>();
function wakesOf(th: Theatre): Point[] {
  let dots = wakes.get(th.id);
  if (dots) return dots;
  dots = [];
  for (const link of th.seaLinks)
    for (const [[ax, ay], [bx, by]] of linesOf(th, link)) {
      const len = Math.hypot(bx - ax, by - ay);
      for (let d = 0; d < len; d += 1.8) {
        const [x, y] = [ax + ((bx - ax) * d) / len, ay + ((by - ay) * d) / len];
        if (terrainOf(th).plotAt(x, y) < 0) dots.push([x, y]);
      }
    }
  wakes.set(th.id, dots);
  return dots;
}

function drawName(ctx: CanvasRenderingContext2D, id: RegionId, y: number, font: number): void {
  ctx.font = `700 ${font}px ${FONT_BODY}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineWidth = font * 0.4;
  ctx.strokeStyle = "#fff";
  ctx.strokeText(regionName(id), REGIONS[id].x, y);
  ctx.fillStyle = INK;
  ctx.fillText(regionName(id), REGIONS[id].x, y);
}

/* ---------- calques ---------- */

/**
 * Redessiner la planète à chaque image faisait ramer les téléphones. Elle est donc gardée dans deux calques :
 * - le sol (mer, écume, terres) de tout le théâtre, à la taille du pixel art, donc petit : glisser et zoomer ne le repeignent
 *   jamais, seules le font les conquêtes et, quelques fois par seconde, les vagues ;
 * - les bâtiments et les comptes, à la taille de l'écran avec un débord : repeints si la partie ou le grossissement change, ou
 *   si le bord approche.
 * Entre les deux, les contours et les flèches se dessinent à chaque image.
 */
interface Layer {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  /** la vue avec laquelle il est peint */
  view: View;
  key: string;
  /** battement de l'animation au moment où il est peint */
  beat: number;
}
type Paint = (g: CanvasRenderingContext2D, v: View) => void;
/** Animations lentes (vagues, drapeaux) : battements par seconde. */
const BEATS = 2.4;
/** Mer peinte autour du théâtre, en unités : de quoi remplir l'écran sous les panneaux. */
const SHORE = 40;
let ground: Layer | null = null;
let signs: Layer | null = null;

function layerOf(old: Layer | null, view: View, alpha: boolean): Layer {
  if (old && old.canvas.width === view.w && old.canvas.height === view.h) return old;
  const canvas = old?.canvas ?? document.createElement("canvas");
  [canvas.width, canvas.height] = [view.w, view.h];
  return { canvas, ctx: old?.ctx ?? canvas.getContext("2d", { alpha })!, view, key: "", beat: 0 };
}

function layGround(ctx: CanvasRenderingContext2D, view: View, th: Theatre, key: string, beat: number, moving: boolean, paint: Paint): void {
  const size = sizeOfTheatre(th);
  const v: View = { w: Math.ceil((size.w + 2 * SHORE) * RES), h: Math.ceil((size.h + 2 * SHORE) * RES), scale: RES, offX: SHORE * RES, offY: SHORE * RES };
  const l = (ground = layerOf(ground, v, false));
  if (l.key !== key || (l.beat !== beat && !moving)) {
    [l.key, l.beat, l.view] = [key, beat, v];
    paint(l.ctx, v);
  }
  const k = view.scale / RES;
  const [x, y] = [Math.round(view.offX - v.offX * k), Math.round(view.offY - v.offY * k)];
  // carte vue de loin : la mer continue au-delà du calque
  if (x > 0 || y > 0 || x + v.w * k < view.w || y + v.h * k < view.h) drawSea(ctx, view, k, l.beat / BEATS, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(l.canvas, x, y, v.w * k, v.h * k);
}

/** Débord autour de l'écran, en pixels, et part de ce débord reportée du côté où la carte avance. */
const PAD = 160;
const LEAD = 110;
function laySigns(ctx: CanvasRenderingContext2D, view: View, key: string, beat: number, moving: boolean, paint: Paint): void {
  const [w, h] = [view.w + 2 * PAD, view.h + 2 * PAD];
  const l = (signs = layerOf(signs, { ...view, w, h }, true));
  const place = (): { k: number; x: number; y: number } => {
    const k = view.scale / l.view.scale;
    return { k, x: Math.round(view.offX - l.view.offX * k), y: Math.round(view.offY - l.view.offY * k) };
  };
  let at = place();
  const covers = at.x <= 0 && at.y <= 0 && at.x + w * at.k >= view.w && at.y + h * at.k >= view.h;
  const steady = moving ? at.k > 0.7 && at.k < 1.4 : at.k === 1 && l.beat === beat;
  if (l.key !== key || !covers || !steady) {
    // en glissant, on prend de l'avance du côté qui va se découvrir
    const lead = (d: number): number => (l.key && moving ? Math.sign(Math.round(d / 8)) * LEAD : 0);
    [l.key, l.beat, l.view] = [key, beat, { w, h, scale: view.scale, offX: view.offX + PAD + lead(at.x + PAD), offY: view.offY + PAD + lead(at.y + PAD) }];
    l.ctx.clearRect(0, 0, w, h);
    paint(l.ctx, l.view);
    at = place();
  }
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(l.canvas, at.x, at.y, w * at.k, h * at.k);
}

/** Repère du théâtre : une unité vaut une unité de carte. */
function enter(ctx: CanvasRenderingContext2D, view: View): void {
  ctx.save();
  ctx.translate(view.offX, view.offY);
  ctx.scale(view.scale, view.scale);
  ctx.translate(WORLD_MARGIN, WORLD_MARGIN);
  ctx.lineJoin = "round";
}
/** Ce qui tombe dans une vue, à `margin` unités près. */
const within = (v: View, margin = 12) => (x: number, y: number): boolean => {
  const [sx, sy] = [(x + WORLD_MARGIN) * v.scale + v.offX, (y + WORLD_MARGIN) * v.scale + v.offY];
  const m = margin * v.scale;
  return sx > -m && sy > -m && sx < v.w + m && sy < v.h + m;
};

/** L'état dont dépendent les calques, résumé ; refait seulement quand la partie a pu changer. */
let known: { th: Theatre; w: WorldState | null; version: number; owners: string; counts: string } | null = null;
let tokens: { key: string; list: Token[] } = { key: "", list: [] };
/** Dernière image vraiment dessinée : sans rien qui bouge, on n'en refait que vingt par seconde (batterie et chauffe). */
let shown: { time: number; view: View; version: number; selected: RegionId | null } | null = null;
const CALM = 1 / 20;

/** À appeler quand la toile a été effacée ou utilisée par un autre écran. */
export const wakeWorld = (): void => void (shown = null);

export function drawWorld(ctx: CanvasRenderingContext2D, view: View, th: Theatre, w: WorldState | null, scene: WorldScene): void {
  const time = scene.time;
  const rise = (time - scene.grown.start) / PULSE_TIME;
  const t = terrainOf(th);
  const same = known !== null && known.th === th && known.w === w && known.version === scene.version;
  if (!same) {
    const owners = th.regions.map((r) => (w ? w.owner[r.id] : null) ?? `-${r.biome ?? ""}`);
    t.update(
      owners,
      (o) => {
        const key = String(o);
        if (w && !key.startsWith("-")) return toneOf(w, key);
        return key.length > 1 ? BIOME[key.slice(1) as Biome].tone : UNCLAIMED;
      },
      time,
    );
    const counts = w ? th.regions.map((r) => `${w.troops[r.id]}${w.owner[r.id] === w.player ? `/${capacityOf(w, r.id)}${spareOf(w, r.id) < 1 ? "z" : ""}` : (pactColor(w, w.owner[r.id]) ?? "")}`).join() : "";
    known = { th, w, version: scene.version, owners: `${th.id}|${w?.player}|${owners.join()}`, counts };
  }
  const calm = same && !scene.moving && !scene.order && !scene.raid && !scene.lesson && scene.pulses.length === 0 && !(rise >= 0 && rise < 1);
  if (calm && shown && time - shown.time < CALM && shown.selected === scene.selected && shown.version === scene.version && shown.view.scale === view.scale && shown.view.offX === view.offX && shown.view.offY === view.offY && shown.view.w === view.w && shown.view.h === view.h) return;
  shown = { time, view, version: scene.version, selected: scene.selected };

  const px = view.scale / RES;
  const detail = view.scale / pixelRatio();
  const size = sizeAt(detail);
  const beat = Math.floor(time * BEATS);
  layGround(ctx, view, th, known!.owners, beat, scene.moving, (g, v) => {
    drawSea(g, v, 1, beat / BEATS, 3, 380);
    enter(g, v);
    t.drawLand(g, beat / BEATS);
    g.fillStyle = "#fff";
    for (const [x, y] of wakesOf(th)) g.fillRect(x, y, 2 / RES, 2 / RES);
    g.restore();
  });

  enter(ctx, view);
  t.drawFloods(ctx, time);
  ctx.globalAlpha = 0.72 + 0.28 * Math.sin(time * 4);
  const seen = within(view, 30);
  for (const id of scene.attackable) if (seen(REGIONS[id].x, REGIONS[id].y)) t.outline(ctx, plotOf(th, id), GOLD, 2);
  ctx.globalAlpha = 1;
  const order = scene.order;
  if (scene.selected) t.outline(ctx, plotOf(th, scene.selected), "#ffffff", 3);
  if (order) for (const id of order.from) t.outline(ctx, plotOf(th, id), "#ffffff", 3);
  if (w) {
    for (const m of scene.moves) arrow(ctx, linesOf(th, routeOf(w, m.from, m.to)), FLOW_COLOR, 0.6);
    if (order?.to) {
      const own = w.owner[order.to] === w.player;
      const color = own ? "#8fd16a" : order.good ? GOLD : "#ff6b5c";
      t.outline(ctx, plotOf(th, order.to), color, 3);
      for (const id of order.from) arrow(ctx, linesOf(th, own ? routeOf(w, id, order.to) : [id, order.to]), color, 0.9);
    } else if (order?.at && order.from.length) {
      const last = REGIONS[order.from.at(-1)!];
      column(ctx, [[[last.x, last.y], [order.at.x, order.at.y]]], "#ffffff", 1, time);
    }
  }
  if (scene.raid && w) {
    const tone = toneOf(w, scene.raid.attacker);
    for (const [from] of scene.raid.forces) column(ctx, linesOf(th, [from, scene.raid.target]), tone.fill, 1, time, size);
    t.outline(ctx, plotOf(th, scene.raid.target), Math.floor(time * 4) % 2 ? "#ff5a4a" : "#ffffff", 3);
  }
  ctx.restore();

  const buildings = detail >= DETAIL_BUILDINGS;
  // les drapeaux battent en décalé des vagues : jamais deux calques à repeindre sur la même image
  const flags = Math.floor(time * BEATS + 0.5);
  laySigns(ctx, view, `${known!.owners}|${known!.counts}|${buildings}|${scene.preview}`, buildings ? flags : 0, scene.moving, (g, v) => {
    enter(g, v);
    const visible = within(v);
    if (buildings) drawBuildings(g, th, w, flags, visible);
    // les noms passent sous les comptes : un chiffre caché coûte une bataille
    if (detail >= DETAIL_NAMES) for (const r of th.regions) if (visible(r.x, r.y)) drawName(g, r.id, r.y - 6.2, 13 / detail);
    if (w && (detail >= DETAIL_TROOPS || !scene.preview)) {
      const key = `${known!.owners}|${known!.counts}|${size}`;
      if (tokens.key !== key) tokens = { key, list: detail >= DETAIL_TROOPS ? placeTokens(th, w, size, buildings) : totals(w, size) };
      for (const k of tokens.list) if (visible(k.x, k.y)) drawToken(g, k, size);
    }
    g.restore();
  });

  enter(ctx, view);
  for (const p of scene.pulses) drawPulse(ctx, th, p, time, size);
  if (rise >= 0 && rise < 1 && detail >= DETAIL_TROOPS) {
    ctx.globalAlpha = Math.min(1, (1 - rise) * 2.5);
    for (const [id, n] of scene.grown.list) if (seen(REGIONS[id].x, REGIONS[id].y)) drawDigits(ctx, n > 0 ? `+${n}` : String(n), REGIONS[id].x, REGIONS[id].y - 3 - 4 * rise, n > 0 ? "#b6ff8a" : "#ff8a7a", 0.36 * size, INK);
    ctx.globalAlpha = 1;
  }

  // le nom de la région choisie passe au-dessus de tout le reste
  const above = buildings ? 6.2 : 3.2 * size;
  for (const id of new Set([scene.selected, order?.to])) if (id && !(order?.text && id === order.to)) drawName(ctx, id, REGIONS[id].y - above, 16 / detail);
  if (order?.to && order.text) tag(ctx, order.text, REGIONS[order.to].x, REGIONS[order.to].y - above - 0.8 * size, size * 1.2, "#ffffff", w?.owner[order.to] === w?.player ? "#2f8558" : order.good ? "#c67a00" : "#b3261e");
  if (scene.lesson) {
    const [a, b] = scene.lesson.map((id) => REGIONS[id]);
    const k = (time % 2.4) / 2.4;
    const f = Math.min(1, Math.max(0, (k - 0.2) / 0.5));
    blit(ctx, hand(), a.x + (b.x - a.x) * f + 1.6, a.y + (b.y - a.y) * f + (k > 0.12 && k < 0.8 ? 7 : 8), 3.2 / detail);
  }
  ctx.restore();
  drawGulls(ctx, view, px, time);
}
