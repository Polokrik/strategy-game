import { digitsWidth, drawDigits } from "../digits";
import { FLOW_COLOR, type View, pixelRatio, plate } from "../render";
import { drawSea, drawShip } from "../sea";
import { type DecorKind, blit, footman, hand } from "../sprites";
import { Terrain } from "../terrain";
import { lang } from "../i18n";
import { GOLD, INK, type Tone, UNCLAIMED } from "../theme";
import { Atlas } from "./atlas";
import { DETAIL_DECOR, DETAIL_TROOPS, type Placement, clearCounts, dotAt, drawChosen, drawMarkers, forgetTexts, placeMarkers, placeTotals, stepOf } from "./markers";
import { type Move, capacityOf, routeOf, spareOf } from "./rules";
import { type Biome, REGIONS, type Raid, type RegionId, type Theatre, type WorldState } from "./state";
import { pactColor, toneOf } from "./tones";

/** Marge autour du théâtre, en unités monde. */
export const WORLD_MARGIN = 4;
export const sizeOfTheatre = (th: Theatre): { w: number; h: number } => ({ w: th.width + 2 * WORLD_MARGIN, h: th.height + 2 * WORLD_MARGIN });

/** Pixels d'art par unité de carte, et marge de rivage peinte autour du théâtre. */
const RES = 3;
const SHORE = 7;
/** La même chose pour le planisphère, montré de loin. */
const FAR_RES = 1.5;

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
      pad: SHORE,
      loose: true,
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
  /** cibles à portée de la région choisie */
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
  /** change à chaque fois que la partie a pu changer : les planches ne sont comparées qu'à ce moment-là */
  version: number;
  /** la carte bouge sous le doigt : on déplace les planches au lieu de les repeindre */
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
    const gap = 1.8 * Math.max(0.6, size);
    for (let d = (time * 5) % gap; d < end; d += gap) {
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
  if (k < 0.5) blit(ctx, footman(p.tone, Math.floor(time * 8), p.rank), x, y + 1.6 * size, 0.24 * size, left);
  if (k > 0.45 && p.won !== undefined) {
    const r = REGIONS[p.route.at(-1)!];
    const pop = Math.min(1, (k - 0.45) / 0.1) * size;
    const y = r.y - 7.5 * size;
    plate(ctx, r.x - 2.6 * pop, y - 2.6 * pop, 5.2 * pop, 5.2 * pop, p.won ? p.tone.fill : "#ffffff", INK, 0.33 * size);
    drawDigits(ctx, p.won ? "!" : "x", r.x, y, p.won ? "#ffffff" : "#b3261e", 0.36 * pop, p.won ? INK : null);
  }
  ctx.globalAlpha = 1;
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

/* ---------- planches ---------- */

/**
 * La carte est faite de planches empilées, chacune un canvas que le navigateur déplace et étire lui-même (`transform`) :
 * - la mer et le sol, peints à la taille du pixel art, donc tout petits ; glisser et zoomer ne les repeignent pas ;
 * - le planisphère (atlas.ts), qui remplace le sol vu de loin ;
 * - les repères et les flèches, à la taille de l'écran avec un débord : glisser les déplace, zoomer ne les repeint qu'à
 *   chaque palier de taille ;
 * - le dessus, pour ce qui bouge tout seul (colonnes, gains de troupes, main) : il est retiré quand il n'y a rien à montrer.
 * Avant, tout l'écran était recopié soixante fois par seconde : c'est ce qui faisait ramer les téléphones.
 */
interface Sheet {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  key: string;
  /** dernière transformation posée */
  at: string;
}
interface Stage {
  sea: Sheet;
  land: Sheet;
  far: Sheet;
  signs: Sheet & { view: View };
  top: Sheet;
}
let stage: Stage | null = null;
function stageOf(): Stage {
  if (stage) return stage;
  const make = (name: string): Sheet => {
    const canvas = document.createElement("canvas");
    canvas.className = `sheet-${name}`;
    document.getElementById("world-map")!.append(canvas);
    return { canvas, ctx: canvas.getContext("2d")!, key: "", at: "" };
  };
  const [sea, land, far, signs, top] = ["sea", "land", "far", "signs", "top"].map(make);
  return (stage = { sea, land, far, signs: { ...signs, view: { w: 0, h: 0, scale: 1, offX: 0, offY: 0 } }, top });
}
/** Donne sa taille à une planche ; vrai si elle vient de changer (et donc de s'effacer). */
function fitTo(s: Sheet, w: number, h: number, ratio = 1): boolean {
  if (s.canvas.width === w && s.canvas.height === h) return false;
  [s.canvas.width, s.canvas.height] = [w, h];
  [s.canvas.style.width, s.canvas.style.height] = [`${w / ratio}px`, `${h / ratio}px`];
  s.key = "";
  return true;
}
/** Pose une planche à l'écran, en pixels CSS. */
function put(s: Sheet, x: number, y: number, k = 1): void {
  const at = `translate3d(${x}px,${y}px,0) scale(${k})`;
  if (s.at !== at) s.canvas.style.transform = s.at = at;
}

/** Animations lentes (vagues, écume, nefs) : battements par seconde, seulement quand la carte ne bouge pas. */
const BEATS = 2.4;
/** Un pixel de mer ne descend pas sous cette taille à l'écran : plus petit, il ne ferait que scintiller. */
const SEA_PIXEL = 1.5;

function laySea(s: Sheet, view: View, detail: number, beat: number): void {
  const r = pixelRatio();
  const [vw, vh] = [view.w / r, view.h / r];
  const q = Math.max(SEA_PIXEL, detail / RES);
  fitTo(s, Math.ceil(vw / SEA_PIXEL) + 2, Math.ceil(vh / SEA_PIXEL) + 2);
  // les vagues tiennent à la carte : la planche glisse d'une fraction de pixel d'art, le motif avance du reste
  const [ox, oy] = [view.offX / r / q, view.offY / r / q];
  const [ix, iy] = [Math.floor(ox), Math.floor(oy)];
  const [w, h] = [Math.min(s.canvas.width, Math.ceil(vw / q) + 2), Math.min(s.canvas.height, Math.ceil(vh / q) + 2)];
  const key = `${ix}|${iy}|${w}|${h}|${beat}`;
  if (s.key !== key) {
    s.key = key;
    drawSea(s.ctx, { w, h, offX: ix + 1, offY: iy + 1 }, 1, beat / BEATS, 0);
  }
  put(s, (ox - ix - 1) * q, (oy - iy - 1) * q, q);
}

/** Débord des repères autour de l'écran, en pixels, et part de ce débord reportée du côté où la carte avance. */
const PAD = 160;
const LEAD = 110;
type Paint = (g: CanvasRenderingContext2D, v: View) => void;
function laySigns(s: Stage["signs"], view: View, key: string, moving: boolean, step: number, paint: Paint): void {
  const r = pixelRatio();
  const [w, h] = [view.w + 2 * PAD, view.h + 2 * PAD];
  fitTo(s, w, h, r);
  // entre deux paliers de taille, un zoom étire la planche au lieu de la repeindre ; au repos, elle est toujours à l'échelle
  const place = (): { x: number; y: number; k: number } => {
    const k = view.scale / s.view.scale;
    const [x, y] = [view.offX - s.view.offX * k, view.offY - s.view.offY * k];
    return k === 1 ? { x: Math.round(x), y: Math.round(y), k } : { x, y, k };
  };
  let at = place();
  const covers = at.x <= 0 && at.y <= 0 && at.x + w * at.k >= view.w && at.y + h * at.k >= view.h;
  if (s.key !== key || !covers || (at.k !== 1 && !moving)) {
    // en glissant, on prend de l'avance du côté qui va se découvrir
    const lead = (d: number): number => (s.key && moving && at.k === 1 ? Math.sign(Math.round(d / 8)) * LEAD : 0);
    // en zoomant, on peint à l'échelle du palier : la planche ne s'étire jamais de plus de 4,5 %
    const scale = moving && at.k !== 1 ? step * r : view.scale;
    const off = (o: number, screen: number, len: number, d: number): number => len / 2 - ((screen / 2 - o) / view.scale) * scale + lead(d + PAD);
    s.view = { w, h, scale, offX: off(view.offX, view.w, w, at.x), offY: off(view.offY, view.h, h, at.y) };
    s.key = key;
    s.ctx.clearRect(0, 0, w, h);
    paint(s.ctx, s.view);
    at = place();
  }
  put(s, at.x / r, at.y / r, at.k);
}

/** Repère du théâtre : une unité vaut une unité de carte. */
function enter(ctx: CanvasRenderingContext2D, view: View): void {
  ctx.save();
  ctx.translate(view.offX, view.offY);
  ctx.scale(view.scale, view.scale);
  ctx.translate(WORLD_MARGIN, WORLD_MARGIN);
  ctx.lineJoin = "round";
}

const atlases = new Map<string, Atlas>();
function atlasOf(th: Theatre): Atlas {
  let a = atlases.get(th.id);
  if (!a) atlases.set(th.id, (a = new Atlas(terrainOf(th), th, FAR_RES, 1)));
  return a;
}
/** Fabrique la carte d'avance : c'est une demi-seconde de calcul, qu'on fait pendant que le menu est affiché. */
export function warmWorld(th: Theatre): void {
  terrainOf(th);
  atlasOf(th);
}

/** L'état dont dépendent les planches, résumé ; refait seulement quand la partie a pu changer. */
let known: { th: Theatre; w: WorldState | null; version: number; owners: string; counts: string; moves: string } | null = null;
/** Repères déjà posés, par palier de grossissement, tant que la partie ne change pas : zoomer et dézoomer ne recalcule rien. */
const placed = { key: "", steps: new Map<number, Placement>() };
if (typeof document !== "undefined")
  void document.fonts?.ready.then(() => {
    forgetTexts();
    placed.key = "";
    if (stage) stage.signs.key = "";
  });
/** Battement retenu : il ne bat plus tant que la carte bouge. */
let beat = 0;

/** Épaisseur d'une flèche, en pixels d'écran : elle grossit un peu avec la carte, sans jamais en couvrir une région. */
const arrowAt = (detail: number): number => Math.min(3.6, 1.4 + 0.27 * detail);

export function drawWorld(view: View, th: Theatre, w: WorldState | null, scene: WorldScene): void {
  const s = stageOf();
  const time = scene.time;
  const t = terrainOf(th);
  if (known === null || known.th !== th || known.w !== w || known.version !== scene.version) {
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
    known = { th, w, version: scene.version, owners: `${th.id}|${w?.player}|${owners.join()}`, counts, moves: scene.moves.map((m) => `${m.from}>${m.to}`).join() };
  }

  const r = pixelRatio();
  const detail = view.scale / r;
  const step = stepOf(detail);
  /** vue de loin : le planisphère, et un total par peuple */
  const far = detail < DETAIL_TROOPS;
  /** unité des cartouches, ramenée à la carte : même taille à l'écran à tous les grossissements */
  const size = dotAt(step) / 0.33 / detail;
  const { order, selected, raid } = scene;
  if (!scene.moving) beat = Math.floor(time * BEATS);

  laySea(s.sea, view, detail, beat);
  s.far.canvas.classList.toggle("off", !far);
  s.land.canvas.classList.toggle("off", far);
  if (far) {
    const a = atlasOf(th);
    fitTo(s.far, a.W, a.H);
    if (s.far.key !== known.owners) {
      s.far.key = known.owners;
      a.paint(th.regions.map((r) => (w ? w.owner[r.id] && toneOf(w, w.owner[r.id]) : r.biome ? BIOME[r.biome].tone : null) || null));
      s.far.ctx.clearRect(0, 0, a.W, a.H);
      s.far.ctx.drawImage(a.canvas, 0, 0);
    }
    put(s.far, ((WORLD_MARGIN - a.pad) * view.scale + view.offX) / r, ((WORLD_MARGIN - a.pad) * view.scale + view.offY) / r, detail / FAR_RES);
  } else {
    fitTo(s.land, t.W, t.H);
    const decor = detail >= DETAIL_DECOR;
    const blink = raid ? Math.floor(time * 4) % 2 : 0;
    const own = order?.to && w ? w.owner[order.to] === w.player : false;
    const rims = `${scene.attackable.join()}|${selected}|${order?.from.join()}|${order?.to}|${order?.good}|${raid?.target}${blink}`;
    const key = `${known.owners}|${decor}|${rims}|${beat}`;
    const flooding = t.flooding(time);
    if (s.land.key !== key || flooding) {
      s.land.key = flooding ? "" : key; // une image de vague ne doit pas rester sur la planche
      const g = s.land.ctx;
      g.imageSmoothingEnabled = false;
      g.clearRect(0, 0, t.W, t.H);
      for (let k = 0; k < 3; k++) drawShip(g, { w: t.W, h: t.H, offX: 0, offY: 0 }, 1, beat / BEATS + k * 2787, 380);
      t.sheet(g, time, beat / BEATS, decor);
      g.save();
      g.scale(RES, RES);
      g.translate(SHORE, SHORE);
      g.fillStyle = "#fff";
      for (const [x, y] of wakesOf(th)) g.fillRect(x, y, 2 / RES, 2 / RES);
      for (const id of scene.attackable) t.outline(g, plotOf(th, id), GOLD, 2);
      if (selected) t.outline(g, plotOf(th, selected), "#ffffff", 3);
      for (const id of order?.from ?? []) t.outline(g, plotOf(th, id), "#ffffff", 3);
      if (order?.to) t.outline(g, plotOf(th, order.to), own ? "#8fd16a" : order.good ? GOLD : "#ff6b5c", 3);
      if (raid) t.outline(g, plotOf(th, raid.target), blink ? "#ff5a4a" : "#ffffff", 3);
      g.restore();
    }
    put(s.land, ((WORLD_MARGIN - SHORE) * view.scale + view.offX) / r, ((WORLD_MARGIN - SHORE) * view.scale + view.offY) / r, detail / RES);
  }

  // la langue compte : les noms sont sur la planche des repères
  const state = `${known.owners}|${known.counts}|${lang()}`;
  if (placed.key !== state || placed.steps.size > 40) {
    placed.key = state;
    placed.steps.clear();
  }
  const marks = placed.steps.get(step) ?? (w && far ? placeTotals(w, step) : placeMarkers(th, w, step, (x, y) => t.plotAt(x, y)));
  placed.steps.set(step, marks);
  const spotIn = (v: View) => (id: RegionId) => ({ x: (REGIONS[id].x + WORLD_MARGIN) * v.scale + v.offX, y: (REGIONS[id].y + WORLD_MARGIN) * v.scale + v.offY });

  s.signs.canvas.classList.toggle("off", scene.preview);
  if (!scene.preview)
    laySigns(s.signs, view, `${state}|${known.moves}|${step}|${selected}|${order?.from.join()}|${order?.to}|${order?.text}|${order?.good}`, scene.moving, step, (g, v) => {
      if (w && !far) {
        enter(g, v);
        const thick = arrowAt(detail) / detail;
        for (const m of scene.moves) arrow(g, linesOf(th, routeOf(w, m.from, m.to)), FLOW_COLOR, thick);
        if (order?.to) {
          const own = w.owner[order.to] === w.player;
          for (const id of order.from) arrow(g, linesOf(th, own ? routeOf(w, id, order.to) : [id, order.to]), own ? "#8fd16a" : order.good ? GOLD : "#ff6b5c", 1.35 * thick);
        }
        g.restore();
      }
      const spot = spotIn(v);
      drawMarkers(g, v, marks, spot);
      // la région choisie passe au-dessus des autres, avec son nom ou le bilan de l'ordre
      if (selected && selected !== order?.to) drawChosen(g, w, marks, selected, spot, true);
      if (order?.to) {
        const top = drawChosen(g, w, marks, order.to, spot, !order.text);
        const u = (dotAt(step) / 0.33) * r * 1.2;
        if (order.text) tag(g, order.text, top.x, top.y - 2.2 * u, u, "#ffffff", w?.owner[order.to] === w?.player ? "#2f8558" : order.good ? "#c67a00" : "#b3261e");
      }
    });

  layTop(s.top, view, th, w, scene, marks, spotIn(view), detail, size);
}

/** Ce qui bouge tout seul, au-dessus des repères. La planche disparaît dès qu'il n'y a plus rien. */
function layTop(s: Sheet, view: View, th: Theatre, w: WorldState | null, scene: WorldScene, marks: Placement, spot: (id: RegionId) => { x: number; y: number }, detail: number, size: number): void {
  const { time, order, raid } = scene;
  const rise = (time - scene.grown.start) / PULSE_TIME;
  const rising = rise >= 0 && rise < 1 && detail >= DETAIL_TROOPS;
  const last = order?.at && order.from.length ? REGIONS[order.from.at(-1)!] : null;
  const busy = w !== null && (scene.pulses.length > 0 || rising || raid !== null || last !== null || scene.lesson !== null);
  s.canvas.classList.toggle("off", !busy);
  if (!busy) return;
  fitTo(s, view.w, view.h, pixelRatio());
  // une attaque ou la main qui attendent le joueur se contentent de douze images par seconde
  const key = scene.moving || scene.pulses.length || rising || last ? "" : `${Math.floor(time * 12)}|${view.scale}|${view.offX}|${view.offY}|${scene.version}`;
  if (key && s.key === key) return;
  s.key = key;
  const ctx = s.ctx;
  ctx.clearRect(0, 0, view.w, view.h);
  enter(ctx, view);
  if (raid) for (const [from] of raid.forces) column(ctx, linesOf(th, [from, raid.target]), toneOf(w!, raid.attacker).fill, 1, time, size);
  if (last) column(ctx, [[[last.x, last.y], [order!.at!.x, order!.at!.y]]], "#ffffff", 1, time, size);
  ctx.restore();
  // les colonnes passent sous les comptes : on les efface là où un compte doit se lire
  clearCounts(ctx, marks, [...(raid ? [raid.target, ...raid.forces.map(([id]) => id)] : []), ...(last ? [last.id] : [])], spot);
  enter(ctx, view);
  for (const p of scene.pulses) drawPulse(ctx, th, p, time, size);
  if (rising) {
    ctx.globalAlpha = Math.min(1, (1 - rise) * 2.5);
    for (const [id, n] of scene.grown.list) drawDigits(ctx, n > 0 ? `+${n}` : String(n), REGIONS[id].x, REGIONS[id].y - (3 + 4 * rise) * size, n > 0 ? "#b6ff8a" : "#ff8a7a", 0.36 * size, INK);
    ctx.globalAlpha = 1;
  }
  if (scene.lesson) {
    const [a, b] = scene.lesson.map((id) => REGIONS[id]);
    const k = (time % 2.4) / 2.4;
    const f = Math.min(1, Math.max(0, (k - 0.2) / 0.5));
    blit(ctx, hand(), a.x + (b.x - a.x) * f + 1.6, a.y + (b.y - a.y) * f + (k > 0.12 && k < 0.8 ? 7 : 8), 3.2 / detail);
  }
  ctx.restore();
}
