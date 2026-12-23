import { EN } from "./en";
import { FR, type Key } from "./fr";

/**
 * Langue du jeu. Le module ne touche ni au DOM ni au stockage : le moteur et les tests peuvent s'en servir.
 * Le français est la langue de référence ; `en.ts` doit fournir exactement les mêmes clés (vérifié par le typage).
 */
export type Lang = "fr" | "en";
export type { Key };

const DICT: Record<Lang, Record<Key, string>> = { fr: FR, en: EN };
let current: Lang = "fr";

export const lang = (): Lang => current;
export function setLang(l: Lang): void {
  current = l;
}
/** Langue du navigateur : français si l'une des langues préférées l'est avant l'anglais, anglais sinon. */
export function detectLang(preferred: readonly string[]): Lang {
  for (const p of preferred) {
    const base = p.toLowerCase().split("-")[0];
    if (base === "fr" || base === "en") return base;
  }
  return "en";
}

const many = (n: number): boolean => (current === "fr" ? Math.abs(n) >= 2 : Math.abs(n) !== 1);

/**
 * Texte dans la langue courante. `{n}` insère une valeur ; `{n:province|provinces}` choisit le singulier ou le
 * pluriel selon `n` (en français 0 et 1 sont au singulier, en anglais seul 1 l'est).
 */
export function t(key: Key, vars: Readonly<Record<string, string | number>> = {}): string {
  const text = DICT[current][key]
    .replace(/\{(\w+):([^|{}]*)\|([^{}]*)\}/g, (_, k: string, one: string, more: string) => (many(Number(vars[k])) ? more : one))
    .replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ""));
  return current === "fr" ? tight(text) : text;
}
/** En français, la ponctuation double et les guillemets ne se séparent jamais du mot qu'ils touchent. */
export const tight = (s: string): string => s.replace(/ ([!?:;»%])/g, "\u00a0$1").replace(/« /g, "«\u00a0");

/** Donnée écrite dans les deux langues, à côté de ce qu'elle décrit. */
export type Both = Readonly<Record<Lang, string>>;
export const pick = (b: Both): string => (current === "fr" ? tight(b.fr) : b.en);

/** Pourcentage : 5 % / 5%. */
export const percent = (n: number): string => (current === "fr" ? `${n}\u00a0%` : `${n}%`);

/** Nombre décimal à la française ou à l'anglaise : 1,3 / 1.3. */
export const decimal = (n: number): string => (current === "fr" ? String(n).replace(".", ",") : String(n));
