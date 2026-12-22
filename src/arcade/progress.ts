/**
 * Progression de l'onglet Jouer : niveaux, étoiles, pièces, améliorations permanentes, défi du jour. Logique pure
 * (ni écran, ni stockage, ni horloge) : les dates arrivent en argument.
 */
export type UpgradeId = "garrison" | "farms" | "boots" | "walls";

export interface Upgrade {
  id: UpgradeId;
  max: number;
  /** effet par niveau : troupes ajoutées, ou part ajoutée au multiplicateur */
  step: number;
}
export const UPGRADES: readonly Upgrade[] = [
  { id: "garrison", max: 10, step: 2 },
  { id: "farms", max: 10, step: 0.04 },
  { id: "boots", max: 8, step: 0.03 },
  { id: "walls", max: 8, step: 0.04 },
];

export interface Daily {
  /** dernier défi réussi, « AAAA-MM-JJ » */
  last: string | null;
  streak: number;
  /** meilleur résultat du défi `last` */
  time: number;
  stars: number;
}

export interface Progress {
  version: 1;
  /** étoiles gagnées par niveau (indice 0 = niveau 1) ; un niveau absent n'a pas été réussi */
  stars: number[];
  /** meilleur temps par niveau, en secondes */
  best: number[];
  coins: number;
  up: Record<UpgradeId, number>;
  daily: Daily;
}

export const newProgress = (): Progress => ({
  version: 1,
  stars: [],
  best: [],
  coins: 0,
  up: { garrison: 0, farms: 0, boots: 0, walls: 0 },
  daily: { last: null, streak: 0, time: 0, stars: 0 },
});

/** Prochain niveau à jouer (à partir de 1). */
export const nextLevel = (p: Progress): number => p.stars.length + 1;
export const starsOf = (p: Progress, n: number): number => p.stars[n - 1] ?? 0;
export const totalStars = (p: Progress): number => p.stars.reduce((a, b) => a + b, 0);

/* ---------- pièces et améliorations ---------- */

export const STAR_COINS = 15;
export const winCoins = (n: number, boss: boolean): number => (18 + Math.min(42, Math.floor(n * 1.2))) * (boss ? 2 : 1);
/** Rejouer un niveau déjà réussi rapporte peu : c'est l'échelle qui paie. */
export const REPLAY_SHARE = 0.25;

export const upgradeCost = (level: number): number => 40 + 30 * level;
export const costOf = (p: Progress, id: UpgradeId): number | null => {
  const u = UPGRADES.find((x) => x.id === id)!;
  return p.up[id] >= u.max ? null : upgradeCost(p.up[id]);
};
export const canBuy = (p: Progress, id: UpgradeId): boolean => {
  const c = costOf(p, id);
  return c !== null && p.coins >= c;
};
export function buy(p: Progress, id: UpgradeId): boolean {
  const c = costOf(p, id);
  if (c === null || p.coins < c) return false;
  p.coins -= c;
  p.up[id]++;
  return true;
}

export interface Outcome {
  won: boolean;
  seconds: number;
  /** territoires perdus pendant la bataille */
  lost: number;
}
/** Ce qu'il faut faire pour les étoiles, en plus de gagner. */
export interface Goals {
  /** temps à ne pas dépasser, en secondes */
  par: number;
  /** pertes tolérées */
  allow: number;
}
/** Une étoile pour la victoire, une pour la vitesse, une pour avoir tenu ses positions. */
export const starsFor = (o: Outcome, g: Goals): number => (o.won ? 1 + (o.seconds <= g.par ? 1 : 0) + (o.lost <= g.allow ? 1 : 0) : 0);

export interface Reward {
  stars: number;
  /** étoiles gagnées pour la première fois sur ce niveau */
  fresh: number;
  coins: number;
  record: boolean;
  /** le niveau suivant vient de s'ouvrir */
  unlocked: boolean;
}

export function finishLevel(p: Progress, n: number, o: Outcome, g: Goals, boss: boolean): Reward {
  const stars = starsFor(o, g);
  if (!o.won || n > nextLevel(p)) return { stars: 0, fresh: 0, coins: 0, record: false, unlocked: false };
  const before = starsOf(p, n);
  const unlocked = n === nextLevel(p);
  const fresh = Math.max(0, stars - before);
  const base = winCoins(n, boss);
  const coins = Math.round(unlocked ? base : base * REPLAY_SHARE) + fresh * STAR_COINS;
  const record = !unlocked && o.seconds < (p.best[n - 1] ?? Infinity);
  p.stars[n - 1] = Math.max(before, stars);
  p.best[n - 1] = Math.min(p.best[n - 1] ?? Infinity, o.seconds);
  p.coins += coins;
  return { stars, fresh, coins, record, unlocked };
}

/* ---------- rangs ---------- */

/** Niveau à atteindre pour chaque rang. */
export const RANKS = [1, 4, 8, 13, 20, 30, 45, 65, 100] as const;
export const rankIndex = (level: number): number => RANKS.reduce((k, from, i) => (level >= from ? i : k), 0);

/* ---------- défi du jour ---------- */

export const dayKey = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const previousDay = (key: string): string => {
  const [y, m, d] = key.split("-").map(Number);
  return dayKey(new Date(y, m - 1, d - 1, 12));
};
/** Série en cours, vue aujourd'hui : elle tient tant qu'un jour n'a pas été sauté. */
export const streakOn = (p: Progress, today: string): number => (p.daily.last === today || p.daily.last === previousDay(today) ? p.daily.streak : 0);
export const dailyDone = (p: Progress, today: string): boolean => p.daily.last === today;

export function finishDaily(p: Progress, today: string, o: Outcome, g: Goals): Reward {
  const stars = starsFor(o, g);
  if (!o.won) return { stars: 0, fresh: 0, coins: 0, record: false, unlocked: false };
  if (dailyDone(p, today)) {
    const record = o.seconds < p.daily.time;
    const fresh = Math.max(0, stars - p.daily.stars);
    p.daily.time = Math.min(p.daily.time, o.seconds);
    p.daily.stars = Math.max(p.daily.stars, stars);
    p.coins += fresh * STAR_COINS;
    return { stars, fresh, coins: fresh * STAR_COINS, record, unlocked: false };
  }
  const streak = streakOn(p, today) + 1;
  p.daily = { last: today, streak, time: o.seconds, stars };
  const coins = 50 + Math.min(50, 10 * (streak - 1)) + stars * STAR_COINS;
  p.coins += coins;
  return { stars, fresh: stars, coins, record: false, unlocked: true };
}

/* ---------- sauvegarde ---------- */

/** Relit la progression ; `legacy` : indices des chapitres terminés avant l'échelle, repris avec une étoile chacun. */
export function readProgress(raw: string | null, legacy: readonly number[] = []): Progress {
  const fresh = newProgress();
  try {
    const p = raw ? (JSON.parse(raw) as Progress) : null;
    if (p && p.version === 1 && Array.isArray(p.stars) && Number.isFinite(p.coins)) return { ...fresh, ...p, up: { ...fresh.up, ...p.up }, daily: { ...fresh.daily, ...p.daily } };
  } catch {
    /* illisible : on repart de l'ancienne progression, ou de zéro */
  }
  for (let i = 0; legacy.includes(i); i++) {
    fresh.stars.push(1);
    fresh.best.push(Infinity);
    fresh.coins += STAR_COINS;
  }
  return fresh;
}
