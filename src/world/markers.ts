import { digitsWidth, drawDigits } from "../digits";
import { type View, pixelRatio, plate } from "../render";
import { blit, building } from "../sprites";
import { FONT_BODY, INK, type Tone } from "../theme";
import { baseCapacity, capacityOf, spareOf } from "./rules";
import { REGIONS, type RegionId, type Theatre, type WorldState, regionName, regionsOf } from "./state";
import { pactColor, toneOf } from "./tones";

/**
 * Le repère d'une région : son compte, sa maison au-dessus, son nom au-dessus encore. Les trois ont la même échelle, mesurée en
 * pixels d'écran, et grossissent ensemble, doucement, quand on zoome.
 *
 * On ne montre que ce qui sert au grossissement où l'on est (retour de jeu : « en vue globale, pas besoin de tout voir ») :
 * - la planète : un total par peuple ;
 * - le continent : le compte des régions du joueur et de celles qui le touchent, et le château de chaque peuple ;
 * - la région : les maisons en plus ; puis, de tout près, les noms et le compte des terres lointaines.
 * Un repère qui en gênerait un autre s'écarte, ou renonce.
 */
export interface Marker {
  id: RegionId;
  /** compte : centre et haut du cartouche par rapport au point de la région, puis ses dimensions (pixels d'écran) */
  dx: number;
  dy: number;
  w: number;
  h: number;
  label: string;
  tone: Tone | null;
  /** toutes ses troupes se reposent : le cartouche est grisé, inutile d'essayer de la faire marcher */
  tired?: boolean;
  pact?: string;
  /** part de la capacité occupée, pour les régions du joueur */
  full?: number;
  level?: 1 | 2 | 3;
  /** hauteur de la maison */
  roof: number;
  /** nom affiché, sur une ou deux lignes */
  lines?: string[];
}
export interface Placement {
  /** palier de grossissement du placement */
  step: number;
  /** taille d'un pixel des chiffres, en pixels d'écran : l'échelle commune du repère */
  dot: number;
  list: Marker[];
  by: Map<RegionId, Marker>;
}

/** Sous ce grossissement (pixels d'écran par unité), un seul total par peuple. */
export const DETAIL_TROOPS = 3.2;
/** À partir de celui-ci, sapins et sommets ; puis les maisons ; puis le compte des terres qui ne touchent pas le joueur, et les noms. */
export const DETAIL_DECOR = 5.6;
const DETAIL_HOUSES = 6.2;
const DETAIL_ALL = 10.5;
const DETAIL_NAMES = 9.5;
/** Au choix du départ, il n'y a pas de compte à lire : les noms viennent plus tôt. */
const DETAIL_NAMES_PICK = 5;

/** Les repères sont posés pour des paliers de 9 % : entre deux paliers la carte s'écarte, mais rien ne change de place. */
const STEPS = 8;
export const stepOf = (detail: number): number => 2 ** (Math.round(Math.log2(detail) * STEPS) / STEPS);
export const dotAt = (step: number): number => Math.round(Math.min(3.5, Math.max(2.25, 1.9 + 0.09 * step)) * 4) / 4;
/** Une maison suit la taille du compte et rapetisse un peu plus vite que lui quand on s'éloigne ; bourgs et châteaux ont des pixels plus fins. */
const houseDot = (step: number, level: 1 | 2 | 3): number => dotAt(step) * Math.min(1, 0.66 + 0.09 * Math.max(0, step - 4)) * (level === 1 ? 0.75 : 0.6);
/** La maison se tient derrière le compte, qui en cache le pas de porte ; et son drapeau peut frôler le compte du dessus. En pixels de maison. */
const SINK = 4;
const FLAG = 4;
export const fontAt = (dot: number): number => Math.round(dot * 5);
/** Unité des cartouches : un tiers de pixel de chiffre. */
const unitAt = (dot: number): number => dot / 0.33;

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
const common = (a: Box, b: Box): number => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
/** Part de `a` couverte par d'autres. */
const covered = (a: Box, others: readonly Box[]): number => others.reduce((n, o) => n + common(a, o), 0) / (a.w * a.h);

/* ---------- textes ---------- */

