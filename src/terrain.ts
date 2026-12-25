import { type Rgb, mix, rgb } from "./color";
import type { Point } from "./engine/types";
import { hash2, noise2 } from "./noise";
import { DECOR, type DecorKind } from "./sprites";
import { INK, SEA, type Tone } from "./theme";

/**
 * Terrain en pixel art, commun à toutes les cartes (batailles, campagne, monde). Chaque parcelle est un polygone ;
 * on calcule une fois à quelle parcelle appartient chaque pixel, puis on peint selon les propriétaires :
 * herbe tramée, liseré d'empire, côtes à falaise, eau peu profonde et écume.
 */

export interface TerrainOptions {
  /** taille de la carte, en unités monde */
  w: number;
  h: number;
  /** pixels d'art par unité monde */
  res: number;
  /** marge de mer peinte autour (rivage), en unités monde */
  pad?: number;
  /** ondulation des côtes et frontières, en unités monde (0 : tracé fidèle au polygone) */
  warp?: number;
  seed?: number;
  /** décor voulu par parcelle ; à défaut, un mélange de forêt et de collines */
  decor?: (plot: number) => { kinds: readonly DecorKind[]; count: number };
  /** rectangles à laisser dégagés (bâtiments, étiquettes) : centre et demi-dimensions */
  keepClear?: readonly { x: number; y: number; w: number; h: number }[];
  /** garde le décor sur un calque à part, pour pouvoir le cacher vu de loin (voir `sheet`) */
  loose?: boolean;
}

/** Largeur (en pixels) d'un interstice entre deux parcelles voisines : les polygones simplifiés ne se touchent pas toujours. */
const SEAM = 3;

/** Referme les interstices : un pixel de mer pris entre deux terres toutes proches appartient à la plus proche. */
export function sew(label: Int16Array, W: number, H: number): void {
  const from = label.slice();
  /** distance à la première terre dans une direction (`step` pixels par pas, `room` pas avant le bord), 0 s'il n'y en a pas */
  const land = (i: number, step: number, room: number): number => {
    for (let d = 1; d <= SEAM && d <= room; d++) if (from[i + step * d] !== NONE) return d;
    return 0;
  };
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (from[i] !== NONE) continue;
      for (let axis = 0; axis < 2; axis++) {
        const step = axis === 0 ? 1 : W;
        const a = land(i, step, axis === 0 ? W - 1 - x : H - 1 - y);
        if (a === 0) continue;
        const b = land(i, -step, axis === 0 ? x : y);
        if (b === 0 || a + b > SEAM + 1) continue;
        label[i] = a < b ? from[i + step * a] : from[i - step * b];
        break;
      }
    }
}

interface DecorItem {
  kind: DecorKind;
  /** position en pixels d'art (bas du sprite, centré) */
  x: number;
  y: number;
  plot: number;
  /** rang dans la liste des décors voulus pour la parcelle */
  slot: number;
}

/** Une parcelle qui vient de changer de main : l'ancien sol, effacé par une vague partie de (x, y). */
interface Flood {
  tile: HTMLCanvasElement;
  tx: number;
  ty: number;
  x: number;
  y: number;
  start: number;
  reach: number;
}

const NONE = -1;
/** Hauteur de la falaise au sud des terres, en pixels d'art. */
const CLIFF = 4;
const SHALLOW = 9;
const FLOOD_SECONDS = 0.55;
const FOAM_FRAMES = 4;

const canvasOf = (w: number, h: number): HTMLCanvasElement => {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
};

/** Palette d'un sol, dérivée des deux couleurs d'un camp. */
interface Ground {
  base: Rgb;
  hi: Rgb;
  lo: Rgb;
  tuft: Rgb;
  band: Rgb;
  edge: Rgb;
}
const grounds = new Map<string, Ground>();
function groundOf(t: Tone): Ground {
  const key = t.fill + t.dark;
  let g = grounds.get(key);
  if (!g) {
    const fill = rgb(t.fill);
    const dark = rgb(t.dark);
    g = {
      base: fill,
      hi: mix(fill, [255, 255, 255], 0.16),
      lo: mix(fill, dark, 0.13),
      tuft: mix(fill, dark, 0.42),
      band: mix(fill, dark, 0.38),
      edge: mix(dark, rgb(INK), 0.45),
    };
    grounds.set(key, g);
  }
  return g;
}

