import { type Sprite, banner, minion } from "./sprites";
import { INK, OWNER } from "./theme";

/** Icônes et personnages de l'interface, dans le même pixel art que la carte, servis en images nettes. */

const PAL: Record<string, string> = {
  o: INK, w: "#ffffff", W: "#dfe8f2", g: "#ffd866", G: "#f5a91a", D: "#a86a00", r: "#ef5a4c", R: "#a8281f", b: "#5aa2ff", B: "#1c4fb4",
  v: "#58b85c", V: "#2f8558", s: "#ffd2a8", S: "#e8ac7e", m: "#c9cede", M: "#8d93a8", k: "#a66b34", K: "#6b4526", p: "#fbf3df", t: "#7fdde0", T: "#2d7ba4", n: "#55586b",
};

const ART = {
  swords: ["ww.......ww", "wmw.....wmw", ".wmw...wmw.", "..wmw.wmw..", "...wmwmw...", "....wmw....", "...wmwmw...", "G.wmw.wmw.G", "GGmw...wmGG", ".GG.....GG.", "kGGG...GGGk", "kk.G...G.kk"],
  castle: ["r.........r", "rr.w.w.w.rr", "w.wwwwwww.w", "wwwwwwwwwww", "wgwwgwgwwgw", "wwwwwwwwwww", "wwwwkkkwwww", "wgwwkkkwwgw", "wwwwkkkwwww"],
  globe: ["...tttvt...", "..ttvvvvtt.", ".ttvvvvtttt", "ttvvvttttvt", "tttvvtttvvv", "ttttvttvvvv", "ttttvvtvvvt", "Ttttvvttvvt", ".TtttvtttvT", "..TTttttTT.", "...TTTTT..."],
  helmet: ["....bbbb...", "..bbwbbbbb.", ".bbwbbbbbbb", ".bwbbbbbbbb", ".bbbbbbbbbb", "GGGGGGGGGGG", ".ssosssoss.", ".sssssssss.", "..sssSsss..", "...sssss..."],
  gear: ["....mm....", ".m.mmmm.m.", ".mmmmmmmm.", "..mmnnmm..", "mmmnoonmmm", "mmmnoonmmm", "..mmnnmm..", ".mmmmmmmm.", ".m.mmmm.m.", "....MM...."],
  coin: ["..gggg..", ".gggwgG.", "ggGGGwgG", "ggGgggGG", "ggGgggGG", "ggGGGGGG", ".ggggGG.", "..GGGG.."],
  flame: ["....r...", "...rr...", "..rrr.r.", ".rrGrrr.", ".rGGGrrr", "rrGggGrr", "rGgwwgGr", "rGgwwgGr", ".rGggGr.", "..rrrr.."],
  play: ["oo......", "oooo....", "oooooo..", "oooooooo", "oooooo..", "oooo....", "oo......"],
  fast: ["oo...oo...", "ooo..ooo..", "oooo.oooo.", "ooooooooooo", "oooo.oooo.", "ooo..ooo..", "oo...oo..."].map((r) => r.padEnd(11, ".")),
  star: ["....g....", "...ggg...", "...ggg...", "ggggwgggg", ".ggwgggG.", "..ggggG..", ".ggggggG.", ".ggG.GgG.", ".GG...GG."],
  starOff: ["....n....", "...nnn...", "...nnn...", "nnnnnnnnn", ".nnnnnnn.", "..nnnnn..", ".nnnnnnn.", ".nnn.nnn.", ".nn...nn."],
  crown: ["g...g...g", "gg.ggg.gg", "ggwgggggg", "gGgGgGgGg", "ggggggggg", "GGGGGGGGG"],
  lock: ["..mmm..", ".m...m.", ".m...m.", "GGGGGGG", "GGgoGGG", "GGgoGGG", "GGGGGGG"],
  scroll: ["ppppppppp", "pnnnnnnpp", "ppppppppp", "pnnnnnppp", "ppppppppp", "pnnnnnnpp", "ppppppppp", "kkkkkkkkk"],
  boots: ["..kkk....", "..kkk....", "..kkk....", "..kkkk...", "..kkkkkk.", ".kkkkkkkk", "KKKKKKKKK"],
  wheat: ["...g.g...", "..ggGgg..", "...gGg...", ".ggGGGgg.", "..ggGgg..", ".ggGGGgg.", "...gGg...", "....V....", "....V...."],
  wall: ["mm.mm.mmm", "mm.mm.mmm", "mmmmmmmmm", "MMmMMmMMm", "mmmmmmmmm", "mMMmMMmMM", "mmmmmmmmm", "MMmMMmMMm"],
  hammer: ["..mmmm...", ".mmmmmm..", ".MMkkMM..", "...kk....", "...kk....", "...kk....", "...kk....", "...KK...."],
  council: ["..ss.ss..", "..ss.ss..", ".bbbrrrr.", "bbbbrrrrr", "kkkkkkkkk", ".k.....k.", ".k.....k."],
} as const;
export type IconName = keyof typeof ART;

