/** Un air : accords par mesure, mélodie en croches (« . » prolonge ou se tait), tempo, percussions. */
export interface Tune {
  bpm: number;
  drums: boolean;
  /** [fondamentale de basse, notes de l'arpège] */
  chords: readonly string[];
  melody: readonly string[];
}
export const CHORDS: Record<string, readonly string[]> = {
  Dm: ["D2", "D4", "F4", "A4"],
  C: ["C2", "C4", "E4", "G4"],
  Bb: ["A#1", "D4", "F4", "A#4"],
  F: ["F2", "C4", "F4", "A4"],
  Gm: ["G2", "D4", "G4", "A#4"],
  A: ["A1", "C#4", "E4", "A4"],
};
export const TUNES: Record<"menu" | "battle", Tune> = {
  menu: {
    bpm: 92,
    drums: false,
    chords: ["Dm", "C", "Bb", "C", "Dm", "F", "C", "Dm", "F", "C", "Gm", "Dm", "Bb", "F", "C", "Dm"],
    melody: [
      "D5 . F5 E5 D5 . A4 .", "C5 . E5 D5 C5 . G4 .", "A#4 . D5 C5 A#4 . F4 .", "G4 A4 A#4 C5 D5 . E5 .",
      "F5 . A5 G5 F5 . D5 .", "C5 . F5 E5 F5 . A5 .", "G5 . E5 . C5 D5 E5 .", "D5 . . . - . . .",
      "A5 . G5 F5 . F5 G5 A5", "G5 . E5 . C5 . . .", "A#4 C5 D5 . G5 . F5 .", "F5 . E5 . D5 . . .",
      "D5 . F5 . A#5 . A5 .", "A5 . G5 . F5 . C5 .", "E5 . D5 . C5 . E5 .", "D5 . . . - . . .",
    ],
  },
  battle: {
    bpm: 132,
    drums: true,
    chords: ["Dm", "Dm", "Bb", "C", "Dm", "F", "C", "A", "Dm", "C", "Bb", "F", "Gm", "Dm", "A", "Dm"],
    melody: [
      "D5 D5 - D5 F5 . E5 .", "D5 . C5 . A4 . C5 .", "A#4 A#4 - D5 F5 . D5 .", "C5 . E5 . G5 . E5 .",
      "F5 F5 - F5 A5 . G5 .", "F5 . E5 . C5 . F5 .", "E5 . D5 . C5 . E5 .", "A4 . C#5 . E5 . G5 .",
      "A5 . . F5 G5 A5 . .", "G5 . . E5 F5 G5 . .", "F5 . . D5 E5 F5 . .", "C5 F5 - C5 A4 . C5 .",
      "D5 . G5 . A#5 . A5 .", "A5 . F5 . D5 . F5 .", "E5 . C#5 . A4 . E5 .", "D5 . - . D5 . - .",
    ],
  },
};
const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
/** « A#4 » → fréquence (la 440). */
export function pitch(note: string): number {
  const m = /^([A-G]#?)(\d)$/.exec(note);
  if (!m) throw new Error(`note inconnue : ${note}`);
  return 440 * 2 ** ((NAMES.indexOf(m[1]) + (Number(m[2]) + 1) * 12 - 69) / 12);
}