export class Terrain {
  readonly W: number;
  readonly H: number;
  private readonly res: number;
  private readonly pad: number;
  /** parcelle de chaque pixel, ou NONE en mer */
  private readonly label: Int16Array;
  private readonly boxes: { x0: number; y0: number; x1: number; y1: number }[];
  private readonly image: ImageData;
  private readonly canvas: HTMLCanvasElement;
  private readonly foam: HTMLCanvasElement[] = [];
  private readonly decor: DecorItem[];
  /** le décor seul, si la carte a demandé de pouvoir le cacher */
  private readonly greens: HTMLCanvasElement | null = null;
  /** le décor se voit en ce moment (toujours vrai quand il est peint avec le sol) */
  private leafy = true;
  private readonly seed: number;
  private owners: (string | number)[] = [];
  private floods: Flood[] = [];

  constructor(
    private readonly plots: readonly (readonly (readonly Point[])[])[],
    opts: TerrainOptions,
  ) {
    this.res = opts.res;
    this.pad = opts.pad ?? 8;
    this.seed = opts.seed ?? 1;
    this.W = Math.ceil((opts.w + 2 * this.pad) * this.res);
    this.H = Math.ceil((opts.h + 2 * this.pad) * this.res);
    this.label = this.rasterize(opts.warp ?? 0);
    this.boxes = this.measure();
    this.canvas = canvasOf(this.W, this.H);
    this.image = this.canvas.getContext("2d")!.createImageData(this.W, this.H);
    this.paintShore();
    this.decor = this.scatter(opts);
    if (!opts.loose) return;
    this.greens = canvasOf(this.W, this.H);
    const g = this.greens.getContext("2d")!;
    for (const d of this.decor) this.drawDecor(g, d, 0, 0);
  }

  /* ---------- construction ---------- */