let pen: CanvasRenderingContext2D | null = null;
const widths = new Map<string, number>();
/** Largeur d'un texte par pixel de police. */
function widthOf(text: string): number {
  let w = widths.get(text);
  if (w === undefined) {
    pen ??= document.createElement("canvas").getContext("2d")!;
    pen.font = `700 20px ${FONT_BODY}`;
    widths.set(text, (w = pen.measureText(text).width / 20));
  }
  return w;
}
/** Un nom en deux lignes aussi égales que possible, ou une seule s'il n'a pas d'espace. */
function halves(name: string): string[] {
  const cuts = [...name].flatMap((c, i) => (c === " " ? [i] : c === "-" ? [i + 1] : []));
  if (!cuts.length) return [name];
  const at = cuts.reduce((a, b) => (Math.abs(b - name.length / 2) < Math.abs(a - name.length / 2) ? b : a));
  return [name.slice(0, at), name.slice(at).trim()];
}

const LINE = 1.06;
const names = new Map<string, HTMLCanvasElement>();
/** Un nom cerné de blanc, rendu une fois par taille : cerner du texte à chaque image coûte cher sur un téléphone. */
function nameImage(lines: readonly string[], font: number): HTMLCanvasElement {
  const key = `${lines.join("|")}|${font}`;
  let c = names.get(key);
  if (c) return c;
  if (names.size > 700) names.clear();
  const edge = font * 0.2;
  c = document.createElement("canvas");
  c.width = Math.ceil(Math.max(...lines.map(widthOf)) * font + 2 * edge + 2);
  c.height = Math.ceil(lines.length * font * LINE + 2 * edge);
  const g = c.getContext("2d")!;
  g.font = `700 ${font}px ${FONT_BODY}`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.lineJoin = "round";
  g.lineWidth = 2 * edge;
  g.strokeStyle = "#fff";
  g.fillStyle = INK;
  for (const paint of ["strokeText", "fillText"] as const) lines.forEach((l, i) => g[paint](l, c!.width / 2, edge + (i + 0.5) * font * LINE));
  names.set(key, c);
  return c;
}

/* ---------- placement ---------- */

/** Écarts essayés, dans l'ordre, quand un compte en gênerait un autre. */
const NUDGES = [[0, 0], [0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, 1], [1, -1], [-1, -1], [0, 2], [0, -2], [2, 0], [-2, 0]] as const;

function plain(w: WorldState | null, id: RegionId, dot: number): Marker {
  if (!w) return { id, dx: 0, dy: 0, w: 0, h: 0, label: "", tone: null, roof: 0 };
  const u = unitAt(dot);
  const owner = w.owner[id];
  const mine = owner === w.player;
  const label = String(w.troops[id]);
  const k: Marker = { id, dx: 0, dy: -u, w: Math.max(digitsWidth(label, dot) + 1.6 * u, (mine ? 5 : 4.4) * u), h: (mine ? 4.4 : 3.6) * u, label, tone: owner ? toneOf(w, owner) : null, pact: pactColor(w, owner), roof: 0 };
  if (mine) Object.assign(k, { tired: spareOf(w, id) < 1, full: w.troops[id] / capacityOf(w, id) });
  return k;
}

