import { isValidUtcDateString } from "./daily";

export const RUN_MODES = ["standard", "daily"] as const;
export type RunMode = (typeof RUN_MODES)[number];

export const VALID_ASPECTS = ["chronomancer", "pyroclast", "aegis"] as const;
export type AspectId = (typeof VALID_ASPECTS)[number];

export const MAX_CLOUD_SAVE_BYTES = 32768;
export const MAX_RUN_BODY_BYTES = 32768;
export const MAX_DECK_SIZE = 60;
export const MAX_RELICS_SIZE = 24;
export const MAX_ITEM_ID_LENGTH = 64;
export const MAX_SEED_LENGTH = 64;
export const MAX_SCORE = 10_000_000;
export const MIN_DURATION_MS = 1000;
export const MAX_DURATION_MS = 36_000_000;
export const MAX_ASCENSION = 10;
export const MIN_ACT = 1;
export const MAX_ACT = 3;
export const MIN_FLOOR = 1;
export const MAX_FLOOR = 30;
export const MAX_SAVE_VERSION = 1_000_000;

const CALLSIGN_REGEX = /^[a-zA-Z0-9 _-]{2,18}$/;
const PROFILE_ID_REGEX = /^[a-zA-Z0-9_-]{8,64}$/;
const textEncoder = new TextEncoder();

export interface ValidatedRunSubmission {
  readonly callsign: string;
  readonly mode: RunMode;
  readonly dailyDate: string | null;
  readonly seed: string;
  readonly aspect: AspectId;
  readonly ascension: number;
  readonly score: number;
  readonly actReached: number;
  readonly floorReached: number;
  readonly won: boolean;
  readonly deck: readonly string[];
  readonly relics: readonly string[];
  readonly durationMs: number;
}

export interface ValidatedCloudSave {
  readonly payloadJson: string;
  readonly version: number;
}

export type ValidationResult<T> = { ok: true; data: T } | { ok: false; error: string };

export function stripControlChars(input: string): string {
  let out = "";
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code >= 0x20 && code !== 0x7f) {
      out += input[i];
    }
  }
  return out;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isIntegerInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

export function normalizeCallsign(raw: unknown): ValidationResult<string> {
  if (typeof raw !== "string") {
    return { ok: false, error: "callsign must be a string" };
  }
  const cleaned = stripControlChars(raw).trim();
  if (cleaned.length < 2 || cleaned.length > 18) {
    return { ok: false, error: "callsign must be between 2 and 18 characters" };
  }
  if (!CALLSIGN_REGEX.test(cleaned)) {
    return { ok: false, error: "callsign may only contain letters, numbers, spaces, _, and -" };
  }
  return { ok: true, data: cleaned };
}

export function validateProfileId(raw: string): ValidationResult<string> {
  if (!PROFILE_ID_REGEX.test(raw)) {
    return {
      ok: false,
      error: "profileId must be 8-64 characters matching [a-zA-Z0-9_-]",
    };
  }
  return { ok: true, data: raw };
}

function validateStringArray(
  raw: unknown,
  field: string,
  maxItems: number,
): ValidationResult<string[]> {
  if (!Array.isArray(raw)) {
    return { ok: false, error: `${field} must be an array of strings` };
  }
  if (raw.length > maxItems) {
    return { ok: false, error: `${field} must contain at most ${maxItems} items` };
  }
  const result: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (typeof item !== "string") {
      return { ok: false, error: `${field}[${i}] must be a string` };
    }
    const cleaned = stripControlChars(item).trim();
    if (cleaned.length === 0 || cleaned.length > MAX_ITEM_ID_LENGTH) {
      return {
        ok: false,
        error: `${field}[${i}] must be a non-empty string up to ${MAX_ITEM_ID_LENGTH} characters`,
      };
    }
    result.push(cleaned);
  }
  return { ok: true, data: result };
}

