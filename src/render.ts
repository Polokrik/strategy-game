import type { Role } from "./engine/auto";
import { type Base, type GameState, NEUTRAL, PLAYER, type Point, type Squad } from "./engine/types";
import { digitsWidth, drawDigits } from "./digits";
import type { Fx } from "./fx";
import { drawGulls, drawSea } from "./sea";
import { PX, banner, blit, building, cannon, hand, engine, footman, minion, mount, rider, shield } from "./sprites";
import { Terrain } from "./terrain";
import { GOLD, INK, OWNER, type Tone } from "./theme";

export interface View {
  /** taille du canvas en pixels */
  w: number;
  h: number;
  scale: number;
  offX: number;
  offY: number;
}

/** Densité d'écran retenue : au-delà de 2, le pixel art n'y gagne rien et le téléphone chauffe. */
export const pixelRatio = (): number => Math.min(2, window.devicePixelRatio || 1);

/** Aperçu pendant le glisser : d'où partent les troupes, où elles vont, et ce que ça donnera. */
export interface Preview {
  sources: Base[];
  /** routes trouvées, une par source qui peut atteindre la cible */
  routes: Point[][];
  /** territoire visé, ou null tant que le doigt est en mer ou sur la source */
  to: Base | null;
  x: number;
  y: number;
  /** troupes qui partiront */
  sent: number;
  /** leur force à l'arrivée, bonus compris */
  force: number;
}

const tone = (owner: number): Tone => OWNER[owner] ?? OWNER[NEUTRAL];

/** Palier d'un territoire selon sa capacité : 1 hameau, 2 bourg, 3 château. */
export const tier = (b: Base): 1 | 2 | 3 => (b.capacity >= 60 ? 3 : b.capacity >= 45 ? 2 : 1);

/** Le terrain d'une bataille est calculé une fois, et refait si l'écran tourne. */
const terrains = new WeakMap<GameState, { wide: boolean; terrain: Terrain }>();
function terrainOf(s: GameState): Terrain {
  const wide = s.size.w > s.size.h;
  let t = terrains.get(s);
  if (!t || t.wide !== wide) {
    const terrain = new Terrain(
      s.shapes.map((poly) => [poly]),
      {
        w: s.size.w,
        h: s.size.h,
        res: 1 / PX,
        warp: 3.4,
        seed: s.bases.reduce((n, b) => n + Math.round(b.capacity * 7 + b.id), 3),
        keepClear: s.bases.map((b) => ({ x: b.x, y: b.y, w: 8.5, h: 12.5 })),
      },
    );
    t = { wide, terrain };
    terrains.set(s, t);
  }
  return t.terrain;
}

/**
 * Cadrage d'une bataille : l'étendue de ses terres, plus de quoi voir dépasser les châteaux et les étiquettes. Une petite
 * carte ne grossit pas au-delà du raisonnable.
 */
export function frameOf(s: GameState): { w: number; h: number; ox: number; oy: number } {
  const xs = s.shapes.flatMap((p) => p.map(([x]) => x));
  const ys = s.shapes.flatMap((p) => p.map(([, y]) => y));
  const [x0, x1, y0, y1] = [Math.min(...xs) - 4, Math.max(...xs) + 4, Math.min(...ys) - 9, Math.max(...ys) + 6];
  const w = Math.max(84, x1 - x0);
  const h = Math.max(84, y1 - y0);
  return { w, h, ox: w / 2 - (x0 + x1) / 2, oy: h / 2 - (y0 + y1) / 2 };
}

/** Fond de mer seul, pour les écrans sans carte. */
export function drawBackdrop(ctx: CanvasRenderingContext2D, view: View, time: number): void {
  drawSea(ctx, view, view.scale * PX, time);
  drawGulls(ctx, view, view.scale * PX, time);
}

/** Traversées maritimes : un pointillé de bouées. */
function drawSeaLinks(ctx: CanvasRenderingContext2D, s: GameState, terrain: Terrain): void {
  for (const [a, b] of s.seaLinks) {
    const A = s.bases[a];
    const B = s.bases[b];
    const len = Math.hypot(B.x - A.x, B.y - A.y);
    for (let d = 0; d < len; d += 3) {
      const x = A.x + ((B.x - A.x) * d) / len;
      const y = A.y + ((B.y - A.y) * d) / len;
      if (terrain.plotAt(x, y) >= 0) continue;
      ctx.fillStyle = "#1b4f70";
      ctx.fillRect(x - PX, y - PX / 2, PX * 3, PX * 2);
      ctx.fillStyle = "#fff";
      ctx.fillRect(x - PX, y - PX, PX * 3, PX * 2);
    }
  }
}