  /** Remplissage par balayage (règle pair-impair), puis déformation douce : les frontières droites deviennent des côtes. */
  private rasterize(warp: number): Int16Array {
    const { W, H, res, pad } = this;
    const flat = new Int16Array(W * H).fill(NONE);
    this.plots.forEach((rings, id) => {
      let [top, bottom] = [Infinity, -Infinity];
      for (const ring of rings)
        for (const [, y] of ring) {
          top = Math.min(top, y);
          bottom = Math.max(bottom, y);
        }
      const last = Math.min(H - 1, Math.ceil((bottom + pad) * res));
      for (let y = Math.max(0, Math.floor((top + pad) * res) - 1); y <= last; y++) {
        const wy = (y + 0.5) / res - pad;
        const xs: number[] = [];
        for (const ring of rings)
          for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
            const [xi, yi] = ring[i];
            const [xj, yj] = ring[j];
            if (yi > wy !== yj > wy) xs.push(xi + ((wy - yi) / (yj - yi)) * (xj - xi));
          }
        xs.sort((a, b) => a - b);
        for (let k = 0; k + 1 < xs.length; k += 2) {
          const from = Math.max(0, Math.ceil((xs[k] + pad) * res - 0.5));
          const to = Math.min(W - 1, Math.floor((xs[k + 1] + pad) * res - 0.5));
          for (let x = from; x <= to; x++) flat[y * W + x] = id;
        }
      }
    });
    sew(flat, W, H);
    if (warp === 0) return flat;
    const out = new Int16Array(W * H).fill(NONE);
    const amp = warp * res;
    const wave = (x: number, y: number, s: number) => (noise2(x / (24 * res), y / (24 * res), s + 4) - 0.5) * 1.5 + (noise2(x / (11 * res), y / (11 * res), s) - 0.5) * 1.6 + (noise2(x / (4 * res), y / (4 * res), s + 9) - 0.5) * 0.7;
    // en pleine terre ou en pleine mer, la déformation ne change rien : on ne la calcule qu'à portée d'une limite
    const BLOCK = 8;
    const far = Math.ceil(amp * 1.9) + 1;
    const plain = (x0: number, y0: number): boolean => {
      const x1 = Math.min(W - 1, x0 + BLOCK + far);
      const y1 = Math.min(H - 1, y0 + BLOCK + far);
      const id = flat[y0 * W + x0];
      for (let y = Math.max(0, y0 - far); y <= y1; y++) for (let x = Math.max(0, x0 - far); x <= x1; x++) if (flat[y * W + x] !== id) return false;
      return true;
    };
    for (let y0 = 0; y0 < H; y0 += BLOCK)
      for (let x0 = 0; x0 < W; x0 += BLOCK) {
        const same = plain(x0, y0);
        for (let y = y0; y < Math.min(H, y0 + BLOCK); y++)
          for (let x = x0; x < Math.min(W, x0 + BLOCK); x++) {
            if (same) {
              out[y * W + x] = flat[y * W + x];
              continue;
            }
            const sx = Math.round(x + wave(x, y, this.seed) * amp);
            const sy = Math.round(y + wave(x, y, this.seed + 31) * amp);
            if (sx >= 0 && sy >= 0 && sx < W && sy < H) out[y * W + x] = flat[sy * W + sx];
          }
      }
    return out;
  }

  private measure(): { x0: number; y0: number; x1: number; y1: number }[] {
    const boxes = this.plots.map(() => ({ x0: this.W, y0: this.H, x1: 0, y1: 0 }));
    for (let y = 0; y < this.H; y++)
      for (let x = 0; x < this.W; x++) {
        const id = this.label[y * this.W + x];
        if (id === NONE) continue;
        const b = boxes[id];
        b.x0 = Math.min(b.x0, x);
        b.x1 = Math.max(b.x1, x);
        b.y0 = Math.min(b.y0, y);
        b.y1 = Math.max(b.y1, y);
      }
    return boxes;
  }

  private at(x: number, y: number): number {
    return x < 0 || y < 0 || x >= this.W || y >= this.H ? NONE : this.label[y * this.W + x];
  }

  private put(x: number, y: number, c: Rgb, a = 255): void {
    const i = (y * this.W + x) * 4;
    this.image.data[i] = c[0];
    this.image.data[i + 1] = c[1];
    this.image.data[i + 2] = c[2];
    this.image.data[i + 3] = a;
  }

  /** Falaise sous les côtes sud, dégradé d'eau peu profonde, et les images de l'écume. */
  private paintShore(): void {
    const { W, H, label } = this;
    const dist = new Uint8Array(W * H).fill(255);
    const queue: number[] = [];
    const earth = [rgb("#a07a52"), rgb("#8a6545"), rgb("#6f4f3a"), rgb("#4f3a33")];
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (label[i] !== NONE) {
          dist[i] = 0;
          queue.push(i);
          continue;
        }
        for (let d = 1; d <= CLIFF; d++)
          if (this.at(x, y - d) !== NONE) {
            // strates irrégulières : la roche n'est pas un aplat
            const shade = Math.min(3, d - 1 + (hash2(x >> 1, y, this.seed) > 0.78 ? 1 : 0));
            this.put(x, y, earth[shade]);
            dist[i] = 0;
            queue.push(i);
            break;
          }
      }
    for (let head = 0; head < queue.length; head++) {
      const i = queue[head];
      const d = dist[i] + 1;
      if (d > SHALLOW + 4) continue;
      const x = i % W;
      const y = (i / W) | 0;
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]])
        if (nx >= 0 && ny >= 0 && nx < W && ny < H && dist[ny * W + nx] > d) {
          dist[ny * W + nx] = d;
          queue.push(ny * W + nx);
        }
    }
    const shallow = rgb(SEA.shallow);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const d = dist[y * W + x];
        if (d === 0 || d > SHALLOW) continue;
        // trame : le dégradé se fait en densité de pixels, pas en transparence lisse
        const level = d <= 3 ? 150 : d <= 6 ? 95 : 48;
        const next = d <= 3 ? 95 : d <= 6 ? 48 : 0;
        const dither = (x + y) % 2 === 0 && (d === 3 || d === 6 || d === 9);
        this.put(x, y, shallow, dither ? next : level);
      }
    for (let f = 0; f < FOAM_FRAMES; f++) {
      const c = canvasOf(W, H);
      const g = c.getContext("2d")!;
      const img = g.createImageData(W, H);
      const ring = 2 + f;
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const d = dist[y * W + x];
          if (d === 0 || d > ring) continue;
          if (d !== 1 && d !== ring) continue;
          const n = noise2(x / 5, y / 5, this.seed + 77 + f * 3);
          let a = 0;
          if (d === 1) a = n > 0.24 ? 235 : 110;
          else if (d === ring) a = n > 0.42 ? 150 - f * 28 : 0;
          if (!a) continue;
          const i = (y * W + x) * 4;
          img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
          img.data[i + 3] = a;
        }
      g.putImageData(img, 0, 0);
      this.foam.push(c);
    }
  }

  /** Décor par parcelle : loin des bords, des bâtiments, et espacé. Placé une fois pour toutes. */
  private scatter(opts: TerrainOptions): DecorItem[] {
    const out: DecorItem[] = [];
    const clear = (opts.keepClear ?? []).map((k) => ({ x: (k.x + this.pad) * this.res, y: (k.y + this.pad) * this.res, w: k.w * this.res, h: k.h * this.res }));
    this.plots.forEach((_, plot) => {
      const b = this.boxes[plot];
      if (b.x1 <= b.x0) return;
      const want = opts.decor?.(plot) ?? { kinds: ["pine", "pine", "pine", "oak", "oak", "oak", "bush", "hill", "rock"] as const, count: 7 };
      // les plus grands d'abord : placés au hasard après les buissons, les sommets ne trouvaient plus jamais leur place
      const wish = Array.from({ length: want.count }, (_, i) => want.kinds[Math.floor(hash2(i, plot * 13 + 5, this.seed + 733) * want.kinds.length)]).sort(
        (a, b) => DECOR[b].w * DECOR[b].h - DECOR[a].w * DECOR[a].h,
      );
      for (let tries = 0; tries < 90 * wish.length; tries++) {
        const slot = Math.floor(tries / 90);
        if (out.length > 0 && out[out.length - 1].plot === plot && out[out.length - 1].slot === slot) continue;
        const rnd = (k: number) => hash2(tries * 7 + k, plot * 13 + 5, this.seed + 401);
        const x = Math.round(b.x0 + rnd(0) * (b.x1 - b.x0));
        const y = Math.round(b.y0 + rnd(1) * (b.y1 - b.y0));
        // au bout de la moitié des essais, un sommet se contente d'un piton
        const kind = wish[slot] === "peak" && tries % 90 >= 45 ? "crag" : wish[slot];
        const { w, h } = DECOR[kind];
        const inside = [[0, 1], [-w / 2 - 1, 0], [w / 2 + 1, 0], [0, -h], [-w / 2, -h * 0.6], [w / 2, -h * 0.6]].every(
          ([dx, dy]) => this.at(Math.round(x + dx), Math.round(y + dy)) === plot,
        );
        if (!inside) continue;
        if (clear.some((k) => Math.abs(k.x - x) < k.w + w / 2 && Math.abs(k.y - (y - h / 2)) < k.h + h / 2)) continue;
        if (out.some((d) => d.plot === plot && Math.abs(d.x - x) < w * 0.75 && Math.abs(d.y - y) < 5)) continue;
        out.push({ kind, x, y, plot, slot });
      }
    });
    return out.sort((a, b) => a.y - b.y);
  }

  /* ---------- peinture ---------- */

  /** Herbe tramée en pleine parcelle, avec ses touffes : deux brins par case tirée au sort. */
  private grass(x: number, y: number, id: number, g: Ground): Rgb {
    const cx = x >> 3;
    const cy = y >> 2;
    if (hash2(cx, cy, this.seed + 5) > 0.72) {
      const dx = (x & 7) - Math.floor(hash2(cx, cy, this.seed + 6) * 5) - 1;
      const dy = (y & 3) - 1;
      if ((dy === 1 && (dx === 0 || dx === 1)) || (dy === 0 && (dx === -1 || dx === 2))) return g.tuft;
    }
    const n = noise2(x / 11, y / 8, this.seed + id * 17) + (hash2(x, y, this.seed) - 0.5) * 0.14;
    return n < 0.34 ? g.lo : n > 0.7 ? g.hi : g.base;
  }

  private paintPlot(id: number, tones: readonly Tone[]): void {
    const { W, label } = this;
    const b = this.boxes[id];
    const g = groundOf(tones[id]);
    const mine = this.owners[id];
    /** 0 : même parcelle, 1 : parcelle du même camp, 2 : autre camp, 3 : mer */
    const rel = (x: number, y: number): number => {
      const o = this.at(x, y);
      return o === id ? 0 : o === NONE ? 3 : this.owners[o] === mine ? 1 : 2;
    };
    for (let y = b.y0; y <= b.y1; y++)
      for (let x = b.x0; x <= b.x1; x++) {
        const i = y * W + x;
        if (label[i] !== id) continue;
        // la plupart des pixels sont en pleine parcelle : on le voit sans comparer les camps
        const inner =
          x > 1 && y > 1 && x < W - 2 && y < this.H - 2 &&
          label[i - 1] === id && label[i + 1] === id && label[i - W] === id && label[i + W] === id &&
          label[i - 2] === id && label[i + 2] === id && label[i - 2 * W] === id && label[i + 2 * W] === id;
        if (inner) {
          this.put(x, y, this.grass(x, y, id, g));
          continue;
        }
        const up = rel(x, y - 1);
        const down = rel(x, y + 1);
        const left = rel(x - 1, y);
        const right = rel(x + 1, y);
        const near = Math.max(up, down, left, right);
        let c: Rgb;
        if (near === 2) c = g.edge;
        else if (near === 3) c = up === 3 || left === 3 || right === 3 ? g.edge : g.hi; // la crête de la falaise accroche la lumière
        else if (near === 1) c = left === 1 || up === 1 ? g.tuft : g.lo;
        else if (Math.max(rel(x, y - 2), rel(x, y + 2), rel(x - 2, y), rel(x + 2, y)) >= 2) c = g.band;
        else c = this.grass(x, y, id, g);
        this.put(x, y, c);
      }
  }

  /** Met la carte à jour si des parcelles ont changé de main. `now` déclenche la vague de capture ; sans lui, changement net. */
  update(owners: readonly (string | number)[], toneFor: (owner: string | number) => Tone, now?: number, from?: (plot: number) => Point | null): void {
    const first = this.owners.length === 0;
    const changed = owners.map((o, i) => (o === this.owners[i] ? NONE : i)).filter((i) => i !== NONE);
    if (changed.length === 0) return;
    if (!first && now !== undefined && changed.length <= 4) for (const id of changed) this.startFlood(id, now, from?.(id) ?? null);
    this.owners = [...owners];
    const tones = owners.map(toneFor);
    // une frontière se lit des deux côtés : on repeint aussi les parcelles qui touchent celles qui ont changé
    const dirty = new Set(first ? owners.map((_, i) => i) : changed);
    if (!first) for (const id of changed) for (const n of this.touching(id)) dirty.add(n);
    for (const id of dirty) this.paintPlot(id, tones);
    const g = this.canvas.getContext("2d")!;
    g.putImageData(this.image, 0, 0);
    if (!this.greens) for (const d of this.decor) this.drawDecor(g, d, 0, 0);
  }

  private readonly around = new Map<number, number[]>();
  private touching(id: number): number[] {
    let list = this.around.get(id);
    if (!list) {
      const seen = new Set<number>();
      const b = this.boxes[id];
      for (let y = b.y0; y <= b.y1; y++)
        for (let x = b.x0; x <= b.x1; x++)
          if (this.at(x, y) === id) for (const n of [this.at(x + 2, y), this.at(x - 2, y), this.at(x, y + 2), this.at(x, y - 2)]) if (n !== id && n !== NONE) seen.add(n);
      list = [...seen];
      this.around.set(id, list);
    }
    return list;
  }

  private drawDecor(g: CanvasRenderingContext2D, d: DecorItem, ox: number, oy: number): void {
    const { img } = DECOR[d.kind];
    g.drawImage(img(), Math.round(d.x - img().width / 2) - ox, d.y - img().height - oy);
  }

  private startFlood(id: number, now: number, from: Point | null): void {
    const b = this.boxes[id];
    const w = b.x1 - b.x0 + 1;
    const h = b.y1 - b.y0 + 1;
    const tile = canvasOf(w, h);
    const g = tile.getContext("2d")!;
    const img = g.createImageData(w, h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = (y + b.y0) * this.W + x + b.x0;
        if (this.label[i] !== id) continue;
        img.data.set(this.image.data.subarray(i * 4, i * 4 + 4), (y * w + x) * 4);
      }
    g.putImageData(img, 0, 0);
    if (this.leafy) for (const d of this.decor) if (d.plot === id) this.drawDecor(g, d, b.x0, b.y0);
    const x = from ? (from[0] + this.pad) * this.res : (b.x0 + b.x1) / 2;
    const y = from ? (from[1] + this.pad) * this.res : (b.y0 + b.y1) / 2;
    const reach = Math.max(...[[b.x0, b.y0], [b.x1, b.y0], [b.x0, b.y1], [b.x1, b.y1]].map(([cx, cy]) => Math.hypot(cx - x, cy - y)));
    this.floods.push({ tile, tx: b.x0, ty: b.y0, x, y, start: now, reach });
  }

  /** Dessine le terrain dans le repère du monde (le contexte est déjà à l'échelle). `time` en secondes. */
  draw(ctx: CanvasRenderingContext2D, time: number): void {
    this.drawLand(ctx, time);
    this.drawFloods(ctx, time);
  }

  /** Repère des pixels d'art, dans celui du monde. */
  private enter(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.translate(-this.pad, -this.pad);
    ctx.scale(1 / this.res, 1 / this.res);
    ctx.imageSmoothingEnabled = false;
  }

  /** L'écume et le sol : ne changent qu'avec le temps qui passe et les conquêtes, donc un écran peut les garder en calque. */
  drawLand(ctx: CanvasRenderingContext2D, time: number): void {
    this.enter(ctx);
    ctx.drawImage(this.foam[Math.floor(time * 2.2) % FOAM_FRAMES], 0, 0);
    ctx.drawImage(this.canvas, 0, 0);
    ctx.restore();
  }

  /** Les vagues de capture en cours ; renvoie faux s'il n'y en a pas. */
  drawFloods(ctx: CanvasRenderingContext2D, time: number): boolean {
    if (!this.flooding(time)) return false;
    this.enter(ctx);
    this.paintFloods(ctx, time);
    ctx.restore();
    return true;
  }
  /** Des vagues de capture sont en cours. */
  flooding(time: number): boolean {
    this.floods = this.floods.filter((f) => time - f.start < FLOOD_SECONDS);
    return this.floods.length > 0;
  }
  private paintFloods(ctx: CanvasRenderingContext2D, time: number): void {
    for (const f of this.floods) {
      const t = (time - f.start) / FLOOD_SECONDS;
      const r = f.reach * (1 - (1 - t) * (1 - t));
      ctx.save();
      ctx.beginPath();
      ctx.rect(f.tx, f.ty, f.tile.width, f.tile.height);
      ctx.arc(f.x, f.y, r, 0, Math.PI * 2, true);
      ctx.clip("evenodd");
      ctx.drawImage(f.tile, f.tx, f.ty);
      ctx.restore();
    }
  }

  /**
   * Tout le sol à sa taille d'origine (un pixel d'art par pixel), décor compris ou non : la planche que le Monde étire à l'écran.
   * `calm` : l'horloge lente de l'écume ; `time` : l'heure réelle, celle des vagues de capture.
   */
  sheet(g: CanvasRenderingContext2D, time: number, calm: number, decor: boolean): void {
    this.leafy = decor;
    g.drawImage(this.foam[Math.floor(calm * 2.2) % FOAM_FRAMES], 0, 0);
    g.drawImage(this.canvas, 0, 0);
    if (decor && this.greens) g.drawImage(this.greens, 0, 0);
    if (this.flooding(time)) this.paintFloods(g, time);
  }

  /** Parcelle sous un point du monde, ou -1 en mer. */
  plotAt(x: number, y: number): number {
    return this.at(Math.floor((x + this.pad) * this.res), Math.floor((y + this.pad) * this.res));
  }

  /** Contour d'une parcelle en pixels, pour la sélection : dessiné dans le repère du monde. */
  outline(ctx: CanvasRenderingContext2D, id: number, color: string, width = 2): void {
    const key = `${id}|${color}|${width}`;
    let c = this.outlines.get(key);
    const b = this.boxes[id];
    if (b.x1 <= b.x0) return;
    if (!c) {
      const w = b.x1 - b.x0 + 1 + 2 * width;
      const h = b.y1 - b.y0 + 1 + 2 * width;
      c = canvasOf(w, h);
      const g = c.getContext("2d")!;
      g.fillStyle = color;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const px = x + b.x0 - width;
          const py = y + b.y0 - width;
          if (this.at(px, py) === id) continue;
          let hit = false;
          for (let dy = -width; dy <= width && !hit; dy++) for (let dx = -width; dx <= width && !hit; dx++) if (Math.abs(dx) + Math.abs(dy) <= width && this.at(px + dx, py + dy) === id) hit = true;
          if (hit) g.fillRect(x, y, 1, 1);
        }
      this.outlines.set(key, c);
    }
    const k = 1 / this.res;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(c, (b.x0 - width) * k - this.pad, (b.y0 - width) * k - this.pad, c.width * k, c.height * k);
  }
  private readonly outlines = new Map<string, HTMLCanvasElement>();
}
