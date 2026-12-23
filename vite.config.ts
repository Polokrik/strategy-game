import { defineConfig } from "vite";
import { slimFonts } from "./vite.fonts";

// Chemins relatifs : le jeu fonctionne à la racine d'un domaine comme dans un sous-dossier.
export default defineConfig({ base: "./", plugins: [slimFonts()] });