/* ---------- cartouches ---------- */

/** Cartouche à coins crénelés, dans la grille de pixels. */
export function plate(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill: string, edge: string, px = PX): void {
  ctx.fillStyle = edge;
  ctx.fillRect(x + px, y, w - 2 * px, h);
  ctx.fillRect(x, y + px, w, h - 2 * px);
  ctx.fillStyle = fill;
  ctx.fillRect(x + px, y + px, w - 2 * px, h - 2 * px);
}

/** Cartouche de la garnison : les pastilles se collent à ses côtés, pour ne pas couvrir les chiffres des voisins. */
const DIGIT = 0.7;
function garrisonBox(b: Base): { x: number; y: number; w: number; h: number } {
  const w = Math.max(9, Math.ceil(digitsWidth(String(Math.floor(b.troops)), DIGIT) / PX) * PX + 4);
  return { x: Math.round((b.x - w / 2) / PX) * PX, y: b.y + 3.5, w, h: b.owner === NEUTRAL ? 7.5 : 9 };
}

/** Garnison d'un territoire : son effectif, et une jauge qui devient dorée quand il est plein (il ne produit plus). */
function drawGarrison(ctx: CanvasRenderingContext2D, b: Base): void {
  const t = tone(b.owner);
  const neutral = b.owner === NEUTRAL;
  const label = String(Math.floor(b.troops));
  const { x, y, w, h } = garrisonBox(b);
  plate(ctx, x, y, w, h, neutral ? "#f6f1df" : t.dark, neutral ? "#4b5a3c" : INK);
  if (!neutral) {
    const full = b.troops >= b.capacity - 0.5;
    const inner = w - 2;
    ctx.fillStyle = "rgba(0,0,0,0.45)";
    ctx.fillRect(x + 1, y + h - 1.75, inner, 1);
    ctx.fillStyle = full ? GOLD : t.fill;
    ctx.fillRect(x + 1, y + h - 1.75, Math.round((inner * Math.min(1, b.troops / b.capacity)) / PX) * PX, 1);
  }
  drawDigits(ctx, label, b.x, y + 3.75, neutral ? "#39422f" : "#ffffff", DIGIT);
}

/** Territoire du joueur en mode auto. */
export interface AutoMark {
  id: number;
  /** null : pastille vide, à toucher pour le cocher */
  role: Role | null;
  /** faux : un renfort arrivé au front, qui n'a plus rien à faire (gris) */
  active: boolean;
}

/** Une épée levée, en pixels de badge : le territoire attaque de lui-même. */
const SWORD = ["........##", ".......###", "......###.", ".....###..", "#...###...", "##.###....", ".####.....", "..###.....", ".##.##....", "##...#...."];
/** Pastille à droite du compte : « + » s'il est libre, « » » s'il renforce le front (gris quand il y est), une épée s'il attaque. */
function drawAutoBadge(ctx: CanvasRenderingContext2D, b: Base, m: AutoMark): void {
  const box = garrisonBox(b);
  const x = box.x + box.w - PX;
  const y = Math.round((box.y + 1) / PX) * PX;
  plate(ctx, x, y, 7, 7, !m.role ? "rgba(255,255,255,0.9)" : !m.active ? "#9aa0b4" : m.role === "assault" ? "#e07a1f" : "#3fb248", INK);
  ctx.fillStyle = m.role ? "#fff" : INK;
  if (m.role === "assault") {
    SWORD.forEach((row, j) => [...row].forEach((c, i) => c === "#" && ctx.fillRect(x + 1 + i * PX, y + 1 + j * PX, PX, PX)));
    return;
  }
  if (!m.role) {
    ctx.fillRect(x + 1.5, y + 3, 4, 1);
    ctx.fillRect(x + 3, y + 1.5, 1, 4);
    return;
  }
  for (const dx of [0, 2])
    for (let i = 0; i < 4; i++) {
      ctx.fillRect(x + 1.5 + dx + i * 0.5, y + 1.5 + i * 0.5, 1, 0.5);
      ctx.fillRect(x + 1.5 + dx + i * 0.5, y + 5 - i * 0.5, 1, 0.5);
    }
}