/** Pose les repères d'un théâtre à un palier. `plotAt` dit à quelle parcelle appartient un point de la carte. */
export function placeMarkers(th: Theatre, w: WorldState | null, step: number, plotAt: (x: number, y: number) => number): Placement {
  const dot = dotAt(step);
  const u = unitAt(dot);
  const near = new Set(w ? regionsOf(w, w.player).flatMap((id) => REGIONS[id].neighbors) : []);
  // le joueur se sert d'abord, puis ses voisines, puis les autres peuples ; à rang égal, un foyer passe avant
  const rank = (id: RegionId): number => (!w ? 0 : (w.owner[id] === w.player ? 0 : near.has(id) ? 2 : w.owner[id] ? 4 : 6) + (w.owner[id] === id ? 0 : 1));
  const order = th.regions.map((r, plot) => ({ r, plot, rank: rank(r.id) })).sort((a, b) => a.rank - b.rank || a.r.y - b.r.y);
  const counted = (id: RegionId): boolean => step >= DETAIL_ALL || w!.owner[id] === w!.player || near.has(id);
  const at = (m: Marker): { x: number; y: number } => ({ x: REGIONS[m.id].x * step + m.dx, y: REGIONS[m.id].y * step + m.dy });

  const list: Marker[] = [];
  const counts: Box[] = [];
  for (const { r, plot, rank: k } of order) {
    const m = plain(w && counted(r.id) ? w : null, r.id, dot);
    if (w && !m.label) m.tone = w.owner[r.id] ? toneOf(w, w.owner[r.id]) : null;
    if (m.label) {
      let best: { dx: number; dy: number; cost: number } | null = null;
      for (const [nx, ny] of NUDGES) {
        const [dx, dy] = [nx * 1.3 * u, m.dy + ny * 1.3 * u];
        if ((nx || ny) && plotAt(r.x + dx / step, r.y + (dy + m.h / 2) / step) !== plot) continue;
        const cost = covered({ x: r.x * step + dx - m.w / 2, y: r.y * step + dy, w: m.w, h: m.h }, counts);
        if (!best || cost < best.cost - 0.01) best = { dx, dy, cost };
        if (cost === 0) break;
      }
      // un léger chevauchement se lit encore ; au-delà, seules les régions du joueur et leurs voisines restent, de près
      if (best!.cost > (step >= DETAIL_HOUSES && k < 4 ? 0.25 : 0.06)) continue;
      [m.dx, m.dy] = [best!.dx, best!.dy];
      counts.push({ x: at(m).x - m.w / 2, y: at(m).y, w: m.w, h: m.h });
    }
    list.push(m);
  }

  const houses: Box[] = [];
  const texts: Box[] = [];
  if (step >= DETAIL_TROOPS) {
    for (const m of list) {
      // un château marque la région d'origine d'un peuple ; ailleurs, un bourg là où la terre nourrit beaucoup de monde
      const level = w && w.owner[m.id] === m.id ? 3 : baseCapacity(m.id) >= 72 ? 2 : 1;
      if (level < 3 && step < DETAIL_HOUSES) continue;
      const img = building(level, m.tone);
      const px = houseDot(step, level);
      const roof = (img.height - SINK) * px;
      const top = roof - (m.tone ? FLAG * px : 0);
      const box = { x: at(m).x - (img.width * px) / 2, y: at(m).y - top, w: img.width * px, h: top };
      if (covered(box, counts) > 0.06 || covered(box, houses) > 0.12) continue;
      houses.push(box);
      [m.level, m.roof] = [level, roof];
    }
    const font = fontAt(dot);
    for (const m of step >= (w ? DETAIL_NAMES : DETAIL_NAMES_PICK) ? list : []) {
      const name = regionName(m.id);
      // un nom plus large que sa région se lirait comme celui de la voisine
      const room = Math.sqrt(REGIONS[m.id].area) * step * 1.15;
      for (const lines of [[name], halves(name)]) {
        const width = (Math.max(...lines.map(widthOf)) + 0.3) * font;
        const height = lines.length * font * LINE;
        if (width > room) continue;
        const box = { x: at(m).x - width / 2, y: at(m).y - m.roof - height - 1, w: width, h: height };
        if (covered(box, counts) > 0.01 || covered(box, houses) > 0.04 || covered(box, texts) > 0) continue;
        texts.push(box);
        m.lines = lines;
        break;
      }
    }
  }
  list.sort((a, b) => at(a).y - at(b).y);
  return { step, dot, list, by: new Map(list.map((m) => [m.id, m])) };
}

/** Vue éloignée : un total par peuple, posé sur sa région la plus centrale. */
export function placeTotals(w: WorldState, step: number): Placement {
  const dot = dotAt(step);
  const u = unitAt(dot);
  const list: Marker[] = [];
  const boxes: Box[] = [];
  const peoples = [w.player, ...w.rivals].map((s) => ({ s, ids: regionsOf(w, s) })).filter((p) => p.ids.length > 0);
  peoples.sort((a, b) => Number(b.s === w.player) - Number(a.s === w.player) || b.ids.length - a.ids.length);
  for (const { s, ids } of peoples) {
    const mx = ids.reduce((n, id) => n + REGIONS[id].x, 0) / ids.length;
    const my = ids.reduce((n, id) => n + REGIONS[id].y, 0) / ids.length;
    const off = (id: RegionId): number => Math.hypot(REGIONS[id].x - mx, REGIONS[id].y - my);
    const id = ids.reduce((a, b) => (off(b) < off(a) ? b : a));
    const label = String(ids.reduce((n, k) => n + w.troops[k], 0));
    const m: Marker = { id, dx: 0, dy: -1.8 * u, w: Math.max(digitsWidth(label, dot) + 1.6 * u, 5 * u), h: 3.6 * u, label, tone: toneOf(w, s), pact: pactColor(w, s), roof: 0 };
    const box = { x: REGIONS[id].x * step - m.w / 2, y: REGIONS[id].y * step + m.dy, w: m.w, h: m.h };
    if (covered(box, boxes) > 0) continue;
    boxes.push(box);
    list.push(m);
  }
  return { step, dot, list, by: new Map() };
}

/* ---------- dessin ---------- */

/** Où tombe un point de la carte, en pixels de la toile. */
export type Spot = (id: RegionId) => { x: number; y: number };

