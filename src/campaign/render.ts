import type { View } from "../render";
import { drawGulls, drawSea } from "../sea";
import { type DecorKind, blit, building } from "../sprites";
import { Terrain } from "../terrain";
import { FACTION, FONT_BODY, GOLD, INK } from "../theme";
import type { CampaignState, Threat, TurnEvent } from "./campaign";
import { type FactionId, MAP, PROVINCES, type ProvinceId } from "./france";
import { provinceName } from "./names";

/** Marge autour de la carte, en unités monde (la Corse touche le bord droit). */
export const CAMPAIGN_MARGIN = 4;
export const CAMPAIGN_WORLD = { w: MAP.width + 2 * CAMPAIGN_MARGIN, h: MAP.height + 2 * CAMPAIGN_MARGIN };

/** Pixels d'art par unité : plus fin qu'en bataille, car les provinces sont petites. */
const RES = 3;
const PX = 1 / RES;

/** Le relief de chaque province, à grands traits ; ailleurs, des bois. */
const RELIEF: Record<string, readonly DecorKind[]> = {
  savoie: ["peak", "peak", "pine"],
  dauphine: ["peak", "pine", "peak"],
  provence: ["hill", "bush", "peak", "bush"],
  auvergne: ["hill", "peak", "hill", "pine"],
  "franche-comte": ["hill", "pine", "pine"],
  alsace: ["pine", "hill"],
  lorraine: ["pine", "oak", "hill"],
  gascogne: ["pine", "pine", "peak"],
  languedoc: ["bush", "hill", "bush", "peak"],
  corse: ["peak", "pine"],
  bretagne: ["stones", "bush", "oak"],
  limousin: ["hill", "oak", "oak"],
};

let land: Terrain | null = null;
const terrain = (): Terrain =>
  (land ??= new Terrain(
    MAP.provinces.map((p) => p.shapes),
    {
      w: MAP.width,
      h: MAP.height,
      res: RES,
      pad: 7,
      seed: 12,
      keepClear: MAP.provinces.map((p) => ({ x: p.x, y: p.y, w: 5.5, h: 2.6 })),
      decor: (i) => ({ kinds: RELIEF[MAP.provinces[i].id] ?? ["oak", "oak", "pine", "bush"], count: 1 + Math.round(MAP.provinces[i].area / 70) }),
    },
  ));
const plotOf = new Map(MAP.provinces.map((p, i) => [p.id, i]));

/** Province sous le point (coordonnées de la carte, sans marge) ; à défaut, la plus proche si le toucher est tout près. */
export function provinceAt(x: number, y: number): ProvinceId | null {
  const hit = terrain().plotAt(x, y);
  if (hit >= 0) return MAP.provinces[hit].id;
  let best: ProvinceId | null = null;
  let bestD = 4;
  for (const p of MAP.provinces) {
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < bestD) (best = p.id), (bestD = d);
  }
  return best;
}

function star(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 ? r * 0.45 : r;
    const a = -Math.PI / 2 + (i / 10) * Math.PI * 2;
    ctx.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad);
  }
  ctx.closePath();
  ctx.fillStyle = GOLD;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.5;
  ctx.lineJoin = "round";
  ctx.stroke();
}

/** Césures choisies à la main quand la coupe au premier trait d'union ne tient pas. */
const LABEL_BREAKS: Record<string, string[]> = { "Île-de-France": ["Île-de-", "France"] };

/** Les noms composés se coupent au trait d'union pour tenir dans les petites provinces. */
const labelLines = (name: string): string[] =>
  LABEL_BREAKS[name] ?? (name.length > 9 && name.includes("-") ? name.replace("-", "-\n").split("\n") : [name]);

/* ---------- flèches d'attaque ---------- */

type Pt = [number, number];

/** Point de la courbe d'une attaque (arc léger, pour que deux sens opposés ne se superposent pas). */
function arcPoint(a: Pt, b: Pt, t: number): Pt {
  const mx = (a[0] + b[0]) / 2;
  const my = (a[1] + b[1]) / 2;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const cx = mx - dy * 0.16;
  const cy = my + dx * 0.16;
  const u = 1 - t;
  return [u * u * a[0] + 2 * u * t * cx + t * t * b[0], u * u * a[1] + 2 * u * t * cy + t * t * b[1]];
}

const anchor = (id: ProvinceId): Pt => [PROVINCES[id].x, PROVINCES[id].y];

