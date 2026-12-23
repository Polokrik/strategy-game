import { describe, expect, it } from "vitest";
import { CHORDS, TUNES, pitch } from "./tunes";

describe("musique", () => {
  it.each(Object.entries(TUNES))("« %s » : une mesure de mélodie par accord, huit croches, des notes qui existent", (_, tune) => {
    expect(tune.melody).toHaveLength(tune.chords.length);
    for (const c of tune.chords) for (const n of CHORDS[c]) expect(pitch(n)).toBeGreaterThan(40);
    for (const bar of tune.melody) {
      const steps = bar.split(" ");
      expect(steps, bar).toHaveLength(8);
      for (const n of steps) if (n !== "." && n !== "-") expect(pitch(n), n).toBeGreaterThan(200);
    }
  });
  it("le la du diapason sonne à 440 Hz et l'octave double la fréquence", () => {
    expect(pitch("A4")).toBeCloseTo(440);
    expect(pitch("A5")).toBeCloseTo(880);
    expect(() => pitch("H2")).toThrow();
  });
});