function drawCount(ctx: CanvasRenderingContext2D, m: Marker, x: number, y: number, dot: number, k: number): void {
  if (!m.label) return;
  const u = unitAt(dot) * k;
  const [w, h] = [m.w * k, m.h * k];
  if (m.pact) plate(ctx, x - w / 2 - 0.55 * u, y - 0.55 * u, w + 1.1 * u, h + 1.1 * u, m.pact, INK, 0.3 * u);
  plate(ctx, x - w / 2, y, w, h, m.tired ? "#6d7690" : m.tone ? m.tone.dark : "#f6f1df", m.tone ? INK : "#6b6350", 0.3 * u);
  drawDigits(ctx, m.label, x, y + 1.8 * u, m.tone ? "#fff" : "#3d3a30", dot * k);
  if (m.full === undefined) return;
  // la jauge dit combien la région peut encore nourrir ; rouge, elle déborde et ses troupes fondent
  const inner = w - 1.2 * u;
  ctx.fillStyle = "rgba(0, 0, 0, 0.4)";
  ctx.fillRect(x - inner / 2, y + 3.3 * u, inner, 0.6 * u);
  ctx.fillStyle = m.full > 1 ? "#ff6b5c" : "#8fe36a";
  ctx.fillRect(x - inner / 2, y + 3.3 * u, inner * Math.min(1, m.full), 0.6 * u);
}

export function drawMarkers(ctx: CanvasRenderingContext2D, view: View, p: Placement, spot: Spot): void {
  const k = pixelRatio();
  const seen = p.list
    .map((m) => {
      const s = spot(m.id);
      return { m, x: Math.round(s.x + m.dx * k), y: Math.round(s.y + m.dy * k) };
    })
    .filter(({ x, y }) => x > -90 * k && y > -30 * k && x < view.w + 90 * k && y < view.h + 120 * k);
  for (const { m, x, y } of seen) if (m.level) blit(ctx, building(m.level, m.tone), x, y + SINK * houseDot(p.step, m.level) * k, houseDot(p.step, m.level) * k);
  for (const { m, x, y } of seen) {
    if (!m.lines) continue;
    const img = nameImage(m.lines, fontAt(p.dot) * k);
    ctx.drawImage(img, Math.round(x - img.width / 2), Math.round(y - m.roof * k - img.height));
  }
  for (const { m, x, y } of seen) drawCount(ctx, m, x, y, p.dot, k);
}

/** Efface une planche posée par-dessus là où les comptes de ces régions doivent se lire. */
export function clearCounts(ctx: CanvasRenderingContext2D, p: Placement, ids: readonly RegionId[], spot: Spot): void {
  const k = pixelRatio();
  for (const id of ids) {
    const m = p.by.get(id);
    if (!m?.label) continue;
    const s = spot(id);
    ctx.clearRect(Math.round(s.x + (m.dx - m.w / 2 - 1) * k), Math.round(s.y + (m.dy - 1) * k), Math.round((m.w + 2) * k), Math.round((m.h + 2) * k));
  }
}

/** Le repère de la région choisie : son compte même s'il n'avait pas trouvé sa place, et son nom sur un cartouche. Renvoie le haut du repère. */
export function drawChosen(ctx: CanvasRenderingContext2D, w: WorldState | null, p: Placement, id: RegionId, spot: Spot, named: boolean): { x: number; y: number } {
  const k = pixelRatio();
  const known = p.by.get(id);
  const m = known?.label ? known : { ...plain(w, id, p.dot), roof: known?.roof ?? 0, lines: known?.lines };
  const s = spot(id);
  const [x, y] = [Math.round(s.x + m.dx * k), Math.round(s.y + m.dy * k)];
  if (!known?.label) drawCount(ctx, m, x, y, p.dot, k);
  const top = y - m.roof * k;
  if (!named) return { x, y: top };
  const lines = m.lines ?? [regionName(id)];
  const font = fontAt(p.dot) * k;
  const edge = Math.max(1, Math.round(p.dot * 0.8 * k));
  const width = Math.max(...lines.map(widthOf)) * font + 0.9 * font;
  const height = lines.length * font * LINE + 0.5 * font;
  plate(ctx, Math.round(x - width / 2), Math.round(top - height), Math.round(width), Math.round(height), "#fff8e6", INK, edge);
  ctx.font = `700 ${font}px ${FONT_BODY}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = INK;
  lines.forEach((l, i) => ctx.fillText(l, x, top - height + 0.25 * font + (i + 0.54) * font * LINE));
  return { x, y: top - height };
}

/** Les polices arrivent après la première image : tout ce qui a été mesuré avant est à refaire. */
export function forgetTexts(): void {
  widths.clear();
  names.clear();
}
