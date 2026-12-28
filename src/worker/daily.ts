export interface DailyModifier {
  readonly id: string;
  readonly name: string;
  readonly description: string;
}

export interface DailyChallenge {
  readonly date: string;
  readonly seed: string;
  readonly modifier: DailyModifier;
}

const UTC_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export const DAILY_MODIFIERS: readonly DailyModifier[] = [
  {
    id: "hyperflux",
    name: "Hyperflux",
    description: "+25% Flux regeneration; enemy projectiles move 15% faster.",
  },
  {
    id: "glass_prism",
    name: "Glass Prism",
    description: "Relic cascade multipliers are doubled; start with 15% less max HP.",
  },
  {
    id: "chronostorm",
    name: "Chronostorm",
    description: "Time dilation drops to 3% while stationary; graze radius widened.",
  },
  {
    id: "gilded_vault",
    name: "Gilded Vault",
    description: "Elites drop an extra Rare relic; Vault shops cost 20% more Chronodust.",
  },
  {
    id: "emberwake",
    name: "Emberwake",
    description: "Dash leaves a burning rift; enemies explode on defeat.",
  },
  {
    id: "ironclad",
    name: "Ironclad",
    description: "Start each combat with +12 Shield; enemies gain +15% max HP.",
  },
  {
    id: "overclocked",
    name: "Overclocked",
    description: "Cards cost 1 less Flux during the first 4 seconds of combat.",
  },
] as const;

export function getUtcDateString(date: Date = new Date()): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function isValidUtcDateString(value: string): boolean {
  if (!UTC_DATE_REGEX.test(value)) {
    return false;
  }
  const parts = value.split("-");
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

/** Deterministic FNV-1a 32-bit hash shared conceptually with the simulation client. */
export function fnv1a32(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function getDailyChallenge(dateStr?: string): DailyChallenge {
  const date = dateStr ?? getUtcDateString();
  const seedHash = fnv1a32(`chronoshard:daily:${date}`).toString(16).toUpperCase().padStart(8, "0");
  const compactDate = date.replaceAll("-", "");
  const seed = `CS-${compactDate}-${seedHash}`;

  const modIndex = fnv1a32(`chronoshard:modifier:${date}`) % DAILY_MODIFIERS.length;
  const fallback = DAILY_MODIFIERS[0] as DailyModifier;
  const modifier = DAILY_MODIFIERS[modIndex] ?? fallback;

  return { date, seed, modifier };
}
