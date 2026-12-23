import { t } from "../i18n";
import { type PactKind, type Pact, REGIONS, type RegionId, type SocietyId, type WorldState, draw, regionsOf, societies, societyName, theatreOf } from "./state";

/*
 * Accords entre peuples. Tout est une HYPOTHÈSE DE JEU. Les réponses ne sont pas tirées au sort : le joueur voit d'avance
 * si un peuple accepterait, et sinon pourquoi, pour que la diplomatie se prépare au lieu de se deviner.
 */

export const TRUCE_TURNS = 8;
/** Accords du joueur en même temps, trêves et alliances confondues : au-delà, il n'aurait plus personne à craindre. */
export const MAX_PACTS = 3;
/** Part des troupes voisines de la cible qu'un allié fait peser dans un combat. */
export const SUPPORT = 0.3;
export const GIFT = 10;
const GIFT_TRUST = 18;
const TRUCE_MOOD = 10;
const ALLY_MOOD = 35;
/** Part des régions à partir de laquelle les autres se liguent contre un peuple. */
const LEADER_SHARE = 0.2;
/** Un peuple propose une trêve un peu avant d'accepter celle qu'on lui demanderait : c'est lui qui a quelque chose à y gagner. */
const OFFER_MOOD = -5;
const ASK_EVERY = 6;

const same = (p: Pact, a: SocietyId, b: SocietyId): boolean => (p.a === a && p.b === b) || (p.a === b && p.b === a);
export const bond = (w: WorldState, a: SocietyId, b: SocietyId): Pact | undefined => w.pacts.find((p) => same(p, a, b));
/** Vrai si les deux peuples ne peuvent pas s'attaquer. Personne n'a d'accord avec les communautés locales. */
export const bound = (w: WorldState, a: SocietyId, b: SocietyId | null): boolean => b !== null && w.pacts.length > 0 && bond(w, a, b) !== undefined;
export const alliesOf = (w: WorldState, s: SocietyId): SocietyId[] => w.pacts.filter((p) => p.kind === "ally" && (p.a === s || p.b === s)).map((p) => (p.a === s ? p.b : p.a));

/** Renfort des alliés de `s` dans un combat pour `target` : ceux qui touchent la région et n'ont pas d'accord avec l'ennemi. */
export function supportOf(w: WorldState, s: SocietyId, target: RegionId, against: SocietyId | null): number {
  if (!w.pacts.length) return 0;
  let n = 0;
  for (const a of alliesOf(w, s)) if (a !== against && !bound(w, a, against)) for (const id of REGIONS[target].neighbors) if (w.owner[id] === a) n += w.troops[id];
  return Math.floor(n * SUPPORT);
}

/** Accords en cours du joueur. */
export const pactsOf = (w: WorldState): Pact[] => w.pacts.filter((p) => p.a === w.player || p.b === w.player);

export const trustOf = (w: WorldState, s: SocietyId): number => w.trust[s] ?? 0;
const feel = (w: WorldState, s: SocietyId, n: number): void => void (w.trust[s] = Math.max(-100, Math.min(100, trustOf(w, s) + n)));
/** Vrai si les terres des deux peuples se touchent. */
export const touching = (w: WorldState, a: SocietyId, b: SocietyId): boolean => regionsOf(w, a).some((id) => REGIONS[id].neighbors.some((n) => w.owner[n] === b));

/** Le peuple que les autres craignent, s'il tient assez de terres. */
export function leaderOf(w: WorldState): SocietyId | null {
  const top = societies(w).map((s) => ({ s, n: regionsOf(w, s).length })).sort((a, b) => b.n - a.n)[0];
  return top && top.n >= theatreOf(w).regions.length * LEADER_SHARE ? top.s : null;
}

/** Crainte qu'inspire le joueur quand il approche de son but : elle finit par peser plus que l'amitié. */
const fearOf = (w: WorldState): number => Math.max(0, regionsOf(w, w.player).length / theatreOf(w).goal - 0.45) * 130;

/** Disposition d'un peuple envers le joueur : la confiance, un ennemi commun, le respect, moins la crainte. */
export function moodOf(w: WorldState, s: SocietyId): number {
  const mine = regionsOf(w, w.player).length;
  const theirs = regionsOf(w, s).length;
  const common = societies(w).some((x) => x !== s && x !== w.player && !bound(w, x, s) && !bound(w, x, w.player) && touching(w, x, s) && touching(w, x, w.player));
  return Math.round(trustOf(w, s) + (common ? 15 : 0) + (mine >= theirs ? 8 : theirs > 2 * mine ? -15 : 0) - fearOf(w));
}

/** Pourquoi un peuple refuserait ; null s'il accepterait. */
export type Refusal = "far" | "first" | "full" | "fear" | "cold";
export function refusalOf(w: WorldState, s: SocietyId, kind: PactKind): Refusal | null {
  const now = bond(w, w.player, s);
  if (!now && !touching(w, s, w.player)) return "far";
  if (kind === "ally" && now?.kind !== "truce") return "first";
  if (!now && pactsOf(w).length >= MAX_PACTS) return "full";
  const mood = moodOf(w, s);
  const need = kind === "ally" ? ALLY_MOOD : TRUCE_MOOD;
  if (mood >= need) return null;
  return mood + fearOf(w) >= need ? "fear" : "cold";
}

