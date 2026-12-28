import {
  ASPECT_ORDER,
  LOADOUT_ORDER,
  getAspectDef,
  getAspectLoadoutDef,
  getLoadoutKey,
  getUpgradeCostForLevel,
  getUpgradeDef,
} from "./content/aspects";
import { ACTION_ORDER, isValidKeyCode, resolveKeyBindings } from "./inputBindings";
import { hashSeed } from "./rng";
import { sanitizeRunHistory } from "./runHistory";
import type {
  ActionId,
  AspectId,
  AspectLoadoutId,
  GameSettings,
  RunState,
  RunSummary,
  SanctumSave,
  SanctumUpgradeId,
  ScreenId,
  TouchControlsMode,
} from "./types";

export const SAVE_VERSION = 1;
export const SAVE_STORAGE_KEY = "chronoshard_sanctum_v1";
export const SAVE_BACKUP_KEY = "chronoshard_sanctum_v1_bak";
export const ACTIVE_RUN_STORAGE_KEY = "chronoshard_active_run_v1";
export const ACTIVE_RUN_BACKUP_KEY = "chronoshard_active_run_v1_bak";
export const SAFE_RESUME_SCREENS: readonly ScreenId[] = [
  "map",
  "reward",
  "forge",
  "vault",
  "event",
];

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

const DEFAULT_UPGRADES: Record<SanctumUpgradeId, number> = {
  vitality: 0,
  flux_well: 0,
  prism_edge: 0,
  swift_step: 0,
  fortune: 0,
  chronodust_gain: 0,
};

export const DEFAULT_SETTINGS: GameSettings = {
  masterVolume: 0.72,
  musicVolume: 0.55,
  sfxVolume: 0.85,
  screenShake: 1,
  reduceFlashes: false,
  highContrastTelegraphs: false,
  showInRunHints: true,
  showPerfHud: false,
  postProcessing: true,
  touchControls: "auto",
};

function sanitizeTouchControlsMode(raw: unknown): TouchControlsMode {
  return raw === "on" || raw === "off" || raw === "auto" ? raw : "auto";
}

function sanitizeKeyBindingsPatch(raw: unknown): Partial<Record<ActionId, string>> | undefined {
  if (!isRecord(raw)) return undefined;
  const cleaned: Partial<Record<ActionId, string>> = {};
  let hasAny = false;
  for (const action of ACTION_ORDER) {
    const val = raw[action];
    if (isValidKeyCode(val)) {
      cleaned[action] = val;
      hasAny = true;
    }
  }
  if (!hasAny) return undefined;
  const resolved = resolveKeyBindings(cleaned);
  return { ...resolved };
}

function clampUnit(v: unknown, fallback: number): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return fallback;
  return Math.max(0, Math.min(1, v));
}

function defaultUnlockedLoadouts(): string[] {
  return ASPECT_ORDER.map((aspect) => getLoadoutKey(aspect, "standard"));
}

