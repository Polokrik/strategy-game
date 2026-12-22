/** Hasard et bruit déterministes : mêmes entrées, même dessin (rien ne scintille d'une image à l'autre). */

/** Valeur stable entre 0 et 1 pour un point entier. */
export function hash2(x: number, y: number, seed = 0): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const smooth = (t: number): number => t * t * (3 - 2 * t);

/** Bruit de valeur lissé, entre 0 et 1. Avec `period`, il se répète (pour une tuile sans raccord visible). */
export function noise2(x: number, y: number, seed = 0, period = 0): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = smooth(x - xi);
  const fy = smooth(y - yi);
  const at = (i: number, j: number): number =>
    period ? hash2(((i % period) + period) % period, ((j % period) + period) % period, seed) : hash2(i, j, seed);
  const a = at(xi, yi) + (at(xi + 1, yi) - at(xi, yi)) * fx;
  const b = at(xi, yi + 1) + (at(xi + 1, yi + 1) - at(xi, yi + 1)) * fx;
  return a + (b - a) * fy;
}