/** Flèche d'`from` vers `to`, tracée jusqu'à la part `progress` (0 à 1), avec sa pointe. */
function arrow(ctx: CanvasRenderingContext2D, from: ProvinceId, to: ProvinceId, color: string, width: number, progress = 1, dash = 0): void {
  const a = anchor(from);
  const b = anchor(to);
  const steps = 24;
  const last = Math.max(1, Math.round(steps * progress));
  const trace = () => {
    ctx.beginPath();
    for (let i = 0; i <= last; i++) {
      const [x, y] = arcPoint(a, b, i / steps);
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
  };
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.setLineDash(dash ? [2.2, 1.8] : []);
  ctx.lineDashOffset = -dash;
  ctx.strokeStyle = INK;
  ctx.lineWidth = width + 1.2;
  trace();
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  trace();
  ctx.stroke();
  ctx.setLineDash([]);
  // pointe
  const [hx, hy] = arcPoint(a, b, last / steps);
  const [px, py] = arcPoint(a, b, Math.max(0, last - 1) / steps);
  const ang = Math.atan2(hy - py, hx - px);
  const s = 2.4 + width;
  ctx.beginPath();
  ctx.moveTo(hx + Math.cos(ang) * 0.6, hy + Math.sin(ang) * 0.6);
  ctx.lineTo(hx - Math.cos(ang) * s + Math.sin(ang) * s * 0.6, hy - Math.sin(ang) * s - Math.cos(ang) * s * 0.6);
  ctx.lineTo(hx - Math.cos(ang) * s - Math.sin(ang) * s * 0.6, hy - Math.sin(ang) * s + Math.cos(ang) * s * 0.6);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.6;
  ctx.stroke();
}

/** Pastille d'alerte sur une province de la Couronne qui sera attaquée. */
function warning(ctx: CanvasRenderingContext2D, id: ProvinceId, time: number): void {
  const [ax, ay] = anchor(id);
  const x = ax + 6.5; // à droite du nom, pour ne pas masquer les provinces voisines
  const y = ay + 1.5;
  const r = 2.5 + 0.3 * Math.sin(time * 6);
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + r * 1.15, y + r * 0.8);
  ctx.lineTo(x - r * 1.15, y + r * 0.8);
  ctx.closePath();
  ctx.fillStyle = "#e5483c";
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.7;
  ctx.lineJoin = "round";
  ctx.stroke();
  ctx.fillStyle = "#fff";
  ctx.font = `700 ${r * 1.5}px ${FONT_BODY}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("!", x, y + r * 0.25);
}

/**
 * Résultat d'une attaque : coche si la province change de main, croix si l'attaque est repoussée. La couleur est celle du
 * point de vue du joueur : vert quand c'est bon pour la Couronne, rouge quand c'est mauvais, ambre entre deux autres camps.
 */
function verdict(ctx: CanvasRenderingContext2D, id: ProvinceId, won: boolean, tone: "good" | "bad" | "neutral", pop: number): void {
  const [x, y] = anchor(id);
  const r = 4.4 * pop;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = tone === "good" ? "#3fb248" : tone === "bad" ? "#e5483c" : "#f5a91a";
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.8;
  ctx.stroke();
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 1.2;
  ctx.lineCap = "round";
  ctx.beginPath();
  if (won) {
    ctx.moveTo(x - r * 0.45, y);
    ctx.lineTo(x - r * 0.1, y + r * 0.4);
    ctx.lineTo(x + r * 0.5, y - r * 0.35);
  } else {
    ctx.moveTo(x - r * 0.38, y - r * 0.38);
    ctx.lineTo(x + r * 0.38, y + r * 0.38);
    ctx.moveTo(x + r * 0.38, y - r * 0.38);
    ctx.lineTo(x - r * 0.38, y + r * 0.38);
  }
  ctx.stroke();
}

/** Ce que la carte affiche en plus de l'état de la campagne. */
export interface CampaignScene {
  /** propriétaires affichés, si différents de ceux de la campagne (animation de fin de tour) */
  ownerView?: Readonly<Record<ProvinceId, FactionId>>;
  selected: ProvinceId | null;
  attackable: readonly ProvinceId[];
  goal: readonly ProvinceId[];
  /** attaques annoncées, dessinées en flèches (rien pendant l'animation de fin de tour) */
  threats: readonly Threat[];
  /** l'attaque en cours d'animation : `t` de 0 à 1 (la flèche avance puis le verdict apparaît) */
  anim: { event: TurnEvent; t: number } | null;
  time: number;
}

export function drawCampaign(ctx: CanvasRenderingContext2D, view: View, c: CampaignState, scene: CampaignScene): void {
  const owner = scene.ownerView ?? c.owner;
  const px = view.scale * PX;
  drawSea(ctx, view, px, scene.time);
  ctx.save();
  ctx.translate(view.offX, view.offY);
  ctx.scale(view.scale, view.scale);
  ctx.translate(CAMPAIGN_MARGIN, CAMPAIGN_MARGIN);
  ctx.lineJoin = "round";

  const t = terrain();
  t.update(
    MAP.provinces.map((p) => owner[p.id]),
    (f) => FACTION[f] ?? FACTION.neutral,
    scene.time,
    // la vague de conquête part de la province d'où vient l'attaque
    () => (scene.anim ? [PROVINCES[scene.anim.event.from].x, PROVINCES[scene.anim.event.from].y] : null),
  );
  t.draw(ctx, scene.time);

  // liaisons maritimes : un pointillé de bouées
  for (const [a, b] of MAP.seaLinks) {
    const A = PROVINCES[a];
    const B = PROVINCES[b];
    const len = Math.hypot(B.x - A.x, B.y - A.y);
    ctx.fillStyle = "#fff";
    for (let d = 0; d < len; d += 1.8) {
      const x = A.x + ((B.x - A.x) * d) / len;
      const y = A.y + ((B.y - A.y) * d) / len;
      if (t.plotAt(x, y) < 0) ctx.fillRect(x, y, PX * 2, PX * 2);
    }
  }

  // provinces attaquables : liseré doré qui respire
  if (c.status === "playing" && !scene.anim) {
    ctx.globalAlpha = 0.72 + 0.28 * Math.sin(scene.time * 4);
    for (const id of scene.attackable) t.outline(ctx, plotOf.get(id)!, GOLD, 2);
    ctx.globalAlpha = 1;
  }
  if (scene.selected) t.outline(ctx, plotOf.get(scene.selected)!, "#ffffff", 3);

  // noms, forteresses, étoile des provinces de l'objectif
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const goalSet = new Set(scene.goal);
  for (const p of MAP.provinces) {
    const lines = labelLines(provinceName(p.id));
    ctx.font = `700 2.5px ${FONT_BODY}`;
    lines.forEach((line, i) => {
      const y = p.y + (i - (lines.length - 1) / 2) * 2.7;
      ctx.lineWidth = 0.9;
      ctx.strokeStyle = "rgba(255,255,255,0.9)";
      ctx.strokeText(line, p.x, y);
      ctx.fillStyle = INK;
      ctx.fillText(line, p.x, y);
    });
    const level = c.fort[p.id] ?? 0;
    if (level > 0) blit(ctx, building(level as 1 | 2 | 3, FACTION[owner[p.id]] ?? FACTION.neutral, Math.floor(scene.time * 3)), p.x, p.y + (lines.length / 2) * 2.7 + 6.6, level === 3 ? 0.2 : 0.25);
    if (goalSet.has(p.id)) star(ctx, p.x, p.y - 2.7 * (lines.length / 2) - 2, 1.9);
  }

  // attaques annoncées : flèches de la couleur de l'attaquant, alerte sur les provinces de la Couronne visées
  if (!scene.anim) {
    for (const t of scene.threats) {
      const aimedAtCrown = owner[t.target] === "crown";
      const tone = FACTION[t.attacker] ?? FACTION.neutral;
      arrow(ctx, t.from, t.target, tone.dark, aimedAtCrown ? 1.5 : 0.9, 1, scene.time * 7);
    }
    for (const t of scene.threats) if (owner[t.target] === "crown") warning(ctx, t.target, scene.time);
  } else {
    const { event, t } = scene.anim;
    const tone = FACTION[event.attacker] ?? FACTION.neutral;
    arrow(ctx, event.from, event.target, tone.dark, 1.9, Math.min(1, t / 0.55));
    const good = (event.attacker === "crown" && event.won) || (event.defender === "crown" && !event.won);
    const bad = (event.defender === "crown" && event.won) || (event.attacker === "crown" && !event.won);
    if (t > 0.55) verdict(ctx, event.target, event.won, good ? "good" : bad ? "bad" : "neutral", Math.min(1, (t - 0.55) / 0.15));
  }
  ctx.restore();
  drawGulls(ctx, view, px, scene.time);
}
