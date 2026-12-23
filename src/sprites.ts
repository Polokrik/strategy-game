import { mixHex } from "./color";
import { INK, type Tone } from "./theme";

/**
 * Tous les dessins du jeu, en pixel art et sans fichier externe. Un pixel d'art vaut la même taille partout
 * (PX unités monde en bataille), pour que bâtiments, troupes et terrain forment une seule image.
 */

/** Taille d'un pixel d'art, en unités monde de bataille : le terrain est peint à 1 / PX pixels par unité. */
export const PX = 0.5;

export type Sprite = HTMLCanvasElement;
type Paint = (p: Painter) => void;

class Painter {
  constructor(
    private readonly g: CanvasRenderingContext2D,
    readonly w: number,
    readonly h: number,
  ) {}
  /** rectangle plein */
  r(x: number, y: number, w: number, h: number, c: string): this {
    this.g.fillStyle = c;
    this.g.fillRect(x, y, w, h);
    return this;
  }
  /** pixel seul */
  p(x: number, y: number, c: string): this {
    return this.r(x, y, 1, 1, c);
  }
  /** toit en pente : `rows` rangées qui s'élargissent d'un pixel de chaque côté */
  roof(cx: number, y: number, rows: number, top: number, c: string, light: string, shade: string): this {
    for (let i = 0; i < rows; i++) {
      const w = top + i * 2;
      const x = cx - Math.floor(w / 2);
      this.r(x, y + i, w, 1, i % 2 ? c : mixHex(toHex(c), "#000000", 0.08));
      this.r(x, y + i, Math.max(1, Math.floor(w * 0.3)), 1, light);
      this.r(x + w - Math.max(1, Math.floor(w * 0.2)), y + i, Math.max(1, Math.floor(w * 0.2)), 1, shade);
    }
    return this;
  }
  /** motif en lettres : une ligne par rangée, « . » = vide */
  art(rows: readonly string[], pal: Record<string, string>, ox = 0, oy = 0): this {
    rows.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) if (pal[row[x]]) this.p(ox + x, oy + y, pal[row[x]]);
    });
    return this;
  }
}

