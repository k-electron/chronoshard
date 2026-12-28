import type { DailyModifier } from "./types";

/**
 * Deterministic PRNG interface backed by mulberry32.
 * Can snapshot/restore its 32-bit state for exact deterministic replays.
 */
export interface SeededRng {
  /** Returns a float in [0, 1). */
  next(): number;
  /** Returns an integer in [min, max] inclusive. */
  int(min: number, max: number): number;
  /** Returns a float in [min, max). */
  range(min: number, max: number): number;
  /** Returns current 32-bit internal state. */
  getState(): number;
  /** Restores 32-bit internal state. */
  setState(state: number): void;
  /** Derives an independent child RNG from this stream. */
  fork(label?: string): SeededRng;
}

/**
 * FNV-1a 32-bit string hash for deterministic cross-runtime seed conversion.
 */
export function hashSeed(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Derive a deterministic sub-seed from a parent seed and a purpose/floor label.
 * Prevents combat RNG consumption from shifting map/loot/future floor generation.
 */
export function deriveSeed(parentSeed: number, label: string): number {
  const combined = `${parentSeed >>> 0}:${label}`;
  // Mix with SplitMix32 finalizer so adjacent labels scatter widely
  let h = hashSeed(combined);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Create a mulberry32 seeded PRNG instance.
 */
export function createRng(seed: number): SeededRng {
  let state = seed >>> 0;

  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const int = (min: number, max: number): number => {
    const lo = Math.ceil(min);
    const hi = Math.floor(max);
    if (hi <= lo) return lo;
    return lo + Math.floor(next() * (hi - lo + 1));
  };

  const range = (min: number, max: number): number => min + next() * (max - min);

  return {
    next,
    int,
    range,
    getState: () => state >>> 0,
    setState: (nextState: number) => {
      state = nextState >>> 0;
    },
    fork: (label?: string) => {
      if (label !== undefined) {
        return createRng(deriveSeed(state, label));
      }
      const childSeed = (next() * 0xffffffff) >>> 0;
      return createRng(childSeed);
    },
  };
}

/**
 * In-place Fisher-Yates shuffle returning the same array reference.
 * Uses inclusive upper bound 0..i for exact uniformity.
 */
export function shuffleInPlace<T>(items: T[], rng: SeededRng): T[] {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng.next() * (i + 1));
    const tmp = items[i] as T;
    items[i] = items[j] as T;
    items[j] = tmp;
  }
  return items;
}

/**
 * Non-mutating Fisher-Yates shuffle.
 */
export function shuffle<T>(items: readonly T[], rng: SeededRng): T[] {
  const copy = items.slice();
  return shuffleInPlace(copy, rng);
}

/**
 * Pick one item uniformly at random from a non-empty array.
 */
export function pickOne<T>(items: readonly T[], rng: SeededRng): T {
  if (items.length === 0) {
    throw new Error("Cannot pickOne from an empty array");
  }
  const idx = Math.floor(rng.next() * items.length);
  return items[idx] as T;
}

export interface WeightedEntry<T> {
  item: T;
  weight: number;
}

/**
 * Pick one item according to positive relative weights.
 */
export function weightedPick<T>(entries: readonly WeightedEntry<T>[], rng: SeededRng): T {
  if (entries.length === 0) {
    throw new Error("Cannot weightedPick from an empty table");
  }
  let total = 0;
  for (const entry of entries) {
    if (entry.weight > 0) total += entry.weight;
  }
  if (total <= 0) {
    throw new Error("weightedPick requires at least one positive weight");
  }
  const roll = rng.next() * total;
  let acc = 0;
  for (const entry of entries) {
    if (entry.weight <= 0) continue;
    acc += entry.weight;
    if (roll < acc) return entry.item;
  }
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    const entry = entries[i];
    if (entry && entry.weight > 0) return entry.item;
  }
  return (entries[0] as WeightedEntry<T>).item;
}

const DAILY_MODIFIERS: readonly Omit<DailyModifier, "date" | "seed">[] = [
  {
    modifierId: "hyper_dilation",
    modifierName: "Razor Seconds",
    modifierDesc: "Time crawls at 3% speed when still, enemies fire 15% faster projectiles.",
  },
  {
    modifierId: "prism_surge",
    modifierName: "Prism Surge",
    modifierDesc: "Start with +1 bonus Rare relic; enemies have +20% HP.",
  },
  {
    modifierId: "glass_cannon",
    modifierName: "Shattered Glass",
    modifierDesc: "Player deals +35% base damage, but starts with 20% less max HP.",
  },
  {
    modifierId: "flux_overdrive",
    modifierName: "Flux Overdrive",
    modifierDesc: "Flux regenerates 35% faster; elites appear more often.",
  },
  {
    modifierId: "gilded_gauntlet",
    modifierName: "Gilded Gauntlet",
    modifierDesc: "Double gold drops from enemies and rewards; +15% enemy speed.",
  },
  {
    modifierId: "echo_protocol",
    modifierName: "Echo Protocol",
    modifierDesc: "Grazing restores +6 bonus Flux and grants +15% longer combo window.",
  },
];

/**
 * Deterministic daily seed and modifier from a UTC date string (YYYY-MM-DD).
 * Defaults to today's UTC date when omitted.
 */
export function getDailySeed(dateStr?: string): DailyModifier {
  const date = dateStr ?? new Date().toISOString().slice(0, 10);
  const seed = hashSeed(`CHRONOSHARD_DAILY:${date}`);
  const rng = createRng(deriveSeed(seed, "modifier"));
  const chosen = pickOne(DAILY_MODIFIERS, rng);
  return {
    date,
    seed,
    modifierId: chosen.modifierId,
    modifierName: chosen.modifierName,
    modifierDesc: chosen.modifierDesc,
  };
}