/* ---------- bâtiments et troupes, triés du fond vers l'avant ---------- */

/** Chemin déjà parcouru par chaque troupe, pour que la file suive ses pas dans les virages. */
const trails = new WeakMap<Squad, { wide: number; pts: Point[] }>();
function trailOf(q: Squad, wide: number): Point[] {
  let t = trails.get(q);
  if (!t || t.wide !== wide) trails.set(q, (t = { wide, pts: [[q.x, q.y]] }));
  const last = t.pts[t.pts.length - 1];
  if (Math.hypot(q.x - last[0], q.y - last[1]) > 0.4) {
    t.pts.push([q.x, q.y]);
    if (t.pts.length > 120) t.pts.shift();
  }
  return t.pts;
}

/** Point du chemin à `back` unités derrière la tête, avec la direction de marche ; null si la troupe n'en est pas encore là. */
function along(pts: Point[], back: number): { x: number; y: number; dx: number; dy: number } | null {
  let left = back;
  for (let i = pts.length - 1; i > 0; i--) {
    const [bx, by] = pts[i];
    const [ax, ay] = pts[i - 1];
    const d = Math.hypot(bx - ax, by - ay);
    if (d >= left) {
      const f = left / d;
      return { x: bx + (ax - bx) * f, y: by + (ay - by) * f, dx: (bx - ax) / d, dy: (by - ay) / d };
    }
    left -= d;
  }
  return null;
}

interface Actor {
  y: number;
  draw: () => void;
}

function shadow(ctx: CanvasRenderingContext2D, x: number, y: number, w: number): void {
  ctx.fillStyle = "rgba(30,34,52,0.28)";
  const l = Math.round((x - w / 2) / PX) * PX;
  const t = Math.round(y / PX) * PX;
  ctx.fillRect(l + PX, t - PX, w - 2 * PX, 3 * PX);
  ctx.fillRect(l, t, w, PX);
}

function actorsOf(ctx: CanvasRenderingContext2D, s: GameState, fx: Fx, time: number): Actor[] {
  const out: Actor[] = [];
  for (const b of s.bases) {
    out.push({
      y: b.y + 2,
      draw: () => {
        const t = b.owner === NEUTRAL ? null : tone(b.owner);
        const img = building(tier(b), t, Math.floor(time * 3 + b.id));
        const [sx, sy] = fx.squash(b.id);
        const foot = b.y + 3;
        shadow(ctx, b.x, foot, img.width * PX * 0.96);
        ctx.save();
        ctx.translate(b.x, foot);
        ctx.scale(sx, sy);
        blit(ctx, img, 0, 0);
        ctx.restore();
        if (t && (s.defenseMul[b.owner] ?? 1) > 1) blit(ctx, shield(t), b.x - img.width * PX * 0.5, foot + 1);
        // fumée des foyers : le territoire vit, et produit
        if (t && b.troops < b.capacity)
          for (let k = 0; k < 2; k++) {
            const p = (time * 0.45 + k / 2 + b.id * 0.37) % 1;
            ctx.globalAlpha = 0.55 * (1 - p);
            ctx.fillStyle = "#fff";
            const size = PX * (p < 0.35 ? 1 : 2);
            ctx.fillRect(Math.round((b.x + img.width * PX * 0.3 + Math.sin(p * 5 + b.id) * 0.8) / PX) * PX, Math.round((foot - img.height * PX * 0.72 - p * 6) / PX) * PX, size, size);
            ctx.globalAlpha = 1;
          }
      },
    });
  }
  for (const q of s.squads) {
    const t = tone(q.owner);
    const kit = s.kits?.[q.owner];
    const mounted = !kit && (s.speedMul[q.owner] ?? 1) > 1 && q.owner === PLAYER;
    const n = Math.min(mounted ? 7 : 10, Math.max(1, Math.ceil(q.count / (mounted ? 4 : 3))));
    const trail = trailOf(q, s.size.w);
    const next = s.bases[q.path[0]];
    const len = Math.hypot(next.x - q.x, next.y - q.y) || 1;
    const head = { x: q.x, y: q.y, dx: (next.x - q.x) / len, dy: (next.y - q.y) / len };
    for (let i = 0; i < n; i++) {
      const at = i === 0 ? head : along(trail, i * (mounted ? 4.4 : 2.9));
      if (!at) break; // la file sort du bâtiment un par un
      const side = (i % 2 ? 1 : -1) * (n > 1 ? 1.4 : 0);
      const x = at.x - at.dy * side;
      const y = at.y + at.dx * side + 2.5;
      const frame = Math.floor(time * (mounted ? 9 : 8) + i * 1.3);
      // au Monde, la colonne mêle les unités du peuple : un monté tous les quatre, ses fantassins autour
      const rides = mounted || (kit !== undefined && i % 4 === 2);
      const img = kit ? (rides ? mount(t, frame, kit.horse) : footman(t, frame, kit.foot)) : mounted ? rider(t, frame) : minion(t, frame);
      out.push({
        y,
        draw: () => {
          shadow(ctx, x, y - PX, rides ? 6 : 4);
          blit(ctx, img, x, y - (frame % 2 ? PX : 0), PX, at.dx < -0.05);
        },
      });
    }
    out.push({ y: q.y + 2.4, draw: () => blit(ctx, banner(t, Math.floor(time * 6)), q.x + 2.5, q.y + 1.5) });
    if (kit) {
      // une arme de tir ou de siège accompagne les vraies armées, pas les petits renforts
      if (n >= 3) out.push({ y: q.y + head.dy * 5 + 2.6, draw: () => blit(ctx, engine(t, Math.floor(time * 8), kit.siege), q.x + head.dx * 5.5, q.y + head.dy * 5.5 + 2.6, PX, head.dx < 0) });
    } else if ((s.attackMul[q.owner] ?? 1) > 1)
      out.push({ y: q.y + head.dy * 5 + 2.6, draw: () => blit(ctx, cannon(t), q.x + head.dx * 5.5, q.y + head.dy * 5.5 + 2.6, PX, head.dx < 0) });
  }
  return out.sort((a, b) => a.y - b.y);
}

