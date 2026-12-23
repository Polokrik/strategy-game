import type { Plugin } from "vite";

/** Les paquets de polices livrent tout : l'ancien format woff et des alphabets que le jeu n'écrit pas. On ne garde que l'utile. */
export const slimFonts = (): Plugin => ({
  name: "slim-fonts",
  enforce: "pre",
  transform: (code, id) =>
    id.includes("@fontsource")
      ? {
          code: code
            .replace(/@font-face\s*\{[^}]*(hebrew|cyrillic)[^}]*\}/g, "")
            .replace(/,\s*url\([^)]*\.woff\)\s*format\(['"]woff['"]\)/g, ""),
          map: null,
        }
      : null,
});
