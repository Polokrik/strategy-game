/**
 * Source unique du style. Le canvas lit ces constantes, le CSS lit les variables
 * `--*` posées par `applyTheme()`. Voir docs/STYLE.md.
 */

export interface Tone {
  /** remplissage du territoire */
  fill: string;
  /** disques, flux de troupes, contours */
  dark: string;
}

/** Un camp = une couleur, jamais réutilisée pour autre chose (0 = neutre). */
export const OWNER: Record<number, Tone> = {
  0: { fill: "#b9d08b", dark: "#5f7a48" },
  1: { fill: "#5aa2ff", dark: "#1c4fb4" },
  2: { fill: "#ff7a66", dark: "#a8281f" },
  3: { fill: "#ffc857", dark: "#a86400" },
  4: { fill: "#c48cf2", dark: "#62289a" },
};
/** Terres sans maître sur les cartes de campagne : un beige, car le vert y est la couleur d'un camp. */
export const UNCLAIMED: Tone = { fill: "#e2d8bd", dark: "#8f8264" };

/** Factions de la campagne : une couleur chacune ; la Couronne est toujours le bleu du joueur. */
export const FACTION: Record<string, Tone> = {
  crown: OWNER[1],
  plantagenets: OWNER[2],
  flandre: OWNER[3],
  empire: { fill: "#7fd6d0", dark: "#1f7a74" },
  toulouse: { fill: "#f5a3c7", dark: "#a8396e" },
  bourgogne: OWNER[4],
  champagne: { fill: "#9fe0a2", dark: "#2f7d38" },
  neutral: UNCLAIMED,
};

/** La mer : assez sombre pour que les terres, claires, s'en détachent d'un coup d'œil. */
export const SEA = {
  deep: "#246a93",
  base: "#2d7ba4",
  wave: "#5fb0cf",
  crest: "#a9e0ea",
  shallow: "#7fdde0",
};

export const INK = "#2b2a3a";
export const GOLD = "#ffc83d";

export const FONT_DISPLAY = '"Lilita One", "Fredoka", system-ui, sans-serif';
/** Chiffres et libellés posés sur les cartes : une police à pixels, comme le reste du dessin. */
export const FONT_NUM = '"Pixelify Sans", "Fredoka", system-ui, sans-serif';
export const FONT_BODY = '"Fredoka", system-ui, sans-serif';

/** Variables CSS de l'habillage (rubans, boutons, panneaux). */
export const UI: Record<string, string> = {
  ink: INK,
  "ink-soft": "#6a5f58",
  paper: "#fcf5e3",
  "paper-2": "#f0e4c8",
  "paper-3": "#d9c8a2",
  "blue-500": "#3f7be0",
  "blue-700": "#2552a8",
  "green-400": "#4cb04a",
  "green-600": "#2c7f31",
  "gold-300": "#ffd866",
  "gold-500": "#f0a21c",
  "gold-700": "#a86400",
  "red-500": "#e2513f",
  "red-700": "#a32c20",
  "night-900": "#222f52",
  "sea-base": SEA.base,
  "sea-deep": SEA.deep,
};

export function applyTheme(): void {
  const root = document.documentElement;
  for (const [k, v] of Object.entries(UI)) root.style.setProperty(`--${k}`, v);
  root.style.setProperty("--font-display", FONT_DISPLAY);
  root.style.setProperty("--font-body", FONT_BODY);
  for (const [id, tone] of Object.entries(OWNER)) {
    root.style.setProperty(`--owner-${id}`, tone.fill);
    root.style.setProperty(`--owner-${id}-dark`, tone.dark);
  }
}
