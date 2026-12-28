import {
  ASPECT_ORDER,
  getAspectDef,
  getUpgradeCostForLevel,
  getUpgradeDef,
} from "./content/aspects";
import { hashSeed } from "./rng";
import type { AspectId, RunSummary, SanctumSave, SanctumUpgradeId } from "./types";

export const SAVE_VERSION = 1;
export const SAVE_STORAGE_KEY = "chronoshard_sanctum_v1";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const DEFAULT_UPGRADES: Record<SanctumUpgradeId, number> = {
  vitality: 0,
  flux_well: 0,
  prism_edge: 0,
  swift_step: 0,
  fortune: 0,
  chronodust_gain: 0,
};

export function createDefaultSave(profileId = "local_default", callsign = "Warden"): SanctumSave {
  return {
    version: SAVE_VERSION,
    profileId,
    callsign,
    chronodust: 0,
    totalRuns: 0,
    victories: 0,
    bestScore: 0,
    bestAscension: 0,
    unlockedAspects: ["chronomancer"],
    upgrades: { ...DEFAULT_UPGRADES },
    selectedAspect: "chronomancer",
    selectedAscension: 0,
  };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function clampInt(v: unknown, min: number, max: number, fallback: number): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(v)));
}

/**
 * Migrate older or partial save objects sequentially up to SAVE_VERSION.
 * Throws if the save comes from a newer build (`version > SAVE_VERSION`).
 */
export function migrateSave(raw: unknown): SanctumSave {
  if (!isRecord(raw)) {
    throw new Error("Invalid save payload: expected object");
  }

  const rawVersion = typeof raw.version === "number" ? Math.floor(raw.version) : 0;
  if (rawVersion > SAVE_VERSION) {
    throw new Error(`Newer save version ${rawVersion} is not supported (max ${SAVE_VERSION})`);
  }

  // v0 -> v1 migration (fills defaults for legacy/partial shapes)
  const base = createDefaultSave(
    typeof raw.profileId === "string" && raw.profileId.length > 0
      ? raw.profileId.slice(0, 64)
      : "local_default",
    typeof raw.callsign === "string" && raw.callsign.trim().length > 0
      ? raw.callsign.trim().slice(0, 24)
      : "Warden",
  );

  base.chronodust = clampInt(raw.chronodust, 0, 9999999, 0);
  base.totalRuns = clampInt(raw.totalRuns, 0, 999999, 0);
  base.victories = clampInt(raw.victories, 0, 999999, 0);
  base.bestScore = clampInt(raw.bestScore, 0, 999999999, 0);
  base.bestAscension = clampInt(raw.bestAscension, 0, 10, 0);

  if (Array.isArray(raw.unlockedAspects)) {
    const valid = new Set<AspectId>(["chronomancer"]);
    for (const item of raw.unlockedAspects) {
      if (typeof item === "string" && (ASPECT_ORDER as readonly string[]).includes(item)) {
        valid.add(item as AspectId);
      }
    }
    base.unlockedAspects = ASPECT_ORDER.filter((a) => valid.has(a));
  }

  if (isRecord(raw.upgrades)) {
    for (const key of Object.keys(DEFAULT_UPGRADES) as SanctumUpgradeId[]) {
      const def = getUpgradeDef(key);
      base.upgrades[key] = clampInt(raw.upgrades[key], 0, def.maxLevel, 0);
    }
  }

  if (
    typeof raw.selectedAspect === "string" &&
    base.unlockedAspects.includes(raw.selectedAspect as AspectId)
  ) {
    base.selectedAspect = raw.selectedAspect as AspectId;
  } else {
    base.selectedAspect = "chronomancer";
  }

  base.selectedAscension = clampInt(
    raw.selectedAscension,
    0,
    Math.min(10, base.bestAscension + 1),
    0,
  );
  if (base.victories === 0 && base.selectedAscension > 0) {
    base.selectedAscension = 0;
  }

  return base;
}