/** Conclut ou remplace un accord. Une alliance entre deux autres peuples s'éteint d'elle-même ; celle du joueur dure. */
function sign(w: WorldState, a: SocietyId, b: SocietyId, kind: PactKind): void {
  w.pacts = w.pacts.filter((p) => !same(p, a, b));
  const until = kind === "truce" ? w.turn + TRUCE_TURNS : a === w.player || b === w.player ? undefined : w.turn + TRUCE_TURNS * 2;
  w.pacts.push(until === undefined ? { a, b, kind } : { a, b, kind, until });
}

export const canTalk = (w: WorldState): boolean => w.status === "playing" && w.raids.length === 0;
export function propose(w: WorldState, s: SocietyId, kind: PactKind): boolean {
  if (!canTalk(w) || s === w.player || regionsOf(w, s).length === 0 || refusalOf(w, s, kind) !== null) return false;
  if (bond(w, w.player, s)?.kind === kind) return false;
  sign(w, w.player, s, kind);
  w.offers = w.offers.filter((o) => o.from !== s);
  return true;
}
/** Offre du savoir à un peuple : il en profite vraiment, et s'en souvient. */
export function gift(w: WorldState, s: SocietyId): boolean {
  const [me, them] = [w.lore[w.player], w.lore[s]];
  if (!canTalk(w) || !me || !them || me.points < GIFT) return false;
  me.points -= GIFT;
  them.points += GIFT;
  feel(w, s, GIFT_TRUST);
  return true;
}
/** Rompt un accord : il tient encore jusqu'au tour suivant, et tout le monde s'en souvient. */
export function breakPact(w: WorldState, s: SocietyId): boolean {
  const p = bond(w, w.player, s);
  if (!canTalk(w) || !p || (p.until !== undefined && p.until <= w.turn + 1)) return false;
  p.kind = "truce";
  p.until = w.turn + 1;
  for (const x of w.rivals) feel(w, x, x === s ? -40 : -10);
  return true;
}
export function answer(w: WorldState, yes: boolean): boolean {
  const o = w.offers.shift();
  if (!o) return false;
  if (yes) sign(w, w.player, o.from, o.kind);
  else feel(w, o.from, -4);
  return true;
}
/** Le joueur vient d'attaquer ce peuple : sa confiance tombe, celle de ses ennemis monte un peu. */
export function soured(w: WorldState, victim: SocietyId | null): void {
  if (victim === null) return;
  for (const x of w.rivals) if (x === victim) feel(w, x, -25);
    else if (!bound(w, x, victim) && touching(w, x, victim)) feel(w, x, 4);
}

/** Fin de tour : les accords arrivent à terme, les autres peuples s'entendent entre eux, et l'un d'eux peut s'adresser au joueur. */
export function diplomacyTurn(w: WorldState): string[] {
  const lines: string[] = [];
  const alive = new Set(societies(w));
  const ended = w.pacts.filter((p) => p.until !== undefined && p.until <= w.turn && alive.has(p.a) && alive.has(p.b));
  w.pacts = w.pacts.filter((p) => alive.has(p.a) && alive.has(p.b) && !(p.until !== undefined && p.until <= w.turn));
  for (const p of ended) if (p.a === w.player || p.b === w.player) lines.push(t("world.log.truceEnd", { who: societyName(p.a === w.player ? p.b : p.a) }));
  for (const s of w.rivals) {
    const kind = bond(w, w.player, s)?.kind;
    const now = trustOf(w, s);
    feel(w, s, kind === "ally" ? 3 : kind === "truce" ? 2 : now < 0 ? 1 : now > 0 ? -1 : 0);
  }

  // deux voisins sans accord s'entendent parfois ; face à un peuple dominant, ils s'allient plus volontiers
  const others = [...alive].filter((s) => s !== w.player).sort();
  const leader = leaderOf(w);
  const a = others[Math.floor(draw(w) * others.length)];
  const roll = draw(w);
  if (a && a !== leader) {
    const b = others.find((x) => x !== a && x !== leader && !bound(w, a, x) && touching(w, a, x));
    if (b && leader && roll < 0.35) {
      sign(w, a, b, "ally");
      lines.push(t("world.log.league", { a: societyName(a), b: societyName(b), who: leader === w.player ? t("world.you") : societyName(leader) }));
    } else if (b && roll < 0.12) sign(w, a, b, "truce");
  }

  w.offers = [];
  if (alive.has(w.player) && !w.raids.length) {
    for (const s of others) {
      const p = bond(w, w.player, s);
      if (w.turn - (w.asked[s] ?? -ASK_EVERY) < ASK_EVERY || p?.kind === "ally" || !touching(w, s, w.player)) continue;
      const kind: PactKind = p && refusalOf(w, s, "ally") === null ? "ally" : "truce";
      if (kind === "truce" && p && p.until! > w.turn + 2) continue; // la trêve en cours a encore de beaux jours
      if (!p && pactsOf(w).length >= MAX_PACTS) continue;
      if ((kind === "ally" ? refusalOf(w, s, kind) !== null : moodOf(w, s) < OFFER_MOOD) || draw(w) > 0.35) continue;
      w.asked[s] = w.turn;
      w.offers.push({ from: s, kind });
      break;
    }
  }
  return lines;
}