function drawSquadCounts(ctx: CanvasRenderingContext2D, s: GameState): void {
  for (const q of s.squads) drawDigits(ctx, String(q.count), q.x, q.y - 8, "#ffffff", 0.6, tone(q.owner).dark);
}

/** Alerte sur les territoires du joueur vers lesquels marche plus fort qu'eux. */
function drawAlerts(ctx: CanvasRenderingContext2D, s: GameState, time: number): void {
  const incoming = new Map<number, number>();
  for (const q of s.squads) {
    const to = s.bases[q.path[q.path.length - 1]];
    if (q.owner !== PLAYER && to.owner === PLAYER) incoming.set(to.id, (incoming.get(to.id) ?? 0) + (q.count * (s.attackMul[q.owner] ?? 1)) / (s.defenseMul[PLAYER] ?? 1));
  }
  for (const [id, n] of incoming) {
    const b = s.bases[id];
    if (n <= b.troops) continue;
    const bob = Math.floor(time * 5) % 2 ? PX : 0;
    const x = Math.round((b.x - 9) / PX) * PX;
    const y = Math.round((b.y - 15) / PX) * PX - bob;
    plate(ctx, x, y, 5, 8, "#e5483c", "#fff");
    ctx.fillStyle = "#fff";
    ctx.fillRect(x + 2, y + 1.5, 1, 3);
    ctx.fillRect(x + 2, y + 5.5, 1, 1);
  }
}

/* ---------- aperçu d'un ordre ---------- */

/** Un train de losanges qui avance le long d'un tracé. `size` : 1 pour un ordre, moins pour un flux qui tourne en fond. */
function drawTrain(ctx: CanvasRenderingContext2D, pts: readonly Point[], color: string, time: number, size = 1): void {
  const step = 4.5;
  let carry = (time * 16) % step;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1];
    const [bx, by] = pts[i];
    const len = Math.hypot(bx - ax, by - ay);
    let d = carry;
    for (; d < len; d += step) {
      const x = Math.round((ax + ((bx - ax) * d) / len) / PX) * PX;
      const y = Math.round((ay + ((by - ay) * d) / len) / PX) * PX;
      ctx.fillStyle = INK;
      if (size >= 1) {
        ctx.fillRect(x - 1.5, y - 1, 3, 2);
        ctx.fillRect(x - 1, y - 1.5, 2, 3);
      } else ctx.fillRect(x - 1, y - 1, 2, 2);
      ctx.fillStyle = color;
      if (size >= 1) {
        ctx.fillRect(x - 1, y - 0.5, 2, 1);
        ctx.fillRect(x - 0.5, y - 1, 1, 2);
      } else ctx.fillRect(x - 0.5, y - 0.5, 1, 1);
    }
    carry = d - len;
  }
}

