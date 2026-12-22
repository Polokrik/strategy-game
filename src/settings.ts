import { type Lang, detectLang, setLang } from "./i18n";
import { store } from "./store";

const KEY = "conquete.reglages";

export interface Settings {
  lang: Lang;
  sound: boolean;
  music: boolean;
  haptics: boolean;
}

function load(): Settings {
  const base: Settings = { lang: detectLang(navigator.languages ?? [navigator.language]), sound: true, music: true, haptics: true };
  try {
    const s = JSON.parse(store(KEY) ?? "{}") as Partial<Settings>;
    return { ...base, ...s, lang: s.lang === "fr" || s.lang === "en" ? s.lang : base.lang };
  } catch {
    return base;
  }
}

export const settings: Settings = load();
setLang(settings.lang);

export function change<K extends keyof Settings>(key: K, value: Settings[K]): void {
  settings[key] = value;
  if (key === "lang") setLang(settings.lang);
  store(KEY, JSON.stringify(settings));
}

/** Petit retour tactile, là où l'appareil sait le faire (Android ; iOS l'ignore). */
export function buzz(pattern: number | number[]): void {
  if (settings.haptics && "vibrate" in navigator) navigator.vibrate(pattern);
}
