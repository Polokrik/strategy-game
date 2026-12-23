import { digitsWidth, drawDigits } from "../digits";
import { type View, plate } from "../render";
import { drawGulls, drawSea } from "../sea";
import { type DecorKind, blit, building } from "../sprites";
import { Terrain } from "../terrain";
import { FACTION, FONT_BODY, GOLD, INK, OWNER, type Tone, UNCLAIMED } from "../theme";
import { baseCapacity, capacityOf } from "./rules";
import { REGIONS, type Raid, type RegionId, type SocietyId, THEATRE, type WorldState, regionName, regionsOf } from "./state";

/** Marge autour du théâtre, en unités monde. */
export const WORLD_MARGIN = 4;
export const WORLD_SIZE = { w: THEATRE.width + 2 * WORLD_MARGIN, h: THEATRE.height + 2 * WORLD_MARGIN };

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

let land: Terrain | null = null;
const terrain = (): Terrain =>
  (land ??= new Terrain(
    THEATRE.regions.map((r) => [r.shape]),
    {
      w: THEATRE.width,
      h: THEATRE.height,
      res: RES,
      pad: 7,
      warp: 1.3, // les limites de régions sont une abstraction : on les adoucit
      seed: 8,
      keepClear: THEATRE.regions.map((r) => ({ x: r.x, y: r.y - 0.4, w: 3, h: 5 })),
      decor: (i) => ({ kinds: RELIEF[THEATRE.regions[i].id] ?? ["oak", "oak", "pine", "bush"], count: 2 + Math.round(THEATRE.regions[i].area / 55) }),
    },
  ));
const plotOf = new Map(THEATRE.regions.map((r, i) => [r.id, i]));

const RIVAL_TONES: Tone[] = [OWNER[2], OWNER[3], OWNER[4], FACTION.empire, FACTION.toulouse, FACTION.champagne];

/** Couleur d'une société : le joueur est toujours bleu ; les autres gardent la couleur de leur rang de départ. */
export function toneOf(w: WorldState, s: SocietyId | null): Tone {
  if (s === null) return UNCLAIMED;
  if (s === w.player) return OWNER[1];
  return RIVAL_TONES[Math.max(0, w.rivals.indexOf(s)) % RIVAL_TONES.length];
}

/** Une attaque du dernier tour, montrée un instant : une flèche, puis son verdict. */
export interface WorldPulse {
  from: SocietyId;
  to: RegionId;
  won: boolean;
  tone: Tone;
  start: number;
}

export interface WorldScene {
  selected: RegionId | null;
  /** régions que le joueur peut attaquer ce tour */
  attackable: readonly RegionId[];
  /** l'attaque contre le joueur qui attend sa réponse */
  raid: Raid | null;
  pulses: readonly WorldPulse[];
  /** grossissement courant : les noms n'apparaissent qu'à partir d'un certain zoom */
  zoom: number;
  time: number;
}

/** Région sous le point (coordonnées du théâtre), ou null en mer. */
export function regionAt(x: number, y: number): RegionId | null {
  const hit = terrain().plotAt(x, y);
  return hit >= 0 ? THEATRE.regions[hit].id : null;
}

/** Région d'une société la plus proche de la cible : d'où part la flèche. */
function nearestOf(w: WorldState, s: SocietyId, to: RegionId): RegionId | null {
  const d = (id: RegionId) => Math.hypot(REGIONS[id].x - REGIONS[to].x, REGIONS[id].y - REGIONS[to].y);
  return regionsOf(w, s).filter((id) => id !== to).sort((a, b) => d(a) - d(b))[0] ?? null;
}

/** Colonne de carrés aux couleurs d'un camp, de `from` vers `to`, jusqu'à la part `progress`. */
function march(ctx: CanvasRenderingContext2D, from: RegionId, to: RegionId, tone: Tone, progress: number, time: number): void {
  const A = REGIONS[from];
  const B = REGIONS[to];
  const len = Math.hypot(B.x - A.x, B.y - A.y);
  const end = len * progress;
  for (let d = (time * 5) % 1.8; d < end; d += 1.8) {
    const x = A.x + ((B.x - A.x) * d) / len;
    const y = A.y - 1.5 + ((B.y - A.y) * d) / len;
    ctx.fillStyle = INK;
    ctx.fillRect(x - 0.65, y - 0.65, 1.3, 1.3);
    ctx.fillStyle = tone.fill;
    ctx.fillRect(x - 0.35, y - 0.35, 0.7, 0.7);
  }
}