/** Un chemin tracé pendant la pause : assaut (doré) ou flux continu (turquoise). */
export interface MarchLine {
  /** territoire de départ */
  from: number;
  points: Point[];
  loop: boolean;
}
export const FLOW_COLOR = "#5fe0d0";
/** Sur le plan, un chemin est un trait plein fléché, avec son départ marqué ; en jeu, un pointillé discret. */
function drawMarch(ctx: CanvasRenderingContext2D, m: MarchLine, plan: boolean, time: number): void {
  const color = m.loop ? FLOW_COLOR : GOLD;
  if (!plan) return drawTrain(ctx, m.points, color, time, 0.5);
  ctx.lineJoin = ctx.lineCap = "round";
  for (const [w, c] of [[4, INK], [2, color]] as const) {
    ctx.lineWidth = w;
    ctx.strokeStyle = c;
    ctx.beginPath();
    m.points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
  }
  // la pointe, à mi-chemin de la dernière étape pour ne pas se cacher sous le bâtiment
  const [[ax, ay], [bx, by]] = m.points.slice(-2);
  const len = Math.hypot(bx - ax, by - ay) || 1;
  const [dx, dy] = [(bx - ax) / len, (by - ay) / len];
  const [tx, ty] = [ax + dx * (len * 0.62), ay + dy * (len * 0.62)];
  const tip = (r: number, c: string): void => {
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.moveTo(tx + dx * r, ty + dy * r);
    ctx.lineTo(tx - dx * r * 0.7 - dy * r, ty - dy * r * 0.7 + dx * r);
    ctx.lineTo(tx - dx * r * 0.7 + dy * r, ty - dy * r * 0.7 - dx * r);
    ctx.fill();
  };
  tip(5.4, INK);
  tip(3.4, color);
}

/** Au départ d'un chemin, une croix : un toucher l'efface. */
function drawMarchHandle(ctx: CanvasRenderingContext2D, from: Base, m: MarchLine): void {
  const box = garrisonBox(from);
  const x = box.x - 7 + PX;
  const y = Math.round((box.y + 1) / PX) * PX;
  plate(ctx, x, y, 7, 7, m.loop ? FLOW_COLOR : GOLD, INK);
  drawDigits(ctx, "x", x + 3.5, y + 3.5, INK, 0.5);
}

function drawPreview(ctx: CanvasRenderingContext2D, terrain: Terrain, p: Preview, time: number): void {
  for (const b of p.sources) terrain.outline(ctx, b.id, "#ffffff");
  const own = p.to?.owner === PLAYER;
  const wins = p.to !== null && (own || p.force > p.to.troops);
  const color = !p.to ? "#ffffff" : own ? "#8fd16a" : wins ? GOLD : "#ff6b5c";
  if (p.to) terrain.outline(ctx, p.to.id, color, 2);
  const lines = p.routes.length ? p.routes : p.to ? [] : p.sources.slice(-1).map((b): Point[] => [[b.x, b.y], [p.x, p.y]]);
  for (const pts of lines) drawTrain(ctx, pts, color, time);
}

/** La bulle de prévision : combien partent, et si ça suffit. Dessinée au-dessus de tout. */
function drawForecast(ctx: CanvasRenderingContext2D, s: GameState, p: Preview): void {
  if (!p.to || p.sent < 1) return;
  const own = p.to.owner === PLAYER;
  const left = p.force - p.to.troops;
  const text = !p.routes.length ? "x" : own ? `+${p.sent}` : `${p.sent} ${left > 0 ? ">" : "<"} ${Math.floor(p.to.troops)}`;
  const color = !p.routes.length ? "#e5483c" : own ? "#2f8558" : left > 0 ? "#c67a00" : "#b3261e";
  const w = Math.ceil(digitsWidth(text, 0.7) / PX) * PX + 6;
  const x = Math.min(s.size.w - w, Math.max(0, Math.round((p.to.x - w / 2) / PX) * PX));
  const above = p.to.y - 27 > -6;
  const y = Math.round((above ? p.to.y - 27 : p.to.y + 14) / PX) * PX;
  plate(ctx, x, y, w, 9.5, "#fff", INK);
  drawDigits(ctx, text, x + w / 2, y + 4.75, color, 0.7);
}

