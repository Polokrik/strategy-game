import { FACTION, OWNER, type Tone, UNCLAIMED } from "../theme";
import { bond } from "./diplomacy";
import type { SocietyId, WorldState } from "./state";

const RIVAL_TONES: Tone[] = [OWNER[2], OWNER[3], OWNER[4], FACTION.empire, FACTION.toulouse, { fill: "#8ddb5a", dark: "#356f1c" }, { fill: "#a0a5cf", dark: "#3f4678" }, { fill: "#ff9a4a", dark: "#97470c" }, { fill: "#4db592", dark: "#12523f" }, { fill: "#bf8a5e", dark: "#5e3a1c" }, { fill: "#e2ea62", dark: "#747a0e" }];

/** Couleur d'une société : le joueur est toujours bleu ; les autres gardent la couleur de leur rang de départ. */
export function toneOf(w: WorldState, s: SocietyId | null): Tone {
  if (s === null) return UNCLAIMED;
  if (s === w.player) return OWNER[1];
  return RIVAL_TONES[Math.max(0, w.rivals.indexOf(s)) % RIVAL_TONES.length];
}

/** Cerne d'un peuple qui a un accord avec le joueur : vert pour un allié, blanc pour une trêve. */
export function pactColor(w: WorldState, s: SocietyId | null): string | undefined {
  const pact = s && s !== w.player ? bond(w, w.player, s) : undefined;
  return pact && (pact.kind === "ally" ? "#8fe36a" : "#ffffff");
}
