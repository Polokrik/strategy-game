import { type Rgb, mix, rgb } from "../color";
import type { Terrain } from "../terrain";
import { INK, type Tone, UNCLAIMED } from "../theme";
import type { Theatre } from "./state";

/**
 * Le planisphère : la carte vue de loin. À ce grossissement, les sapins, les touffes et les frontières de 133 régions ne sont
 * plus que du bruit. Il ne garde que ce qui se décide de là : quel peuple tient quoi. Un aplat par peuple, une frontière entre
 * deux peuples, une côte ; les terres sans maître ont toutes la même couleur.
 */
export class Atlas {
  readonly W: number;
  readonly H: number;
  readonly canvas = document.createElement("canvas");
  private readonly plot: Int16Array;
  private readonly ctx: CanvasRenderingContext2D;

  /** `res` : pixels par unité de carte ; `pad` : marge de mer autour du théâtre. */
  constructor(
    terrain: Terrain,
    th: Theatre,
    readonly res: number,
    readonly pad: number,
  ) {
    this.W = this.canvas.width = Math.ceil((th.width + 2 * pad) * res);
    this.H = this.canvas.height = Math.ceil((th.height + 2 * pad) * res);
    this.ctx = this.canvas.getContext("2d")!;
    this.plot = new Int16Array(this.W * this.H);
    for (let y = 0; y < this.H; y++) for (let x = 0; x < this.W; x++) this.plot[y * this.W + x] = terrain.plotAt((x + 0.5) / res - pad, (y + 0.5) / res - pad);
  }

  /** `tones` : la couleur du peuple qui tient chaque région, ou null pour les terres sans maître. */
  paint(tones: readonly (Tone | null)[]): void {
    const { W, H, plot } = this;
    const img = this.ctx.createImageData(W, H);
    const ink = rgb(INK);
    const cache = new Map<Tone, { fill: Rgb; lit: Rgb; edge: Rgb }>();
    const paletteOf = (t: Tone) => {
      let p = cache.get(t);
      if (!p) cache.set(t, (p = { fill: rgb(t.fill), lit: mix(rgb(t.fill), [255, 255, 255], 0.35), edge: mix(rgb(t.dark), ink, 0.35) }));
      return p;
    };
    /** couleur du camp en un point, ou null en mer */
    const side = (x: number, y: number): Tone | null => {
      const id = x < 0 || y < 0 || x >= W || y >= H ? -1 : plot[y * W + x];
      return id < 0 ? null : (tones[id] ?? UNCLAIMED);
    };
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const t = side(x, y);
        const i = (y * W + x) * 4;
        if (!t) {
          // un liseré d'écume détache la terre de l'eau
          if (side(x, y - 1) || side(x - 1, y) || side(x + 1, y) || side(x, y + 1)) img.data.set([190, 236, 240, 150], i);
          continue;
        }
        const p = paletteOf(t);
        const below = side(x, y + 1);
        const right = side(x + 1, y);
        const c = below !== t || right !== t ? p.edge : side(x, y - 1) === null ? p.lit : p.fill;
        img.data.set([c[0], c[1], c[2], 255], i);
      }
    this.ctx.putImageData(img, 0, 0);
  }
}
