/** Couleurs en composantes, pour peindre pixel par pixel. */
export type Rgb = [number, number, number];

export function rgb(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Mélange de deux couleurs : `t` = 0 donne `a`, 1 donne `b`. */
export const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

export const css = (c: Rgb): string => `rgb(${c.map((v) => Math.round(v)).join(",")})`;
export const mixHex = (a: string, b: string, t: number): string => css(mix(rgb(a), rgb(b), t));