export function validateSave(save: SanctumSave): boolean {
  if (save.version !== SAVE_VERSION) return false;
  if (!save.profileId || !save.callsign) return false;
  if (save.chronodust < 0 || save.totalRuns < 0 || save.victories < 0) return false;
  if (!save.unlockedAspects.includes("chronomancer")) return false;
  return true;
}

export function serializeSave(save: SanctumSave): string {
  return JSON.stringify(save);
}

export function loadSave(storage?: StorageLike): SanctumSave {
  if (!storage) return createDefaultSave();
  const rawStr = storage.getItem(SAVE_STORAGE_KEY);
  if (!rawStr) return createDefaultSave();
  try {
    const parsed: unknown = JSON.parse(rawStr);
    const migrated = migrateSave(parsed);
    return validateSave(migrated) ? migrated : createDefaultSave();
  } catch {
    return createDefaultSave();
  }
}

export function persistSave(save: SanctumSave, storage?: StorageLike): void {
  if (!storage) return;
  storage.setItem(SAVE_STORAGE_KEY, serializeSave(save));
}

// ── Pure-TS Base64 codec (zero DOM / Node globals required) ───────────────
const B64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function utf8ToBytes(str: string): number[] {
  const bytes: number[] = [];
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0xd800 || code >= 0xe000) {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      i += 1;
      const next = str.charCodeAt(i);
      const cp = 0x10000 + (((code & 0x3ff) << 10) | (next & 0x3ff));
      bytes.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f),
      );
    }
  }
  return bytes;
}

function bytesToUtf8(bytes: readonly number[]): string {
  let out = "";
  for (let i = 0; i < bytes.length; ) {
    const b1 = bytes[i++] ?? 0;
    if (b1 < 0x80) {
      out += String.fromCharCode(b1);
    } else if (b1 < 0xe0) {
      const b2 = bytes[i++] ?? 0;
      out += String.fromCharCode(((b1 & 0x1f) << 6) | (b2 & 0x3f));
    } else if (b1 < 0xf0) {
      const b2 = bytes[i++] ?? 0;
      const b3 = bytes[i++] ?? 0;
      out += String.fromCharCode(((b1 & 0x0f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f));
    } else {
      const b2 = bytes[i++] ?? 0;
      const b3 = bytes[i++] ?? 0;
      const b4 = bytes[i++] ?? 0;
      const cp =
        (((b1 & 0x07) << 18) | ((b2 & 0x3f) << 12) | ((b3 & 0x3f) << 6) | (b4 & 0x3f)) - 0x10000;
      out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
    }
  }
  return out;
}

function encodeBase64(input: string): string {
  const bytes = utf8ToBytes(input);
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b1 = bytes[i] ?? 0;
    const b2 = bytes[i + 1];
    const b3 = bytes[i + 2];
    const n = (b1 << 16) | ((b2 ?? 0) << 8) | (b3 ?? 0);
    out += B64_CHARS.charAt((n >> 18) & 63);
    out += B64_CHARS.charAt((n >> 12) & 63);
    out += b2 === undefined ? "=" : B64_CHARS.charAt((n >> 6) & 63);
    out += b3 === undefined ? "=" : B64_CHARS.charAt(n & 63);
  }
  return out;
}

function decodeBase64(input: string): string {
  const clean = input.replace(/\s+/g, "");
  if (clean.length === 0 || clean.length % 4 !== 0) {
    throw new Error("Invalid base64 length");
  }
  const bytes: number[] = [];
  for (let i = 0; i < clean.length; i += 4) {
    const c1 = B64_CHARS.indexOf(clean.charAt(i));
    const c2 = B64_CHARS.indexOf(clean.charAt(i + 1));
    const ch3 = clean.charAt(i + 2);
    const ch4 = clean.charAt(i + 3);
    const c3 = ch3 === "=" ? 0 : B64_CHARS.indexOf(ch3);
    const c4 = ch4 === "=" ? 0 : B64_CHARS.indexOf(ch4);
    if (c1 < 0 || c2 < 0 || (ch3 !== "=" && c3 < 0) || (ch4 !== "=" && c4 < 0)) {
      throw new Error("Invalid base64 character");
    }
    const n = (c1 << 18) | (c2 << 12) | (c3 << 6) | c4;
    bytes.push((n >> 16) & 255);
    if (ch3 !== "=") bytes.push((n >> 8) & 255);
    if (ch4 !== "=") bytes.push(n & 255);
  }
  return bytesToUtf8(bytes);
}