/** Ce que la main du joueur ajoute à la bataille : ordres en cours, renforts cochés, chemins. */
export interface BattleScene {
  previews?: readonly Preview[];
  autoMarks?: readonly AutoMark[];
  marches?: readonly MarchLine[];
  /** chemins en cours de tracé */
  drafts?: readonly MarchLine[];
  /** la partie est figée et le joueur prépare ses chemins */
  plan?: boolean;
  /** bilan des assauts prévus, par cible */
  forecasts?: readonly Preview[];
}

/** Papier calque posé sur la carte pendant le plan : on voit tout de suite que le temps est arrêté. */
function drawTracing(ctx: CanvasRenderingContext2D, s: GameState): void {
  const m = 400;
  ctx.fillStyle = "rgba(24, 44, 92, 0.34)";
  ctx.fillRect(-m, -m, s.size.w + 2 * m, s.size.h + 2 * m);
  ctx.fillStyle = "rgba(190, 220, 255, 0.13)";
  for (let x = -m; x < s.size.w + m; x += 10) ctx.fillRect(x, -m, PX, s.size.h + 2 * m);
  for (let y = -m; y < s.size.h + m; y += 10) ctx.fillRect(-m, y, s.size.w + 2 * m, PX);
}

export function drawBattle(ctx: CanvasRenderingContext2D, view: View, s: GameState, fx: Fx, time: number, scene: BattleScene = {}): void {
  const { previews = [], autoMarks = [], marches = [], drafts = [], plan = false, forecasts = [] } = scene;
  const px = view.scale * PX;
  drawSea(ctx, view, px, time);
  const terrain = terrainOf(s);
  terrain.update(
    s.bases.map((b) => b.owner),
    (o) => tone(o as number),
    time,
    (id) => {
      const h = [...s.hits].reverse().find((k) => k.base === id && k.captured);
      if (!h) return null;
      const a = s.bases[h.from];
      const b = s.bases[id];
      return [(a.x + b.x) / 2, (a.y + b.y) / 2];
    },
  );
  const [ox, oy] = fx.offset();
  ctx.save();
  ctx.translate(view.offX + ox * view.scale, view.offY + oy * view.scale);
  ctx.scale(view.scale, view.scale);
  terrain.draw(ctx, time);
  drawSeaLinks(ctx, s, terrain);
  if (plan) drawTracing(ctx, s);
  for (const m of [...marches, ...drafts]) drawMarch(ctx, m, plan, time);
  for (const p of previews) drawPreview(ctx, terrain, p, time);
  for (const a of actorsOf(ctx, s, fx, time)) a.draw();
  // les pastilles d'abord : aucun compte n'est jamais caché
  for (const m of autoMarks) drawAutoBadge(ctx, s.bases[m.id], m);
  if (plan) for (const m of marches) drawMarchHandle(ctx, s.bases[m.from], m);
  for (const b of s.bases) drawGarrison(ctx, b);
  drawAlerts(ctx, s, time);
  drawSquadCounts(ctx, s);
  fx.draw(ctx);
  for (const p of forecasts) drawForecast(ctx, s, p);
  for (const p of previews) drawForecast(ctx, s, p);
  ctx.restore();
  drawGulls(ctx, view, px, time);
}

/** La main du tutoriel, le doigt en (x, y) du monde ; dessinée par-dessus la bataille. */
export function drawHand(ctx: CanvasRenderingContext2D, view: View, x: number, y: number, pressed: boolean): void {
  ctx.save();
  ctx.translate(view.offX, view.offY);
  ctx.scale(view.scale, view.scale);
  blit(ctx, hand(), x + 3, y + 13.5 + (pressed ? 0 : 1.5), 1);
  ctx.restore();
}

/** Parts de territoires par camp, pour la barre du haut (neutre inclus). */
export function shares(s: GameState): { owner: number; count: number }[] {
  const counts = new Map<number, number>();
  for (const b of s.bases) counts.set(b.owner, (counts.get(b.owner) ?? 0) + 1);
  return [...counts]
    .map(([owner, count]) => ({ owner, count }))
    .sort((a, b) => (a.owner === NEUTRAL ? 1 : b.owner === NEUTRAL ? -1 : a.owner - b.owner));
}
