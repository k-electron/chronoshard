import { describe, expect, it } from "vitest";
import {
  createRng,
  deriveSeed,
  getDailySeed,
  hashSeed,
  shuffle,
  weightedPick,
} from "../../src/sim/rng";

describe("PRNG & Daily Seeds", () => {
  it("produces identical sequences for the same seed", () => {
    const a = createRng(123456);
    const b = createRng(123456);
    const seqA = Array.from({ length: 10 }, () => a.next());
    const seqB = Array.from({ length: 10 }, () => b.next());
    expect(seqA).toEqual(seqB);
  });

  it("supports snapshot and restore of internal state", () => {
    const rng = createRng(999);
    rng.next();
    rng.next();
    const snap = rng.getState();
    const expected = [rng.next(), rng.next(), rng.next()];
    rng.setState(snap);
    expect([rng.next(), rng.next(), rng.next()]).toEqual(expected);
  });

  it("hashes strings deterministically to unsigned 32-bit ints", () => {
    const h1 = hashSeed("CHRONOSHARD_ALPHA");
    const h2 = hashSeed("CHRONOSHARD_ALPHA");
    const h3 = hashSeed("CHRONOSHARD_BETA");
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
    expect(h1).toBeGreaterThanOrEqual(0);
    expect(h1).toBeLessThanOrEqual(0xffffffff);
  });

  it("derives independent sub-seeds for different labels", () => {
    const root = 424242;
    expect(deriveSeed(root, "act_1_map")).toBe(deriveSeed(root, "act_1_map"));
    expect(deriveSeed(root, "act_1_map")).not.toBe(deriveSeed(root, "act_2_map"));
    expect(deriveSeed(root, "arena")).not.toBe(deriveSeed(root, "loot"));
  });

  it("produces deterministic daily seeds and modifiers per UTC date", () => {
    const d1 = getDailySeed("2026-12-28");
    const d2 = getDailySeed("2026-12-28");
    const d3 = getDailySeed("2026-12-29");
    expect(d1).toEqual(d2);
    expect(d1.seed).not.toBe(d3.seed);
    expect(d1.modifierId.length).toBeGreaterThan(0);
    expect(d1.modifierName.length).toBeGreaterThan(0);
  });

  it("shuffles uniformly (chi-square check on 4-card deck over 24,000 shuffles)", () => {
    const rng = createRng(2026);
    const counts = new Map<string, number>();
    const trials = 24000;
    for (let i = 0; i < trials; i += 1) {
      const key = shuffle([0, 1, 2, 3], rng).join(",");
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    expect(counts.size).toBe(24);
    const expected = trials / 24; // 1000
    let chiSquare = 0;
    for (const c of counts.values()) {
      chiSquare += (c - expected) ** 2 / expected;
    }
    // Critical value for df=23 at p=0.01 is ~41.64
    expect(chiSquare).toBeLessThan(41.64);
  });

  it("picks items according to relative weights", () => {
    const rng = createRng(777);
    let common = 0;
    let mythic = 0;
    for (let i = 0; i < 2000; i += 1) {
      const res = weightedPick(
        [
          { item: "common", weight: 90 },
          { item: "mythic", weight: 10 },
        ],
        rng,
      );
      if (res === "common") common += 1;
      else mythic += 1;
    }
    expect(common).toBeGreaterThan(1650);
    expect(mythic).toBeGreaterThan(120);
    expect(mythic).toBeLessThan(280);
  });
});