function computeChecksum(json: string): string {
  return hashSeed(`CS_SAVE_CHK:${json}`).toString(16).padStart(8, "0");
}

/**
 * Export save as a portable base64 code with an embedded integrity checksum.
 */
export function exportSaveCode(save: SanctumSave): string {
  const json = serializeSave(save);
  const checksum = computeChecksum(json);
  return `CS1:${checksum}:${encodeBase64(json)}`;
}

/**
 * Import a save code exported by `exportSaveCode`, verifying checksum & schema version.
 */
export function importSaveCode(code: string): SanctumSave {
  const trimmed = code.trim();
  const parts = trimmed.split(":");
  if (parts.length !== 3 || parts[0] !== "CS1") {
    throw new Error("Invalid save code format");
  }
  const expectedChecksum = parts[1] as string;
  const payload = parts[2] as string;
  const json = decodeBase64(payload);
  const actualChecksum = computeChecksum(json);
  if (actualChecksum !== expectedChecksum) {
    throw new Error("Save code integrity check failed (code may be corrupted or tampered)");
  }
  const parsed: unknown = JSON.parse(json);
  const migrated = migrateSave(parsed);
  if (!validateSave(migrated)) {
    throw new Error("Imported save failed validation");
  }
  return migrated;
}

export function getUpgradeLevel(save: SanctumSave, id: SanctumUpgradeId): number {
  return save.upgrades[id] ?? 0;
}

export function getUpgradeCost(save: SanctumSave, id: SanctumUpgradeId): number {
  return getUpgradeCostForLevel(id, getUpgradeLevel(save, id));
}

export function purchaseUpgrade(save: SanctumSave, id: SanctumUpgradeId): boolean {
  const def = getUpgradeDef(id);
  const level = getUpgradeLevel(save, id);
  if (level >= def.maxLevel) return false;
  const cost = getUpgradeCostForLevel(id, level);
  if (save.chronodust < cost) return false;
  save.chronodust -= cost;
  save.upgrades[id] = level + 1;
  return true;
}

export function unlockAspect(save: SanctumSave, aspect: AspectId): boolean {
  if (save.unlockedAspects.includes(aspect)) return true;
  const def = getAspectDef(aspect);
  if (save.chronodust < def.unlockCost) return false;
  save.chronodust -= def.unlockCost;
  save.unlockedAspects.push(aspect);
  save.selectedAspect = aspect;
  return true;
}

export function selectAspect(save: SanctumSave, aspect: AspectId): boolean {
  if (!save.unlockedAspects.includes(aspect)) return false;
  save.selectedAspect = aspect;
  return true;
}

export function selectAscension(save: SanctumSave, tier: number): boolean {
  const maxAllowed = save.victories > 0 ? Math.min(10, save.bestAscension + 1) : 0;
  if (tier < 0 || tier > maxAllowed) return false;
  save.selectedAscension = tier;
  return true;
}

/**
 * Record completed run results into persistent Sanctum save profile.
 */
export function recordRunResult(save: SanctumSave, summary: RunSummary): void {
  save.totalRuns += 1;
  save.chronodust += summary.chronodustEarned;
  if (summary.score > save.bestScore) {
    save.bestScore = summary.score;
  }
  if (summary.won) {
    save.victories += 1;
    if (summary.ascension > save.bestAscension) {
      save.bestAscension = summary.ascension;
    } else if (save.victories === 1 && save.bestAscension === 0 && summary.ascension === 0) {
      // First win unlocks Ascension 1 (maxAllowed becomes bestAscension + 1 = 1)
      save.bestAscension = 0;
    }
  }
}
