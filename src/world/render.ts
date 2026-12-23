import { digitsWidth, drawDigits } from "../digits";
import { FLOW_COLOR, type View, pixelRatio, plate } from "../render";
import { drawGulls, drawSea } from "../sea";
import { type DecorKind, blit, building, footman, hand } from "../sprites";
import { Terrain } from "../terrain";
import { FACTION, FONT_BODY, GOLD, INK, OWNER, type Tone, UNCLAIMED } from "../theme";
import { bond } from "./diplomacy";
import { type Move, baseCapacity, capacityOf, routeOf, spareOf } from "./rules";
import { type Biome, REGIONS, type Raid, type RegionId, type SocietyId, type Theatre, type WorldState, regionName } from "./state";

/** Marge autour du théâtre, en unités monde. */
export const WORLD_MARGIN = 4;
export const sizeOfTheatre = (th: Theatre): { w: number; h: number } => ({ w: th.width + 2 * WORLD_MARGIN, h: th.height + 2 * WORLD_MARGIN });

const RES = 3;
const PX = 1 / RES;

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

/** Sous ce grossissement (pixels d'écran par unité), on ne montre que les couleurs : les chiffres seraient illisibles. */
const DETAIL_TROOPS = 2.6;
const DETAIL_NAMES = 8;

export function drawWorld(ctx: CanvasRenderingContext2D, view: View, th: Theatre, w: WorldState | null, scene: WorldScene): void {
  const px = view.scale * PX;
  const detail = view.scale / pixelRatio();
  // les cartouches grossissent quand on s'éloigne, pour rester lisibles
  const size = Math.min(1.45, Math.max(0.85, 6 / detail));
  drawSea(ctx, view, px, scene.time);
  ctx.save();
  ctx.translate(view.offX, view.offY);
  ctx.scale(view.scale, view.scale);
  ctx.translate(WORLD_MARGIN, WORLD_MARGIN);
  ctx.lineJoin = "round";

  const t = terrainOf(th);
  t.update(
    th.regions.map((r) => (w ? w.owner[r.id] : null) ?? `-${r.biome ?? ""}`),
    (o) => {
      const key = String(o);
      if (w && !key.startsWith("-")) return toneOf(w, key);
      return key.length > 1 ? BIOME[key.slice(1) as Biome].tone : UNCLAIMED;
    },
    scene.time,
  );
  t.draw(ctx, scene.time);

  // traversées : un pointillé blanc, seulement sur l'eau
  ctx.fillStyle = "#fff";
  for (const link of th.seaLinks)
    for (const pts of linesOf(th, link)) {
      const [[ax, ay], [bx, by]] = pts;
      const len = Math.hypot(bx - ax, by - ay);
      for (let d = 0; d < len; d += 1.8) {
        const x = ax + ((bx - ax) * d) / len;
        const y = ay + ((by - ay) * d) / len;
        if (t.plotAt(x, y) < 0) ctx.fillRect(x, y, PX * 2, PX * 2);
      }
    }

  ctx.globalAlpha = 0.72 + 0.28 * Math.sin(scene.time * 4);
  for (const id of scene.attackable) t.outline(ctx, plotOf(th, id), GOLD, 2);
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
      column(ctx, [[[last.x, last.y], [order.at.x, order.at.y]]], "#ffffff", 1, scene.time);
    }
  }

  if (detail >= DETAIL_TROOPS)
    for (const r of [...th.regions].sort((a, b) => a.y - b.y)) {
      const owner = w ? w.owner[r.id] : null;
      const tone = w && owner ? toneOf(w, owner) : null;
      const cap = w ? capacityOf(w, r.id) : baseCapacity(r.id);
      const level = !tone ? 1 : cap < 78 ? 1 : cap < 100 ? 2 : 3;
      blit(ctx, building(level, tone, Math.floor(scene.time * 3)), r.x, r.y + 0.8, level === 3 ? 0.24 : 0.28);
      if (!w) continue;
      const mine = owner === w.player;
      // une région dont toutes les troupes se reposent est grisée : inutile d'essayer de la faire marcher
      const tired = mine && spareOf(w, r.id) < 1;
      const label = String(w.troops[r.id]);
      const width = Math.max(digitsWidth(label, 0.33 * size) + 1.6 * size, 5 * size);
      const y = r.y + 1;
      // un liseré clair autour du compte : ce peuple a un accord avec le joueur (vert pour un allié)
      const pact = owner && !mine ? bond(w, w.player, owner) : undefined;
      if (pact) plate(ctx, r.x - width / 2 - 0.55 * size, y - 0.55 * size, width + 1.1 * size, 4.7 * size, pact.kind === "ally" ? "#8fe36a" : "#ffffff", INK, 0.3 * size);
      plate(ctx, r.x - width / 2, y, width, (mine ? 4.4 : 3.6) * size, tired ? "#6d7690" : tone ? tone.dark : "#f6f1df", tone ? INK : "#6b6350", 0.3 * size);
      drawDigits(ctx, label, r.x, y + 1.8 * size, tone ? "#fff" : "#3d3a30", 0.33 * size);
      if (!mine) continue;
      // la jauge dit combien la région peut encore nourrir ; rouge, elle déborde et ses troupes fondent
      const inner = width - 1.2 * size;
      const full = w.troops[r.id] / cap;
      ctx.fillStyle = "rgba(0, 0, 0, 0.4)";
      ctx.fillRect(r.x - inner / 2, y + 3.3 * size, inner, 0.6 * size);
      ctx.fillStyle = full > 1 ? "#ff6b5c" : "#8fe36a";
      ctx.fillRect(r.x - inner / 2, y + 3.3 * size, inner * Math.min(1, full), 0.6 * size);
    }

  for (const p of scene.pulses) drawPulse(ctx, th, p, scene.time, size);
  if (scene.raid && w) {
    const tone = toneOf(w, scene.raid.attacker);
    for (const [from] of scene.raid.forces) column(ctx, linesOf(th, [from, scene.raid.target]), tone.fill, 1, scene.time, size);
    t.outline(ctx, plotOf(th, scene.raid.target), Math.floor(scene.time * 4) % 2 ? "#ff5a4a" : "#ffffff", 3);
  }
  const rise = (scene.time - scene.grown.start) / PULSE_TIME;
  if (rise >= 0 && rise < 1 && detail >= DETAIL_TROOPS) {
    ctx.globalAlpha = Math.min(1, (1 - rise) * 2.5);
    for (const [id, n] of scene.grown.list) drawDigits(ctx, n > 0 ? `+${n}` : String(n), REGIONS[id].x, REGIONS[id].y - 3 - 4 * rise, n > 0 ? "#b6ff8a" : "#ff8a7a", 0.38 * size, INK);
    ctx.globalAlpha = 1;
  }

  // les noms passent au-dessus de tout le reste
  for (const r of th.regions) {
    const chosen = r.id === scene.selected || r.id === order?.to;
    if (!chosen && detail < DETAIL_NAMES) continue;
    if (order?.text && r.id === order.to) continue;
    const font = Math.min(2.6, Math.max(1.5, 12 / detail));
    ctx.font = `700 ${font}px ${FONT_BODY}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = font * 0.4;
    ctx.strokeStyle = "#fff";
    ctx.strokeText(regionName(r.id), r.x, r.y - 5);
    ctx.fillStyle = INK;
    ctx.fillText(regionName(r.id), r.x, r.y - 5);
  }
  if (order?.to && order.text) tag(ctx, order.text, REGIONS[order.to].x, REGIONS[order.to].y - 6.5, size * 1.2, "#ffffff", w?.owner[order.to] === w?.player ? "#2f8558" : order.good ? "#c67a00" : "#b3261e");
  if (scene.lesson) {
    const [a, b] = scene.lesson.map((id) => REGIONS[id]);
    const k = (scene.time % 2.4) / 2.4;
    const f = Math.min(1, Math.max(0, (k - 0.2) / 0.5));
    blit(ctx, hand(), a.x + (b.x - a.x) * f + 1.6, a.y + (b.y - a.y) * f + (k > 0.12 && k < 0.8 ? 7 : 8), 3.2 / detail);
  }
  ctx.restore();
  drawGulls(ctx, view, px, scene.time);
}
