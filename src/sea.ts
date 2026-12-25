import { type Rgb, mix, rgb } from "./color";
import { hash2, noise2 } from "./noise";
import { blit, gull, ship } from "./sprites";
import { SEA } from "./theme";

/** Mer en pixel art : une tuile qui se répète, quatre images par cycle, et un peu de vie au large. */
const TILE = 128;
const FRAMES = 4;
let tiles: HTMLCanvasElement[] | null = null;

/** Vagues : un trait clair et son ombre, qui enflent puis retombent chacune à son rythme. */
const SWELL: readonly (readonly [number, number, "c" | "w" | "s"][])[] = [
  [[1, 0, "w"], [2, 0, "w"], [3, 0, "w"]],
  [[0, 1, "w"], [1, 0, "c"], [2, 0, "c"], [3, 0, "w"], [4, 1, "w"], [2, 1, "s"], [3, 1, "s"]],
  [[0, 1, "w"], [1, 0, "c"], [2, 0, "c"], [3, 0, "c"], [4, 0, "w"], [5, 1, "w"], [6, 1, "w"], [2, 1, "s"], [3, 1, "s"], [4, 1, "s"]],
  [[0, 1, "w"], [1, 1, "w"], [2, 0, "w"], [3, 0, "w"], [4, 1, "w"]],
];

function build(): HTMLCanvasElement[] {
  const colors: Record<"c" | "w" | "s", Rgb> = { c: rgb(SEA.crest), w: rgb(SEA.wave), s: rgb(SEA.deep) };
  const base = rgb(SEA.base);
  const deep = rgb(SEA.deep);
  return Array.from({ length: FRAMES }, (_, f) => {
    const c = document.createElement("canvas");
    c.width = c.height = TILE;
    const g = c.getContext("2d")!;
    const img = g.createImageData(TILE, TILE);
    const put = (x: number, y: number, col: Rgb) => {
      const i = ((((y % TILE) + TILE) % TILE) * TILE + (((x % TILE) + TILE) % TILE)) * 4;
      img.data.set([col[0], col[1], col[2], 255], i);
    };
    for (let y = 0; y < TILE; y++)
      for (let x = 0; x < TILE; x++) {
        // grandes nappes plus sombres, bord tramé en damier
        const n = noise2((x / TILE) * 4, (y / TILE) * 6, 3, 12) * 0.65 + noise2((x / TILE) * 8, (y / TILE) * 12, 5, 24) * 0.35;
        const d = n > 0.56 ? 1 : n > 0.5 ? (x + y) % 2 : 0;
        put(x, y, d ? mix(base, deep, 0.45) : base);
      }
    for (let cy = 0; cy < TILE / 11; cy++)
      for (let cx = 0; cx < TILE / 16; cx++) {
        if (hash2(cx, cy, 41) > 0.5) continue;
        const x = cx * 16 + Math.floor(hash2(cx, cy, 42) * 9);
        const y = cy * 11 + Math.floor(hash2(cx, cy, 43) * 7);
        const phase = (f + Math.floor(hash2(cx, cy, 44) * FRAMES)) % FRAMES;
        for (const [dx, dy, k] of SWELL[phase]) put(x + dx, y + dy, colors[k]);
      }
    g.putImageData(img, 0, 0);
    return c;
  });
}

export interface SeaView {
  w: number;
  h: number;
  offX: number;
  offY: number;
}

/** Remplit l'écran de mer. `px` : taille d'un pixel d'art à l'écran ; la grille s'aligne sur celle des terres. `ships` : nombre de nefs, `lap` : durée d'une traversée. */
export function drawSea(ctx: CanvasRenderingContext2D, v: SeaView, px: number, time: number, ships = 1, lap = 95): void {
  tiles ??= build();
  ctx.imageSmoothingEnabled = false;
  const pattern = ctx.createPattern(tiles[Math.floor(time * 2.4) % FRAMES], "repeat")!;
  const size = Math.max(1, px);
  // la mer glisse lentement, d'un pixel d'art à la fois
  const drift = Math.floor(time * 1.6) * size;
  pattern.setTransform(new DOMMatrix([size, 0, 0, size, v.offX - drift, v.offY]));
  ctx.fillStyle = pattern;
  ctx.fillRect(0, 0, v.w, v.h);
  for (let k = 0; k < ships; k++) drawShip(ctx, v, size, time + (k * lap) / ships + k * 7 * lap, lap);
}

/** Une nef traverse l'écran, loin de toute règle du jeu. */
export function drawShip(ctx: CanvasRenderingContext2D, v: SeaView, px: number, time: number, lap: number): void {
  const t = (time % lap) / lap;
  const row = Math.floor(time / lap);
  const y = v.h * (0.12 + hash2(row, 1, 8) * 0.76) + Math.round(Math.sin(time * 1.4)) * px;
  const ltr = row % 2 === 0;
  const x = (ltr ? t : 1 - t) * (v.w + 60 * px) - 30 * px;
  blit(ctx, ship(), x, y, px, !ltr);
}

/** Mouettes, au-dessus de tout le reste. */
export function drawGulls(ctx: CanvasRenderingContext2D, v: SeaView, px: number, time: number): void {
  for (let k = 0; k < 3; k++) {
    const lap = 38 + k * 9;
    const t = ((time + k * 17) % lap) / lap;
    const row = Math.floor((time + k * 17) / lap);
    const y = v.h * (0.08 + hash2(row, k, 9) * 0.7) + Math.sin(time * 0.9 + k * 2) * 8 * px;
    const x = t * (v.w + 40 * px) - 20 * px;
    blit(ctx, gull(Math.floor(time * (4 + k)) % 5 === 0 ? 1 : 0), x, y, px);
  }
}
