import { describe, expect, it } from "vitest";
import { sew } from "./terrain";

const N = -1;
const grid = (rows: number[][]) => ({ a: Int16Array.from(rows.flat()), W: rows[0].length, H: rows.length });

describe("couture du terrain", () => {
  it("ferme un interstice d'un pixel entre deux parcelles", () => {
    const { a, W, H } = grid([[0, 0, N, 1, 1], [0, N, 1, 1, 1], [0, 0, N, 1, 1]]);
    sew(a, W, H);
    expect([...a]).not.toContain(N);
    expect(new Set(a)).toEqual(new Set([0, 1]));
  });
  it("laisse la mer ouverte et les vrais bras de mer", () => {
    const { a, W, H } = grid([[0, N, N, N, N, 1], [0, N, N, N, N, 1]]);
    const before = [...a];
    sew(a, W, H);
    expect([...a]).toEqual(before);
    const coast = grid([[0, 0, N, N], [0, 0, N, N]]);
    sew(coast.a, coast.W, coast.H);
    expect([...coast.a]).toEqual([0, 0, N, N, 0, 0, N, N]);
  });
});