const urls = new Map<string, string>();
/** Dessine des rangées de lettres dans un canvas cerné d'encre. */
function draw(rows: readonly string[], ink = INK): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = rows[0].length + 2;
  c.height = rows.length + 2;
  const g = c.getContext("2d")!;
  const solid = (x: number, y: number): boolean => !!rows[y]?.[x] && rows[y][x] !== ".";
  for (let y = -1; y <= rows.length; y++)
    for (let x = -1; x <= rows[0].length; x++) {
      if (solid(x, y)) g.fillStyle = PAL[rows[y][x]] ?? "#f0f";
      else if (solid(x + 1, y) || solid(x - 1, y) || solid(x, y + 1) || solid(x, y - 1)) g.fillStyle = ink;
      else continue;
      g.fillRect(x + 1, y + 1, 1, 1);
    }
  return c;
}

/** Image nette d'un sprite, à `scale` pixels CSS par pixel d'art. */
export function imageOf(sprite: Sprite, scale: number, key?: string): HTMLImageElement {
  const img = document.createElement("img");
  let url = key ? urls.get(key) : undefined;
  if (!url) {
    url = sprite.toDataURL();
    if (key) urls.set(key, url);
  }
  img.src = url;
  img.alt = "";
  img.className = "px";
  img.width = sprite.width * scale;
  img.height = sprite.height * scale;
  img.draggable = false;
  return img;
}

export const icon = (name: IconName, scale = 2): HTMLImageElement => imageOf(draw(ART[name]), scale, `icon-${name}`);

/** Remplit les éléments `data-icon="nom"` (échelle facultative dans `data-scale`). */
export function fillIcons(root: ParentNode): void {
  for (const el of root.querySelectorAll<HTMLElement>("[data-icon]")) el.replaceChildren(icon(el.dataset.icon as IconName, Number(el.dataset.scale ?? 2)));
}

/* ---------- héros de l'écran de fin ---------- */

const HERO_WIN = [
  "..............kr..........", "....BBBBBBB...krrrr.......", "...BbbbBBBBB..krrrrrrrr...", "..BbbwbBBBBBB.krrgrrrrrr..", "..BbwbbBBBBBB.krgggrrrr...", ".GGGGGGGGGGGGGkrrgrrrrrr..",
  ".GgggggggggggGkrrrrrrrrrr.", "..ssssssssss..k...rrrrr...", "..sswwsswwss..k...........", "..sswosswoss..k...........", "..ssssssssss.ssk..........", "..sSsowwosSs.ssk..........",
  "...ssoooosss.bbk..........", "....ssssss..bbbk..........", "..bbbbbbbbbbbbbk..........", ".bbwbbbbbbbbbb.k..........", ".bbwbbbggbbbb..k..........", "ssbbbbggggbbB..k..........", "ssbbbbbggbbBB..k..........",
  "..bbbbbbbbBBB..k..........", "..KKKKKKKKKKK..k..........", "..bbbbbbbbBBB..k..........", "..kkkk..kkkkk.............", "..KKKKK.KKKKKK............",
];
const HERO_LOSE = [
  "..........................", "....BBBBBBB...............", "...BbbbBBBBB..............", "..BbbwbBBBBBB.............", "..BbwbbBBBBBB.............", ".GGGGGGGGGGGGG............",
  ".GgggggggggggG............", "..ssssssssss..............", "..soossssoos..............", "..ssossssoss......k.......", "..sstsssssss......k.......", "..sSssooosSs......k.......",
  "...ssossosss......k.......", "....ssssss........krr.....", "..bbbbbbbbbb......krrrr...", ".bbwbbbbbbbbbb....krrrrr..", ".bbwbbbggbbbbbbbsskrrgrr..", "ssbbbbggggbbB...sskrgggr..", "ssbbbbbggbbBB.....krrgrr..",
  "..bbbbbbbbBBB.....krrrrr..", "..KKKKKKKKKKK.....k..rr...", "..bbbbbbbbBBB.....k.......", "..kkkk..kkkkk.....k.......", "..KKKKK.KKKKKK....k.......",
];
export const hero = (won: boolean): HTMLImageElement => imageOf(draw(won ? HERO_WIN : HERO_LOSE), 6, `hero-${won}`);

/** Troupe en marche : une petite animation pour l'accueil et les fiches. */
export const troopFrames = (owner: number): Sprite[] => [0, 1, 2, 3].map((f) => minion(OWNER[owner], f));
export const bannerOf = (owner: number): Sprite => banner(OWNER[owner], 0);

const CONFETTI = ["#ff7a66", "#ffc857", "#5aa2ff", "#c48cf2", "#58b85c", "#ffffff"];
export function launchConfetti(host: HTMLElement): void {
  host.replaceChildren();
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  for (let i = 0; i < 44; i++) {
    const piece = document.createElement("i");
    piece.style.left = `${Math.random() * 100}%`;
    piece.style.background = CONFETTI[i % CONFETTI.length];
    piece.style.animationDuration = `${2.8 + Math.random() * 2.4}s`;
    piece.style.animationDelay = `${-Math.random() * 4}s`;
    host.append(piece);
  }
}