function drawPulse(ctx: CanvasRenderingContext2D, w: WorldState | null, p: WorldPulse, time: number): void {
  if (!w) return;
  const k = (time - p.start) / 1.6;
  const from = nearestOf(w, p.from, p.to);
  ctx.globalAlpha = k > 0.75 ? (1 - k) * 4 : 1;
  if (from) march(ctx, from, p.to, p.tone, Math.min(1, k / 0.45), time);
  if (k > 0.45) {
    const r = REGIONS[p.to];
    const pop = Math.min(1, (k - 0.45) / 0.1);
    plate(ctx, r.x - 2.6 * pop, r.y - 7.5 - 2.6 * pop, 5.2 * pop, 5.2 * pop, p.won ? p.tone.fill : "#ffffff", INK, 0.33);
    drawDigits(ctx, p.won ? "!" : "x", r.x, r.y - 7.5, p.won ? "#ffffff" : "#b3261e", 0.36 * pop, p.won ? INK : null);
  }
  ctx.globalAlpha = 1;
}

export function drawWorld(ctx: CanvasRenderingContext2D, view: View, w: WorldState | null, scene: WorldScene): void {
  const px = view.scale * PX;
  drawSea(ctx, view, px, scene.time);
  ctx.save();
  ctx.translate(view.offX, view.offY);
  ctx.scale(view.scale, view.scale);
  ctx.translate(WORLD_MARGIN, WORLD_MARGIN);
  ctx.lineJoin = "round";

  const t = terrain();
  t.update(
    THEATRE.regions.map((r) => (w ? w.owner[r.id] : null) ?? "-"),
    (o) => (w && o !== "-" ? toneOf(w, o as SocietyId) : UNCLAIMED),
    scene.time,
  );
  t.draw(ctx, scene.time);

  for (const [a, b] of THEATRE.seaLinks) {
    const A = REGIONS[a];
    const B = REGIONS[b];
    const len = Math.hypot(B.x - A.x, B.y - A.y);
    ctx.fillStyle = "#fff";
    for (let d = 0; d < len; d += 1.8) {
      const x = A.x + ((B.x - A.x) * d) / len;
      const y = A.y + ((B.y - A.y) * d) / len;
      if (t.plotAt(x, y) < 0) ctx.fillRect(x, y, PX * 2, PX * 2);
    }
  }

  ctx.globalAlpha = 0.72 + 0.28 * Math.sin(scene.time * 4);
  for (const id of scene.attackable) t.outline(ctx, plotOf.get(id)!, GOLD, 2);
  ctx.globalAlpha = 1;
  if (scene.selected) t.outline(ctx, plotOf.get(scene.selected)!, "#ffffff", 3);

  for (const r of [...THEATRE.regions].sort((a, b) => a.y - b.y)) {
    const owner = w ? w.owner[r.id] : null;
    const tone = w && owner ? toneOf(w, owner) : null;
    const cap = w ? capacityOf(w, r.id) : baseCapacity(r.id);
    const level = !tone ? 1 : cap < 78 ? 1 : cap < 100 ? 2 : 3;
    blit(ctx, building(level, tone, Math.floor(scene.time * 3)), r.x, r.y + 0.8, level === 3 ? 0.24 : 0.28);
    if (!w) continue;
    const label = String(w.troops[r.id]);
    const width = digitsWidth(label, 0.33) + 1.6;
    plate(ctx, r.x - width / 2, r.y + 1, width, 3.6, tone ? tone.dark : "#f6f1df", tone ? INK : "#6b6350", 0.3);
    drawDigits(ctx, label, r.x, r.y + 2.8, tone ? "#fff" : "#3d3a30", 0.33);
  }
  for (const p of scene.pulses) drawPulse(ctx, w, p, scene.time);
  if (scene.raid && w) {
    const from = nearestOf(w, scene.raid.attacker, scene.raid.target);
    if (from) march(ctx, from, scene.raid.target, toneOf(w, scene.raid.attacker), 1, scene.time);
    t.outline(ctx, plotOf.get(scene.raid.target)!, Math.floor(scene.time * 4) % 2 ? "#ff5a4a" : "#ffffff", 3);
  }
  // les noms passent au-dessus de tout le reste
  for (const r of THEATRE.regions) {
    if (scene.zoom >= 1.5 || r.id === scene.selected) {
      ctx.font = `700 ${scene.zoom >= 1.5 ? 1.7 : 2.3}px ${FONT_BODY}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineWidth = 0.7;
      ctx.strokeStyle = "#fff";
      ctx.strokeText(regionName(r.id), r.x, r.y - 4.4);
      ctx.fillStyle = INK;
      ctx.fillText(regionName(r.id), r.x, r.y - 4.4);
    }
  }
  ctx.restore();
  drawGulls(ctx, view, px, scene.time);
}