export function validateRunSubmission(raw: unknown): ValidationResult<ValidatedRunSubmission> {
  if (!isPlainObject(raw)) {
    return { ok: false, error: "request body must be a JSON object" };
  }

  const callsignRes = normalizeCallsign(raw.callsign);
  if (!callsignRes.ok) {
    return callsignRes;
  }

  const mode = raw.mode;
  if (mode !== "standard" && mode !== "daily") {
    return { ok: false, error: 'mode must be "standard" or "daily"' };
  }

  let dailyDate: string | null = null;
  if (mode === "daily") {
    if (typeof raw.dailyDate !== "string" || !isValidUtcDateString(raw.dailyDate)) {
      return { ok: false, error: "dailyDate must be a valid YYYY-MM-DD date for daily runs" };
    }
    dailyDate = raw.dailyDate;
  } else if (raw.dailyDate !== undefined && raw.dailyDate !== null) {
    if (typeof raw.dailyDate !== "string" || !isValidUtcDateString(raw.dailyDate)) {
      return { ok: false, error: "dailyDate must be null or a valid YYYY-MM-DD date" };
    }
    dailyDate = null;
  }

  if (typeof raw.seed !== "string") {
    return { ok: false, error: "seed must be a string" };
  }
  const seed = stripControlChars(raw.seed).trim();
  if (seed.length === 0 || seed.length > MAX_SEED_LENGTH) {
    return { ok: false, error: `seed must be between 1 and ${MAX_SEED_LENGTH} characters` };
  }

  const aspect = raw.aspect;
  if (typeof aspect !== "string" || !(VALID_ASPECTS as readonly string[]).includes(aspect)) {
    return { ok: false, error: `aspect must be one of: ${VALID_ASPECTS.join(", ")}` };
  }

  const ascensionRaw = raw.ascension ?? 0;
  if (!isIntegerInRange(ascensionRaw, 0, MAX_ASCENSION)) {
    return { ok: false, error: `ascension must be an integer between 0 and ${MAX_ASCENSION}` };
  }

  if (!isIntegerInRange(raw.score, 0, MAX_SCORE)) {
    return { ok: false, error: `score must be an integer between 0 and ${MAX_SCORE}` };
  }

  if (!isIntegerInRange(raw.actReached, MIN_ACT, MAX_ACT)) {
    return {
      ok: false,
      error: `actReached must be an integer between ${MIN_ACT} and ${MAX_ACT}`,
    };
  }

  if (!isIntegerInRange(raw.floorReached, MIN_FLOOR, MAX_FLOOR)) {
    return {
      ok: false,
      error: `floorReached must be an integer between ${MIN_FLOOR} and ${MAX_FLOOR}`,
    };
  }

  const wonRaw = raw.won ?? false;
  if (typeof wonRaw !== "boolean") {
    return { ok: false, error: "won must be a boolean" };
  }

  if (!isIntegerInRange(raw.durationMs, MIN_DURATION_MS, MAX_DURATION_MS)) {
    return {
      ok: false,
      error: `durationMs must be an integer between ${MIN_DURATION_MS} and ${MAX_DURATION_MS}`,
    };
  }

  const deckRes = validateStringArray(raw.deck, "deck", MAX_DECK_SIZE);
  if (!deckRes.ok) {
    return deckRes;
  }

  const relicsRes = validateStringArray(raw.relics, "relics", MAX_RELICS_SIZE);
  if (!relicsRes.ok) {
    return relicsRes;
  }

  return {
    ok: true,
    data: {
      callsign: callsignRes.data,
      mode,
      dailyDate,
      seed,
      aspect: aspect as AspectId,
      ascension: ascensionRaw,
      score: raw.score,
      actReached: raw.actReached,
      floorReached: raw.floorReached,
      won: wonRaw,
      deck: deckRes.data,
      relics: relicsRes.data,
      durationMs: raw.durationMs,
    },
  };
}

export function validateCloudSaveJson(rawText: string): ValidationResult<ValidatedCloudSave> {
  const byteLength = textEncoder.encode(rawText).byteLength;
  if (byteLength === 0) {
    return { ok: false, error: "save payload cannot be empty" };
  }
  if (byteLength > MAX_CLOUD_SAVE_BYTES) {
    return { ok: false, error: `save payload exceeds ${MAX_CLOUD_SAVE_BYTES} byte limit` };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: "save payload must be valid JSON" };
  }

  if (!isPlainObject(parsed)) {
    return { ok: false, error: "save payload must be a JSON object" };
  }

  let version = 1;
  if (parsed.version !== undefined) {
    if (!isIntegerInRange(parsed.version, 1, MAX_SAVE_VERSION)) {
      return { ok: false, error: `version must be an integer between 1 and ${MAX_SAVE_VERSION}` };
    }
    version = parsed.version;
  }

  return {
    ok: true,
    data: {
      payloadJson: JSON.stringify(parsed),
      version,
    },
  };
}

export function getUtf8ByteLength(value: string): number {
  return textEncoder.encode(value).byteLength;
}
