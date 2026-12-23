import { t } from "../i18n";

/**
 * Calendrier de la campagne Monde. La durée d'un tour dépend de la période, jamais de la partie (taille du
 * territoire, progrès du joueur). Les dates sont tenues en année astronomique pour que l'arithmétique soit
 * juste : 1 = 1 apr. J.-C., 0 = 1 av. J.-C., -2999 = 3000 av. J.-C. L'affichage, lui, n'a pas d'année zéro.
 */

export const fromBCE = (year: number): number => 1 - year;

/** La partie s'arrête ici : le peuple le plus étendu l'emporte. */
export const LAST_YEAR = 2026;

/**
 * Durée d'un tour, en années, jusqu'à l'année `until` exclue. HYPOTHÈSE D'ÉQUILIBRAGE : chaque période est un âge du jeu et
 * dure dix tours (onze pour le dernier), si bien qu'une partie qui va jusqu'au bout les traverse tous en 61 tours.
 */
export const PERIODS: readonly { until: number; step: number }[] = [
  { until: fromBCE(1000), step: 200 },
  { until: 500, step: 150 },
  { until: 1300, step: 80 },
  { until: 1800, step: 50 },
  { until: 1920, step: 12 },
  { until: LAST_YEAR, step: 10 },
  { until: Infinity, step: 10 },
];

export const START_YEAR = fromBCE(3000);

/**
 * Les six âges du jeu, et l'année qui ouvre chacun. CONVENTION DE JEU : ces techniques ne sont apparues ni partout, ni
 * en même temps. La date ouvre un âge pour tous ; chaque peuple doit ensuite y consacrer son savoir.
 */
export const AGES: readonly number[] = [START_YEAR, ...PERIODS.slice(0, 5).map((p) => p.until)];
/** Rang de l'âge (1 à 6) à cette date. */
export const ageAt = (year: number): number => AGES.filter((from) => year >= from).length;

const periodAt = (year: number) => PERIODS.find((p) => year < p.until)!;

/** Années que couvre le tour qui commence à `year`. */
export const stepAt = (year: number): number => nextYear(year) - year;

/** Date du tour suivant : un tour ne saute jamais par-dessus un changement de période, il s'y arrête. */
export function nextYear(year: number): number {
  const p = periodAt(year);
  return Math.min(year + p.step, p.until);
}

export function formatYear(year: number): string {
  return year <= 0 ? t("world.bce", { n: 1 - year }) : year < 1000 ? t("world.ce", { n: year }) : String(year);
}

/** Nombre de tours pour aller de `from` à `to`. */
export function turnsBetween(from: number, to: number): number {
  let n = 0;
  for (let y = from; y < to; y = nextYear(y)) n++;
  return n;
}