/** `rgb(r,g,b)` → `#rrggbb` (les mélanges de couleurs rendent du rgb). */
function toHex(c: string): string {
  if (c.startsWith("#")) return c;
  const n = c.match(/\d+/g)!.map(Number);
  return `#${n.slice(0, 3).map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

/** Cerne automatique : tout pixel vide qui touche le dessin devient de l'encre. */
function outline(g: CanvasRenderingContext2D, w: number, h: number, ink: string): void {
  const src = g.getImageData(0, 0, w, h).data;
  const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && src[(y * w + x) * 4 + 3] > 0;
  g.fillStyle = ink;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (!solid(x, y) && (solid(x + 1, y) || solid(x - 1, y) || solid(x, y + 1) || solid(x, y - 1))) g.fillRect(x, y, 1, 1);
}

const cache = new Map<string, Sprite>();
/** Fabrique un sprite une seule fois par clé. Le dessin est posé à (1, 1) : le cerne prend le bord. */
function make(key: string, w: number, h: number, paint: Paint, ink: string | null = INK): Sprite {
  let c = cache.get(key);
  if (!c) {
    c = document.createElement("canvas");
    c.width = w + 2;
    c.height = h + 2;
    const g = c.getContext("2d", { willReadFrequently: true })!;
    g.translate(1, 1);
    paint(new Painter(g, w, h));
    g.setTransform(1, 0, 0, 1, 0, 0);
    if (ink) outline(g, c.width, c.height, ink);
    cache.set(key, c);
  }
  return c;
}

/** Pose un sprite centré, ses pieds en (x, y). `px` : taille d'un pixel d'art. */
export function blit(ctx: CanvasRenderingContext2D, img: Sprite, x: number, y: number, px = PX, flip = false): void {
  const w = img.width * px;
  const h = img.height * px;
  ctx.imageSmoothingEnabled = false;
  if (flip) {
    ctx.save();
    ctx.translate(x, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(img, -w / 2, y - h, w, h);
    ctx.restore();
  } else ctx.drawImage(img, x - w / 2, y - h, w, h);
}

/* ---------- couleurs d'un camp ---------- */

interface Coat {
  fill: string;
  light: string;
  dark: string;
  deep: string;
}
const coatOf = (t: Tone): Coat => ({
  fill: t.fill,
  light: mixHex(t.fill, "#ffffff", 0.35),
  dark: t.dark,
  deep: mixHex(t.dark, INK, 0.4),
});
/** Toits des villages sans maître : le chaume. */
const THATCH: Coat = { fill: "#d9b05e", light: "#efcf86", dark: "#b98a3f", deep: "#8a6430" };

/* ---------- bâtiments ---------- */

const STONE = "#e9e2d0";
const STONE_LIT = "#fbf6e6";
const STONE_SHADE = "#c2b8a2";
const STONE_DEEP = "#968c7a";
const WOOD = "#7a4f2c";
const GLOW = "#ffd866";

const wall = (p: Painter, x: number, y: number, w: number, h: number): void => {
  p.r(x, y, w, h, STONE).r(x, y, 2, h, STONE_LIT).r(x + w - 2, y, 2, h, STONE_SHADE);
};
/** Quelques moellons, pour que les murs ne soient pas des aplats. */
const stones = (p: Painter, pts: readonly (readonly [number, number])[]): void => {
  for (const [x, y] of pts) p.r(x, y, 2, 1, STONE_SHADE);
};
const flag = (p: Painter, x: number, y: number, c: Coat, frame: number): void => {
  p.r(x, y, 1, 7, WOOD);
  const wave = frame % 2;
  p.r(x + 1, y, 3, 3, c.fill).r(x + 4, y + wave, 2, 3, c.fill).r(x + 1, y + 2, 3, 1, c.dark).r(x + 4, y + 2 + wave, 2, 1, c.dark);
};

/** Bâtiment d'un territoire : 1 hameau, 2 bourg, 3 château. `tone` nul : village sans maître. */
export function building(level: 1 | 2 | 3, tone: Tone | null, frame = 0): Sprite {
  const c = tone ? coatOf(tone) : THATCH;
  const f = tone ? frame % 2 : 0;
  const key = `b${level}|${c.fill}|${c.dark}|${f}`;
  if (level === 1)
    return make(key, 19, tone ? 19 : 15, (p) => {
      const o = tone ? 4 : 0;
      wall(p, 3, 8 + o, 13, 7);
      p.roof(9, o + 1, 7, 5, c.dark, c.fill, c.deep);
      p.r(8, 11 + o, 3, 4, WOOD).p(10, 13 + o, GLOW);
      p.r(4, 10 + o, 2, 2, GLOW).r(13, 10 + o, 2, 2, GLOW);
      p.r(13, o + 1, 2, 4, STONE_DEEP);
      if (tone) flag(p, 9, 0, c, f);
    });
  if (level === 2)
    return make(key, 27, tone ? 23 : 21, (p) => {
      const o = tone ? 2 : 0;
      // maison de derrière, plus haute
      wall(p, 2, 9 + o, 11, 12);
      p.roof(7, o + 2, 7, 3, c.dark, c.fill, c.deep);
      p.r(4, 12 + o, 2, 3, GLOW).r(9, 12 + o, 2, 3, GLOW);
      // maison de devant
      wall(p, 11, 13 + o, 14, 8);
      p.roof(18, o + 6, 7, 5, c.dark, c.light, c.deep);
      p.r(16, 16 + o, 4, 5, WOOD).p(18, 18 + o, GLOW);
      p.r(12, 15 + o, 2, 2, GLOW).r(22, 15 + o, 2, 2, GLOW);
      stones(p, [[4, 18 + o], [8, 19 + o]]);
      if (tone) flag(p, 7, 0, c, f);
    });
  return make(key, 33, tone ? 32 : 28, (p) => {
    const o = tone ? 4 : 0;
    // donjon
    wall(p, 11, 7 + o, 11, 14);
    for (const x of [11, 14, 17, 20]) p.r(x, 5 + o, 2, 2, STONE_LIT);
    p.r(11, 7 + o, 11, 1, STONE_DEEP);
    p.r(15, 11 + o, 3, 4, GLOW).r(16, 11 + o, 1, 4, "#f5a91a");
    // tours
    for (const x of [1, 25]) {
      wall(p, x, 13 + o, 7, 15);
      p.roof(x + 3, 6 + o, 7, 1, c.dark, c.fill, c.deep);
      p.r(x + 3, 17 + o, 2, 3, GLOW);
    }
    // courtine et porte
    wall(p, 8, 18 + o, 17, 10);
    for (const x of [8, 12, 16, 20, 23]) p.r(x, 16 + o, 2, 2, STONE_LIT);
    p.r(8, 18 + o, 17, 1, STONE_DEEP);
    p.r(13, 21 + o, 7, 7, WOOD).r(14, 20 + o, 5, 1, WOOD).r(16, 21 + o, 1, 7, "#5b3a1c").r(13, 24 + o, 7, 1, "#5b3a1c");
    stones(p, [[9, 21 + o], [21, 23 + o], [10, 25 + o], [2, 22 + o], [28, 25 + o], [12, 15 + o]]);
    if (tone) {
      flag(p, 16, 1, c, f);
      // tentures aux couleurs du camp
      p.r(10, 20 + o, 2, 5, c.fill).r(21, 20 + o, 2, 5, c.fill).p(10, 25 + o, c.fill).p(22, 25 + o, c.fill);
    }
  });
}

/** Pavois posé devant les bâtiments d'un camp qui a des arbalétriers. */
export const shield = (tone: Tone): Sprite =>
  make(`sh|${tone.fill}`, 7, 9, (p) =>
    p.art(["fffffff", "flllddf", "flfgfdf", "flgggdf", "flfgfdf", "flfffdf", ".flfdf.", "..fdf..", "...f..."], {
      f: tone.dark,
      l: mixHex(tone.fill, "#ffffff", 0.4),
      d: tone.fill,
      g: "#ffd866",
    }),
  );

/* ---------- troupes ---------- */

const SKIN = "#ffd2a8";
const SKIN_SHADE = "#e8ac7e";

const troopPalette = (t: Tone): Record<string, string> => {
  const c = coatOf(t);
  return {
    h: c.dark, l: c.fill, H: c.deep, b: c.fill, B: c.light, d: c.dark,
    s: SKIN, S: SKIN_SHADE, e: INK, w: "#ffffff", m: "#c9cede", M: "#8d93a8", k: "#8a5a2b", K: "#5b3a1c",
    n: "#c98a4b", N: "#a66b34", D: "#7a4a22", g: "#ffd866",
  };
};

const FOOT: readonly string[][] = [
  ["...hhhh....", "..hllhhh...", ".hllhhhhh..", ".HHHHHHHH..", "..sesses..m", "..ssssss..k", "...bbbb..k.", "..bBbbbdsk.", ".sbBbbbdk..", "..bbbbbd...", "..dd..dd..."],
  ["...hhhh....", "..hllhhh...", ".hllhhhhh..", ".HHHHHHHH..", "..sesses..m", "..ssssss..k", "...bbbb..k.", "..bBbbbdsk.", ".sbBbbbdk..", "..bbbbbd...", "...dddd...."],
  ["...hhhh....", "..hllhhh...", ".hllhhhhh..", ".HHHHHHHH..", "..sesses.m.", "..ssssss.k.", "...bbbb.k..", "..bBbbbsk..", ".sbBbbbk...", "..bbbbbd...", ".dd....dd.."],
];
/** Fantassin casqué, lance à l'épaule : trois temps de marche. */
export const minion = (tone: Tone, frame: number): Sprite => {
  const f = [0, 1, 2, 1][frame % 4];
  return make(`mi${f}|${tone.fill}`, 11, 11, (p) => p.art(FOOT[f], troopPalette(tone)));
};

const HORSE: readonly string[][] = [
  [
    ".....hhhh.......", "....hllhhh......", "....HHHHHH......", ".....sesse......", ".....sssss..nn..", "....bBbbbd.nnnn.", "....bBbbbdnnNnen", "D..nnbbbbnnnnnn.",
    "DNnnnnddnnnnn...", ".Nnnnnnnnnnn....", ".NNnnnnnnnnn....", "..NN.nn..nnN....", ".NN..n....nN....", ".D...D.....D....",
  ],
  [
    ".....hhhh.......", "....hllhhh......", "....HHHHHH......", ".....sesse......", ".....sssss..nn..", "....bBbbbd.nnnn.", "....bBbbbdnnNnen", ".D.nnbbbbnnnnnn.",
    ".DNnnnddnnnnn...", ".Nnnnnnnnnnn....", ".NNnnnnnnnnn....", "...NNnn.nnN.....", "....NnD.nN......", "....D...D.......",
  ],
];
/** Cavalier : deux foulées. */
export const rider = (tone: Tone, frame: number): Sprite => make(`ri${frame % 2}|${tone.fill}`, 16, 14, (p) => p.art(HORSE[frame % 2], troopPalette(tone)));

/** Canon, tiré en tête de colonne par un camp qui a l'artillerie. */
export const cannon = (tone: Tone): Sprite =>
  make(`ca|${tone.fill}`, 16, 9, (p) =>
    p.art(["...........MMMM.", "........MMMmmmMM", ".....MMMmmmmmMM.", "...MMmmmmmmMM...", "..MmmmmMMMM.....", "..ddddddddddd...", "..kKKk..kKKk....", "..KggK..KggK....", "..kKKk..kKKk...."], troopPalette(tone)),
  );

/* ---------- campagne Monde : trois lignées, six rangs (un par âge) ---------- */

/** Coiffes, posées au-dessus du visage : cheveux, casque, heaume, chapeau, shako, casque rond. */
const HATS: readonly (readonly string[])[] = [
  ["", "", "...kkkkk", "..kkKkkkk", "..gggggg"],
  ["", "....hhhh", "...hllhhh", "..hllhhhhh", "..HHHHHHHH"],
  ["....lll", "...lmmmm", "...mwmmmM", "..mwmmmmmM", "..MMMMMMMM"],
  ["......ww", "...KKKKlw", "...KkKKK", "...dddddd", ".KKKKKKKKKK"],
  ["....gg", "...hhhhhh", "...hlhhhh", "...hhgghh", "..HHHHHHHH"],
  ["", "....VVVV", "...VvVVVV", "..VvVVVVVV", "..dddddddd"],
];
const LEGS: readonly string[] = ["...dd..dd", "....dddd", "..dd....dd"];
/** Armes tenues à droite, en rectangles [x, y, largeur, hauteur, couleur] ; la main est en (9, 9). */
const ARMS: readonly (readonly (readonly [number, number, number, number, string])[])[] = [
  [[10, 2, 1, 10, "k"], [10, 0, 1, 3, "m"]],
  [[10, 4, 1, 5, "m"], [9, 9, 3, 1, "g"], [0, 8, 3, 3, "l"], [1, 9, 1, 1, "w"]],
  [[10, 2, 1, 7, "m"], [11, 2, 1, 6, "M"], [9, 9, 4, 1, "g"], [0, 7, 3, 4, "m"], [1, 8, 1, 2, "h"]],
  [[8, 10, 2, 1, "K"], [9, 9, 1, 1, "K"], [10, 7, 1, 2, "k"], [11, 5, 1, 2, "k"], [12, 3, 1, 2, "M"]],
  [[10, 6, 1, 6, "k"], [10, 3, 1, 3, "M"], [10, 0, 1, 3, "w"]],
  [[6, 9, 3, 2, "K"], [9, 9, 4, 1, "M"], [10, 10, 1, 1, "K"]],
];
const rankOf = (n: number): number => Math.min(6, Math.max(1, Math.round(n))) - 1;
const agePalette = (t: Tone): Record<string, string> => ({ ...troopPalette(t), v: "#8fa36a", V: "#647548" });

/** Fantassin d'un rang donné ; avec `bow`, l'archer du premier âge. */
export const footman = (tone: Tone, frame: number, rank: number, bow = false): Sprite => {
  const f = [0, 1, 2, 1][frame % 4];
  const k = rankOf(rank);
  return make(`fo${k}${f}${bow ? "b" : ""}|${tone.fill}`, 13, 12, (p) => {
    const pal = agePalette(tone);
    p.art(HATS[k], pal);
    p.art(k === 2 ? ["...MeMMeM", "...mmmmmm"] : ["...sesses", "...ssssss"], pal, 0, 5);
    p.art(["....bbbb", "...bBbbbd", "..sbBbbbds", "...bbbbbd"], k === 2 ? { ...pal, B: pal.w, b: pal.m, s: pal.M } : pal, 0, 7);
    p.art([LEGS[f]], pal, 0, 11);
    if (bow) p.art([".kk..", "..wk.", "..w.k", "mkwkk", "..w.k", "..wk.", ".kk.."], pal, 8, 4);
    else for (const [x, y, w, h, c] of ARMS[k]) p.r(x, y, w, h, pal[c]);
  });
};

const STEED: readonly (readonly string[])[] = HORSE.map((rows) => rows.slice(7));
/** Unité montée d'un rang donné : du cheval nu aux blindés. */
export const mount = (tone: Tone, frame: number, rank: number): Sprite => {
  const f = frame % 2;
  const k = rankOf(rank);
  if (k === 5)
    return make(`mo5${f}|${tone.fill}`, 19, 12, (p) => {
      const pal = agePalette(tone);
      p.art(["....bbbbbb", "...bBBBbbbd", "...bbwbbbbdMMMMMMMM", "...dbbbbbbd", "..VVVVVVVVVVVVVV", ".VvvvvvvvvvvvvvVV", ".VVVVVVVVVVVVVVVV", "KKKKKKKKKKKKKKKKKK", f ? "KgKKgKKgKKgKKgKKKK" : "KKgKKgKKgKKgKKgKKK", ".KKKKKKKKKKKKKKKK"], pal, 0, 1);
    });
  return make(`mo${k}${f}|${tone.fill}`, 17, 17, (p) => {
    const pal = agePalette(tone);
    // cheval : bai, puis bardé aux couleurs du camp quand la cavalerie devient lourde
    p.art(["............nn", "...........nnnn", "..........nnNnen"], pal, 0, 7);
    p.art(STEED[f], k === 2 ? { ...pal, n: pal.b, N: pal.d } : pal, 0, 10);
    p.art(HATS[k].slice(k === 0 ? 1 : 0), pal, 1, k === 0 ? 1 : 0);
    p.art(k === 2 ? ["....MeMM", "....mmmm"] : ["....sesse", "....sssss"], pal, 1, 5);
    p.art(["...bBbbbd", "...bBbbbd", "....bbbb"], k === 2 ? { ...pal, b: pal.m, B: pal.w, d: pal.M } : pal, 1, 7);
    if (k === 1 || k === 2) p.r(13, 0, 1, 8, pal.k).r(13, 0, 1, 2, pal.m).r(14, 1, 3, 2, pal.l); // lance à fanion
    if (k >= 3) p.p(11, 6, pal.g).r(12, 3, 1, 3, pal.m).r(13, 1, 1, 2, pal.m); // sabre levé
  });
};

const ENGINES: readonly (readonly string[])[] = [
  [],
  ["..............kk", ".............kMM", "...........kk.MM", ".........kk.....", ".......kkk......", ".....kkK.K......", "...kkK...K......", "..kkkkkkkkkkkk..", "..KKKKKKKKKKKK..", "..kKKk....kKKk..", "..KggK....KggK..", "..kKKk....kKKk.."],
  ["............kk....", "..........kk.w....", "........kk...w....", "......kkk....w....", "....kkKKK...MMM...", "..kkMMK.K...MMM...", "..MMMMK.K.........", "..MMMK...K........", "....KK...KK.......", "...kKkkkkkKk......", "..kkkkkkkkkkkk....", "..KggK....KggK...."],
  ["............MMM.", ".........MMMmmeM", "......MMMgmmmeeM", "...MMMmmmgmmmeeM", "..MmmmwwmgmmmeM.", "..MmmmmmmgmmMM..", "..MMmmmmMMMM....", ".kkkMMMMkkkkk...", ".KkkkkkkkkkkkK..", ".KKK......KKK..."],
  ["...........MMMM.", "........MMMmmmMM", ".....MMMmmmmmMM.", "...MMmmmmmmMM...", "..MmmmmMMMM.....", "..ddddddddddd...", "..kKKk..kKKk....", "..KggK..KggK....", "..kKKk..kKKk...."],
  ["...............MM", ".............MMvM", "...........MMvVM.", ".........MMvVM...", "....VVVMMvVM.....", "...VvvvVVMM......", "...VvvvvvV.......", "...VVVVVVVVV.....", "VVVVMKKKMVVV.....", "....KMggMK.......", "....MKKKKM......."],
];
/** Arme de tir ou de siège d'un rang donné, en tête de colonne. */
export const engine = (tone: Tone, frame: number, rank: number): Sprite => {
  const k = rankOf(rank);
  if (k === 0) return footman(tone, frame, 1, true);
  const rows = ENGINES[k];
  return make(`en${k}|${tone.fill}`, Math.max(...rows.map((r) => r.length)), rows.length, (p) => p.art(rows, agePalette(tone)));
};

/** Bannière du porte-étendard, en tête de chaque colonne. */
export const banner = (tone: Tone, frame: number): Sprite => {
  const c = coatOf(tone);
  const f = frame % 2;
  return make(`ba${f}|${c.fill}`, 9, 14, (p) => {
    p.r(0, 0, 1, 14, WOOD).p(0, 0, GLOW);
    p.r(1, 1, 4, 5, c.fill).r(5, 1 + f, 3, 5, c.fill).r(1, 5, 4, 1, c.dark).r(5, 5 + f, 3, 1, c.dark).r(1, 1, 4, 1, c.light).r(5, 1 + f, 3, 1, c.light);
    p.r(3, 3, 3, 1, "#ffffff").p(4, 2, "#ffffff").p(4, 4, "#ffffff");
  });
};

/** La main qui montre le geste, dans les leçons. */
export const hand = (): Sprite =>
  make("hand", 10, 12, (p) =>
    p.art(["..ww......", "..ww......", "..ww......", "..ww.ww...", "..wwwwwww.", "w.wwwwwwww", "wwwwwwwwww", "wwwwwwwwww", ".wwwwwwwwW", "..wwwwwwWW", "..wwwwwwW.", "...WWWWW.."], { w: "#ffffff", W: "#c9d4e6" }),
  );

/* ---------- décor ---------- */

export type DecorKind = "pine" | "oak" | "rock" | "hill" | "peak" | "crag" | "reed" | "bush" | "stones" | "palm" | "cactus" | "dune" | "fir";
const PINE = ["....l....", "...lgg...", "...lgd...", "..lggdd..", "..lgggd..", ".lgggddd.", "..lggdd..", ".llgggdd.", "lggggdddd", "....k....", "....k...."];
const OAK = ["...llgg...", ".lllgggg..", ".llggggdg.", "llgglggggd", "lgggggggdd", ".gggdgggd.", "..gddddd..", "....kk....", "....kk...."];
const BUSH = [".llgg.", "llgggd", "lggddd", ".gddd."];
const ROCK = ["..lmm..", ".lmmmd.", "lmmmddd", "mmmdddd"];
const STONES = ["..lm...lm..", "..lm...lm..", "..lmd..lmd.", "lm.lmd.lmdl", "lm.lmd.lmdm"];
const HILL = [".....ll.......", "....lmmd......", "...llmmdd.....", "..llmmmmdd.ll.", ".llmmmmmddlmmd", "llmmmmmmmddmmd", "lmmmmmmmmdddmd"];
const PEAK = [
  ".......w..........", "......www.........", ".....wwwWW........", ".....wwwWWd.......", "....wwmWWdd...w...", "...wlmmwWddd.www..", "...llmmmmddddwWWd.", "..llmmmmmdddwwWddd",
  ".lllmmmmmddllmmddd", ".llmmmmmmddlmmmddd", "llmmmmmmmdllmmmddd", "llmmmmmmmdlmmmdddd",
];
const CRAG = ["....w.....", "...wwW....", "..lwwWd...", "..lmmWdw..", ".llmmddwW.", ".lmmmddmdd", "llmmmddmdd", "lmmmmddmdd"];
const REED = ["l..l.", "l.gl.", "lgg.g", ".gg.g", ".gggg"];
const LEAF = { l: "#8fd16a", g: "#4f9e4a", d: "#2f7440", k: "#7a4f2c" };
const LEAF_PINE = { l: "#5fb274", g: "#2f8558", d: "#1f6148", k: "#6b4526" };
const GREY = { l: "#ece6d8", m: "#b8b0a2", d: "#8a8278", w: "#ffffff", W: "#dfe8f2" };

const decor = (key: string, rows: readonly string[], pal: Record<string, string>, ink: string) => ({
  w: rows[0].length + 2,
  h: rows.length + 2,
  img: () => make(`d-${key}`, rows[0].length, rows.length, (p) => p.art(rows, pal), ink),
});
const PALM = [".ll..ll..", "lggllggl.", "l.gggg.l.", ".lgdkggl.", "lg.dk.dg.", "l...k..l.", "....k....", "...kk....", "...k.....", "..kkk...."];
const CACTUS = ["...gg..", "g..gg..", "g..gg.g", "gg.gg.g", ".gggdgg", "...gdd.", "...gg..", "...dd.."];
const DUNE = [".....ll.......", "...llmmdd.....", ".llmmmmmddd.ll", "lmmmmmmmmdddmm"];
export const DECOR: Record<DecorKind, { w: number; h: number; img: () => Sprite }> = {
  pine: decor("pine", PINE, LEAF_PINE, "#1b3f3a"),
  oak: decor("oak", OAK, LEAF, "#234a34"),
  bush: decor("bush", BUSH, LEAF, "#234a34"),
  rock: decor("rock", ROCK, GREY, "#4b4654"),
  hill: decor("hill", HILL, { l: "#c9d79a", m: "#9fb572", d: "#7b9158" }, "#4d5f42"),
  peak: decor("peak", PEAK, GREY, "#4b4654"),
  crag: decor("crag", CRAG, GREY, "#4b4654"),
  reed: decor("reed", REED, LEAF, "#234a34"),
  stones: decor("stones", STONES, GREY, "#4b4654"),
  palm: decor("palm", PALM, LEAF, "#234a34"),
  cactus: decor("cactus", CACTUS, LEAF, "#234a34"),
  dune: decor("dune", DUNE, { l: "#fbeec4", m: "#e9cf8f", d: "#c9a45f" }, "#8f6f3c"),
  fir: decor("fir", PINE, { ...LEAF_PINE, l: "#ffffff", g: "#8fbfb0" }, "#1b3f3a"),
};

/* ---------- la mer ---------- */

const GULL: readonly string[][] = [["w.....w", ".ww.ww.", "...w..."], ["...w...", ".wwwww.", "w.....w"]];
export const gull = (frame: number): Sprite => make(`gu${frame % 2}`, 7, 3, (p) => p.art(GULL[frame % 2], { w: "#ffffff" }), "rgba(30,60,90,0.45)");

const SHIP = ["......k......", "......kwww...", "...wwwkwwww..", "..wwwwkwwwww.", ".wwrwwkwwrww.", ".wrrrwkwrrrw.", "..wrwwkwwrw..", "......k......", "k.....k....kk", "kKKKKKKKKKKk.", ".kKKKKKKKKk..", "..kkkkkkkk..."];
/** Une nef qui croise au large. */
export const ship = (): Sprite => make("ship", 13, 12, (p) => p.art(SHIP, { k: "#7a4f2c", K: "#a66b34", w: "#fbf6e6", r: "#e5483c" }));
