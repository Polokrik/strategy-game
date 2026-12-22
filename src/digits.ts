import { PX } from "./sprites";

/**
 * Chiffres en pixels, dessinés pour être lus d'un coup d'œil sur la carte (dans les polices à pixels toutes faites, le 2
 * et le 8 se confondent). Traits de deux pixels, sept rangées.
 */
const GLYPHS: Record<string, readonly string[]> = {
  "0": [".###.", "##.##", "##.##", "##.##", "##.##", "##.##", ".###."],
  "1": [".##.", "###.", ".##.", ".##.", ".##.", ".##.", "####"],
  "2": ["####.", "...##", "...##", "..##.", ".##..", "##...", "#####"],
  "3": ["####.", "...##", "...##", ".###.", "...##", "...##", "####."],
  "4": ["##.##", "##.##", "##.##", "#####", "...##", "...##", "...##"],
  "5": ["#####", "##...", "####.", "...##", "...##", "...##", "####."],
  "6": [".###.", "##...", "##...", "####.", "##.##", "##.##", ".###."],
  "7": ["#####", "...##", "...##", "..##.", "..##.", ".##..", ".##.."],
  "8": [".###.", "##.##", "##.##", ".###.", "##.##", "##.##", ".###."],
  "9": [".###.", "##.##", "##.##", ".####", "...##", "...##", ".###."],
  "+": ["......", "..##..", "..##..", "######", "..##..", "..##..", "......"],
  "-": ["....", "....", "....", "####", "....", "....", "...."],
  ">": ["##...", ".##..", "..##.", "...##", "..##.", ".##..", "##..."],
  "<": ["...##", "..##.", ".##..", "##...", ".##..", "..##.", "...##"],
  "x": [".....", "##.##", "##.##", ".###.", "##.##", "##.##", "....."],
  "!": ["##", "##", "##", "##", "..", "##", "##"],
  " ": ["..", "..", "..", "..", "..", "..", ".."],
};
const ROWS = 7;

const cache = new Map<string, HTMLCanvasElement>();
/** Un nombre rendu une fois par (texte, couleur, cerne). */
function render(text: string, color: string, edge: string | null): HTMLCanvasElement {
  const key = `${text}|${color}|${edge}`;
  let c = cache.get(key);
  if (c) return c;
  if (cache.size > 900) cache.clear(); // les effectifs défilent : on ne garde pas tout
  const pad = edge ? 1 : 0;
  const w = [...text].reduce((n, ch) => n + (GLYPHS[ch]?.[0].length ?? 3) + 1, -1);
  c = document.createElement("canvas");
  c.width = w + 2 * pad;
  c.height = ROWS + 2 * pad;
  const g = c.getContext("2d")!;
  const cells: [number, number][] = [];
  let x = pad;
  for (const ch of text) {
    const rows = GLYPHS[ch];
    if (rows) rows.forEach((row, y) => [...row].forEach((k, dx) => k === "#" && cells.push([x + dx, y + pad])));
    x += (rows?.[0].length ?? 3) + 1;
  }
  if (edge) {
    g.fillStyle = edge;
    for (const [cx, cy] of cells) g.fillRect(cx - 1, cy - 1, 3, 3);
  }
  g.fillStyle = color;
  for (const [cx, cy] of cells) g.fillRect(cx, cy, 1, 1);
  cache.set(key, c);
  return c;
}

export const digitsWidth = (text: string, px = PX): number => ([...text].reduce((n, ch) => n + (GLYPHS[ch]?.[0].length ?? 3) + 1, -1)) * px;
export const digitsHeight = (px = PX): number => ROWS * px;

/** Écrit un nombre centré sur (x, y). Avec `edge`, il est cerné et se lit sur n'importe quel fond. */
export function drawDigits(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color = "#fff", px = PX, edge: string | null = null): void {
  const img = render(text, color, edge);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, x - (img.width * px) / 2, y - (img.height * px) / 2, img.width * px, img.height * px);
}