function defaultSelectedLoadouts(): Record<AspectId, AspectLoadoutId> {
  return {
    chronomancer: "standard",
    pyroclast: "standard",
    aegis: "standard",
  };
}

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
    unlockedLoadouts: defaultUnlockedLoadouts(),
    selectedLoadouts: defaultSelectedLoadouts(),
    upgrades: { ...DEFAULT_UPGRADES },
    selectedAspect: "chronomancer",
    selectedAscension: 0,
    tutorialCompleted: false,
    dismissedHints: [],
    settings: { ...DEFAULT_SETTINGS },
    runHistory: [],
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

  const validLoadouts = new Set<string>(defaultUnlockedLoadouts());
  if (Array.isArray(raw.unlockedLoadouts)) {
    for (const item of raw.unlockedLoadouts) {
      if (typeof item !== "string") continue;
      const [asp, lo] = item.split(":");
      if (
        asp &&
        lo &&
        (ASPECT_ORDER as readonly string[]).includes(asp) &&
        (LOADOUT_ORDER as readonly string[]).includes(lo)
      ) {
        validLoadouts.add(getLoadoutKey(asp as AspectId, lo as AspectLoadoutId));
      }
    }
  }
  base.unlockedLoadouts = Array.from(validLoadouts);

  if (isRecord(raw.selectedLoadouts)) {
    for (const aspect of ASPECT_ORDER) {
      const candidate = raw.selectedLoadouts[aspect];
      if (
        typeof candidate === "string" &&
        (LOADOUT_ORDER as readonly string[]).includes(candidate) &&
        validLoadouts.has(getLoadoutKey(aspect, candidate as AspectLoadoutId))
      ) {
        base.selectedLoadouts[aspect] = candidate as AspectLoadoutId;
      }
    }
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

  base.tutorialCompleted = raw.tutorialCompleted === true;
  if (Array.isArray(raw.dismissedHints)) {
    base.dismissedHints = raw.dismissedHints
      .filter((h): h is string => typeof h === "string" && h.length > 0 && h.length <= 48)
      .slice(0, 32);
  }
  if (isRecord(raw.settings)) {
    const s = raw.settings;
    const keyBindings = sanitizeKeyBindingsPatch(s.keyBindings);
    base.settings = {
      masterVolume: clampUnit(s.masterVolume, DEFAULT_SETTINGS.masterVolume),
      musicVolume: clampUnit(s.musicVolume, DEFAULT_SETTINGS.musicVolume),
      sfxVolume: clampUnit(s.sfxVolume, DEFAULT_SETTINGS.sfxVolume),
      screenShake: clampUnit(s.screenShake, DEFAULT_SETTINGS.screenShake),
      reduceFlashes:
        typeof s.reduceFlashes === "boolean" ? s.reduceFlashes : DEFAULT_SETTINGS.reduceFlashes,
      highContrastTelegraphs:
        typeof s.highContrastTelegraphs === "boolean"
          ? s.highContrastTelegraphs
          : DEFAULT_SETTINGS.highContrastTelegraphs,
      showInRunHints:
        typeof s.showInRunHints === "boolean" ? s.showInRunHints : DEFAULT_SETTINGS.showInRunHints,
      showPerfHud:
        typeof s.showPerfHud === "boolean" ? s.showPerfHud : DEFAULT_SETTINGS.showPerfHud,
      postProcessing:
        typeof s.postProcessing === "boolean" ? s.postProcessing : DEFAULT_SETTINGS.postProcessing,
      touchControls: sanitizeTouchControlsMode(s.touchControls),
      ...(keyBindings ? { keyBindings } : {}),
    };
  }

  base.runHistory = sanitizeRunHistory(raw.runHistory);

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

function tryParseSaveJson(rawStr: string | null): SanctumSave | null {
  if (!rawStr) return null;
  try {
    const parsed: unknown = JSON.parse(rawStr);
    const migrated = migrateSave(parsed);
    return validateSave(migrated) ? migrated : null;
  } catch {
    return null;
  }
}

export function loadSave(storage?: StorageLike): SanctumSave {
  if (!storage) return createDefaultSave();
  const primary = tryParseSaveJson(storage.getItem(SAVE_STORAGE_KEY));
  if (primary) return primary;
  const backup = tryParseSaveJson(storage.getItem(SAVE_BACKUP_KEY));
  if (backup) return backup;
  return createDefaultSave();
}

export function persistSave(save: SanctumSave, storage?: StorageLike): void {
  if (!storage) return;
  const previous = storage.getItem(SAVE_STORAGE_KEY);
  if (previous && tryParseSaveJson(previous) !== null) {
    storage.setItem(SAVE_BACKUP_KEY, previous);
  }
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

export function isLoadoutUnlocked(
  save: SanctumSave,
  aspect: AspectId,
  loadout: AspectLoadoutId,
): boolean {
  if (loadout === "standard") return true;
  return save.unlockedLoadouts.includes(getLoadoutKey(aspect, loadout));
}

export function unlockAspectLoadout(
  save: SanctumSave,
  aspect: AspectId,
  loadout: AspectLoadoutId,
): boolean {
  if (!save.unlockedAspects.includes(aspect)) return false;
  if (isLoadoutUnlocked(save, aspect, loadout)) return true;
  const def = getAspectLoadoutDef(aspect, loadout);
  if (save.chronodust < def.unlockCost) return false;
  save.chronodust -= def.unlockCost;
  save.unlockedLoadouts.push(getLoadoutKey(aspect, loadout));
  save.selectedLoadouts[aspect] = loadout;
  return true;
}

export function selectAspectLoadout(
  save: SanctumSave,
  aspect: AspectId,
  loadout: AspectLoadoutId,
): boolean {
  if (!save.unlockedAspects.includes(aspect)) return false;
  if (!isLoadoutUnlocked(save, aspect, loadout)) return false;
  save.selectedLoadouts[aspect] = loadout;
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

export const TUTORIAL_COMPLETION_DUST = 50;

/**
 * Mark the guided tutorial complete. Grants +50 Chronodust only on the first completion.
 */
export function completeTutorial(save: SanctumSave): boolean {
  if (save.tutorialCompleted) {
    return false;
  }
  save.tutorialCompleted = true;
  save.chronodust += TUTORIAL_COMPLETION_DUST;
  return true;
}

/**
 * Update persistent audio/accessibility/hint settings cleanly.
 */
export function updateSettings(save: SanctumSave, patch: Partial<GameSettings>): void {
  const hasBindingsPatch = "keyBindings" in patch;
  const nextBindings = hasBindingsPatch
    ? patch.keyBindings
      ? sanitizeKeyBindingsPatch(patch.keyBindings)
      : undefined
    : save.settings.keyBindings;

  save.settings = {
    masterVolume:
      patch.masterVolume !== undefined
        ? clampUnit(patch.masterVolume, save.settings.masterVolume)
        : save.settings.masterVolume,
    musicVolume:
      patch.musicVolume !== undefined
        ? clampUnit(patch.musicVolume, save.settings.musicVolume)
        : save.settings.musicVolume,
    sfxVolume:
      patch.sfxVolume !== undefined
        ? clampUnit(patch.sfxVolume, save.settings.sfxVolume)
        : save.settings.sfxVolume,
    screenShake:
      patch.screenShake !== undefined
        ? clampUnit(patch.screenShake, save.settings.screenShake)
        : save.settings.screenShake,
    reduceFlashes:
      patch.reduceFlashes !== undefined ? patch.reduceFlashes : save.settings.reduceFlashes,
    highContrastTelegraphs:
      patch.highContrastTelegraphs !== undefined
        ? patch.highContrastTelegraphs
        : save.settings.highContrastTelegraphs,
    showInRunHints:
      patch.showInRunHints !== undefined ? patch.showInRunHints : save.settings.showInRunHints,
    showPerfHud:
      patch.showPerfHud !== undefined ? patch.showPerfHud : (save.settings.showPerfHud ?? false),
    postProcessing:
      patch.postProcessing !== undefined
        ? patch.postProcessing
        : (save.settings.postProcessing ?? true),
    touchControls:
      patch.touchControls !== undefined
        ? sanitizeTouchControlsMode(patch.touchControls)
        : (save.settings.touchControls ?? "auto"),
    ...(nextBindings ? { keyBindings: nextBindings } : {}),
  };
}

function tryParseActiveRunJson(rawStr: string | null): RunState | null {
  if (!rawStr) return null;
  try {
    const parsed: unknown = JSON.parse(rawStr);
    if (!isRecord(parsed)) return null;
    if (parsed.mode !== "standard" && parsed.mode !== "daily") return null;
    if (
      typeof parsed.screen !== "string" ||
      !SAFE_RESUME_SCREENS.includes(parsed.screen as ScreenId)
    ) {
      return null;
    }
    if (typeof parsed.seed !== "number" || !Number.isFinite(parsed.seed)) return null;
    if (typeof parsed.act !== "number" || parsed.act < 1 || parsed.act > 3) return null;
    if (typeof parsed.hp !== "number" || !Number.isFinite(parsed.hp) || parsed.hp <= 0) return null;
    if (typeof parsed.maxHp !== "number" || !Number.isFinite(parsed.maxHp) || parsed.maxHp <= 0) {
      return null;
    }
    if (!Array.isArray(parsed.deck) || !Array.isArray(parsed.relics)) return null;
    if (
      !isRecord(parsed.map) ||
      !Array.isArray(parsed.map.nodes) ||
      parsed.map.nodes.length === 0
    ) {
      return null;
    }
    if (!Array.isArray(parsed.mapsByAct) || parsed.mapsByAct.length < 1) return null;
    if (parsed.summary !== null && parsed.summary !== undefined) return null;
    return { ...(parsed as unknown as RunState), arena: null };
  } catch {
    return null;
  }
}

export function clearActiveRun(storage?: StorageLike): void {
  if (!storage) return;
  if (typeof storage.removeItem === "function") {
    storage.removeItem(ACTIVE_RUN_STORAGE_KEY);
    storage.removeItem(ACTIVE_RUN_BACKUP_KEY);
  } else {
    storage.setItem(ACTIVE_RUN_STORAGE_KEY, "");
    storage.setItem(ACTIVE_RUN_BACKUP_KEY, "");
  }
}

/**
 * Snapshot a live outer-loop run (map, reward, forge, vault, or event) safely with .bak backup.
 * Strips any transient arena state so resumes always start cleanly at a safe boundary.
 */
export function persistActiveRun(run: RunState | null, storage?: StorageLike): boolean {
  if (!storage) return false;
  if (run === null) {
    clearActiveRun(storage);
    return false;
  }
  if (
    run.mode === "tutorial" ||
    !SAFE_RESUME_SCREENS.includes(run.screen) ||
    run.hp <= 0 ||
    run.summary !== null
  ) {
    return false;
  }
  const previous = storage.getItem(ACTIVE_RUN_STORAGE_KEY);
  if (previous && tryParseActiveRunJson(previous) !== null) {
    storage.setItem(ACTIVE_RUN_BACKUP_KEY, previous);
  }
  const snapshot: RunState = { ...run, arena: null };
  storage.setItem(ACTIVE_RUN_STORAGE_KEY, JSON.stringify(snapshot));
  return true;
}

export function loadActiveRun(storage?: StorageLike): RunState | null {
  if (!storage) return null;
  const primary = tryParseActiveRunJson(storage.getItem(ACTIVE_RUN_STORAGE_KEY));
  if (primary) return primary;
  const backup = tryParseActiveRunJson(storage.getItem(ACTIVE_RUN_BACKUP_KEY));
  if (backup) return backup;
  return null;
}
