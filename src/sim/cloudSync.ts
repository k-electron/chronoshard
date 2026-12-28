import { ASPECT_ORDER, SANCTUM_UPGRADE_ORDER } from "./content/aspects";
import { mergeRunHistories } from "./runHistory";
import { type StorageLike, migrateSave, validateSave } from "./save";
import type { AspectId, SanctumSave, SanctumUpgradeId } from "./types";

export type CloudSyncProviderId = "none" | "puter" | "d1";

export interface CloudSaveEnvelope {
  readonly schemaVersion: 1;
  readonly revision: number;
  readonly saveId: string;
  readonly updatedAt: string;
  readonly deviceLabel: string;
  readonly save: SanctumSave;
}

export interface SyncMeta {
  provider: CloudSyncProviderId;
  username: string | null;
  baseRevision: number;
  lastSaveId: string | null;
  lastSyncedAt: string | null;
  autoSyncOptIn: boolean;
}

export interface SaveDiffSummary {
  readonly callsign: string;
  readonly chronodust: number;
  readonly victories: number;
  readonly totalRuns: number;
  readonly bestScore: number;
  readonly bestAscension: number;
  readonly aspectsUnlocked: number;
  readonly loadoutsUnlocked: number;
  readonly upgradeLevels: number;
  readonly tutorialCompleted: boolean;
  readonly revision: number;
  readonly updatedAt: string | null;
}

export type CloudSyncDecision =
  | { readonly action: "upload_local" }
  | { readonly action: "download_cloud"; readonly remote: CloudSaveEnvelope }
  | { readonly action: "up_to_date"; readonly remote: CloudSaveEnvelope }
  | {
      readonly action: "conflict";
      readonly localSummary: SaveDiffSummary;
      readonly remoteSummary: SaveDiffSummary;
      readonly remote: CloudSaveEnvelope;
      readonly reason: string;
    };

export const SYNC_META_STORAGE_KEY = "chronoshard_sync_meta_v1";

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function createDefaultSyncMeta(): SyncMeta {
  return {
    provider: "none",
    username: null,
    baseRevision: 0,
    lastSaveId: null,
    lastSyncedAt: null,
    autoSyncOptIn: false,
  };
}

export function loadSyncMeta(storage?: StorageLike): SyncMeta {
  if (!storage) return createDefaultSyncMeta();
  const raw = storage.getItem(SYNC_META_STORAGE_KEY);
  if (!raw) return createDefaultSyncMeta();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return createDefaultSyncMeta();
    const provider: CloudSyncProviderId =
      parsed.provider === "puter" || parsed.provider === "d1" ? parsed.provider : "none";
    const baseRevision =
      typeof parsed.baseRevision === "number" &&
      Number.isFinite(parsed.baseRevision) &&
      parsed.baseRevision >= 0
        ? Math.floor(parsed.baseRevision)
        : 0;
    return {
      provider,
      username: typeof parsed.username === "string" ? parsed.username.slice(0, 64) : null,
      baseRevision,
      lastSaveId: typeof parsed.lastSaveId === "string" ? parsed.lastSaveId.slice(0, 96) : null,
      lastSyncedAt:
        typeof parsed.lastSyncedAt === "string" ? parsed.lastSyncedAt.slice(0, 48) : null,
      autoSyncOptIn: parsed.autoSyncOptIn === true,
    };
  } catch {
    return createDefaultSyncMeta();
  }
}

export function persistSyncMeta(meta: SyncMeta, storage?: StorageLike): void {
  if (!storage) return;
  storage.setItem(SYNC_META_STORAGE_KEY, JSON.stringify(meta));
}

function sumUpgradeLevels(save: SanctumSave): number {
  let total = 0;
  for (const id of SANCTUM_UPGRADE_ORDER) {
    total += save.upgrades[id] ?? 0;
  }
  return total;
}

export function hasMeaningfulProgress(save: SanctumSave): boolean {
  return (
    save.totalRuns > 0 ||
    save.victories > 0 ||
    save.chronodust > 0 ||
    save.bestScore > 0 ||
    save.bestAscension > 0 ||
    save.unlockedAspects.length > 1 ||
    save.unlockedLoadouts.length > 3 ||
    save.tutorialCompleted ||
    sumUpgradeLevels(save) > 0
  );
}

/**
 * Compare progression-significant fields between two SanctumSaves so trivial metadata
 * differences (such as profileId or key ordering) never trigger spurious conflicts.
 */
export function areSavesProgressEquivalent(a: SanctumSave, b: SanctumSave): boolean {
  if (
    a.callsign !== b.callsign ||
    a.chronodust !== b.chronodust ||
    a.totalRuns !== b.totalRuns ||
    a.victories !== b.victories ||
    a.bestScore !== b.bestScore ||
    a.bestAscension !== b.bestAscension ||
    a.selectedAspect !== b.selectedAspect ||
    a.selectedAscension !== b.selectedAscension ||
    a.tutorialCompleted !== b.tutorialCompleted
  ) {
    return false;
  }

  const aspectsA = [...a.unlockedAspects].sort().join(",");
  const aspectsB = [...b.unlockedAspects].sort().join(",");
  if (aspectsA !== aspectsB) return false;

  const loadoutsA = [...a.unlockedLoadouts].sort().join(",");
  const loadoutsB = [...b.unlockedLoadouts].sort().join(",");
  if (loadoutsA !== loadoutsB) return false;

  for (const aspect of ASPECT_ORDER) {
    if (a.selectedLoadouts[aspect] !== b.selectedLoadouts[aspect]) return false;
  }

  for (const id of SANCTUM_UPGRADE_ORDER) {
    if ((a.upgrades[id] ?? 0) !== (b.upgrades[id] ?? 0)) return false;
  }

  return true;
}

export function summarizeSave(
  save: SanctumSave,
  revision = 0,
  updatedAt: string | null = null,
): SaveDiffSummary {
  return {
    callsign: save.callsign,
    chronodust: save.chronodust,
    victories: save.victories,
    totalRuns: save.totalRuns,
    bestScore: save.bestScore,
    bestAscension: save.bestAscension,
    aspectsUnlocked: save.unlockedAspects.length,
    loadoutsUnlocked: save.unlockedLoadouts.length,
    upgradeLevels: sumUpgradeLevels(save),
    tutorialCompleted: save.tutorialCompleted,
    revision,
    updatedAt,
  };
}

export function buildCloudEnvelope(
  save: SanctumSave,
  revision: number,
  saveId: string,
  updatedAt: string,
  deviceLabel = "Web Browser",
): CloudSaveEnvelope {
  return {
    schemaVersion: 1,
    revision: Math.max(1, Math.floor(revision)),
    saveId,
    updatedAt,
    deviceLabel,
    save,
  };
}

/**
 * Defensively parse either a CloudSaveEnvelope or a legacy raw SanctumSave payload
 * (stored as a JSON string or object) and run migrateSave + validateSave.
 */
export function parseCloudEnvelope(raw: unknown): CloudSaveEnvelope | null {
  if (raw === null || raw === undefined) return null;

  let decoded: unknown = raw;
  if (typeof raw === "string") {
    if (raw.trim().length === 0) return null;
    try {
      decoded = JSON.parse(raw);
    } catch {
      return null;
    }
  }

  if (!isRecord(decoded)) return null;

  try {
    if ("save" in decoded && isRecord(decoded.save)) {
      const migrated = migrateSave(decoded.save);
      if (!validateSave(migrated)) return null;
      const revision =
        typeof decoded.revision === "number" &&
        Number.isFinite(decoded.revision) &&
        decoded.revision >= 1
          ? Math.floor(decoded.revision)
          : 1;
      const saveId =
        typeof decoded.saveId === "string" && decoded.saveId.length > 0
          ? decoded.saveId.slice(0, 96)
          : "legacy_cloud_save";
      const updatedAt =
        typeof decoded.updatedAt === "string" && decoded.updatedAt.length > 0
          ? decoded.updatedAt.slice(0, 48)
          : new Date(0).toISOString();
      const deviceLabel =
        typeof decoded.deviceLabel === "string" && decoded.deviceLabel.length > 0
          ? decoded.deviceLabel.slice(0, 48)
          : "Unknown Device";
      return {
        schemaVersion: 1,
        revision,
        saveId,
        updatedAt,
        deviceLabel,
        save: migrated,
      };
    }

    // Legacy raw SanctumSave payload fallback
    const migrated = migrateSave(decoded);
    if (!validateSave(migrated)) return null;
    return {
      schemaVersion: 1,
      revision: 1,
      saveId: "legacy_raw_save",
      updatedAt: new Date(0).toISOString(),
      deviceLabel: "Cloud Save",
      save: migrated,
    };
  } catch {
    return null;
  }
}

/**
 * Determine whether to upload local, download cloud, stay idle, or ask the player
 * to resolve a save conflict.
 */
export function evaluateCloudSync(
  localSave: SanctumSave,
  syncMeta: SyncMeta,
  remote: CloudSaveEnvelope | null,
): CloudSyncDecision {
  if (!remote) {
    return { action: "upload_local" };
  }

  const equivalent = areSavesProgressEquivalent(localSave, remote.save);
  if (equivalent) {
    return { action: "up_to_date", remote };
  }

  if (syncMeta.lastSaveId && syncMeta.lastSaveId === remote.saveId) {
    // Cloud matches the exact snapshot we last synced, so local changes are strictly ahead
    return { action: "upload_local" };
  }

  const localHasProgress = hasMeaningfulProgress(localSave);
  const remoteHasProgress = hasMeaningfulProgress(remote.save);

  if (!localHasProgress && remoteHasProgress) {
    return { action: "download_cloud", remote };
  }
  if (localHasProgress && !remoteHasProgress) {
    return { action: "upload_local" };
  }

  const localSummary = summarizeSave(localSave, syncMeta.baseRevision, syncMeta.lastSyncedAt);
  const remoteSummary = summarizeSave(remote.save, remote.revision, remote.updatedAt);

  const reason =
    syncMeta.baseRevision > 0 && remote.revision > syncMeta.baseRevision
      ? `Cloud save updated on another device (rev ${remote.revision} vs local base rev ${syncMeta.baseRevision}).`
      : "Both this device and your Puter Cloud account have different saved progress.";

  return {
    action: "conflict",
    localSummary,
    remoteSummary,
    remote,
    reason,
  };
}

/**
 * Monotonic best-of-both merge: keeps all unlocked Aspects/Loadouts, highest upgrade
 * levels, highest scores/ascensions/dust/runs/victories, and local settings/callsign.
 */
export function mergeSavesSmart(local: SanctumSave, remote: SanctumSave): SanctumSave {
  const aspectSet = new Set<AspectId>([
    "chronomancer",
    ...local.unlockedAspects,
    ...remote.unlockedAspects,
  ]);
  const unlockedAspects = ASPECT_ORDER.filter((a) => aspectSet.has(a));

  const loadoutSet = new Set<string>([...local.unlockedLoadouts, ...remote.unlockedLoadouts]);
  const unlockedLoadouts = Array.from(loadoutSet);

  const upgrades: Record<SanctumUpgradeId, number> = { ...local.upgrades };
  for (const id of SANCTUM_UPGRADE_ORDER) {
    upgrades[id] = Math.max(local.upgrades[id] ?? 0, remote.upgrades[id] ?? 0);
  }

  const hints = Array.from(new Set([...local.dismissedHints, ...remote.dismissedHints])).slice(
    0,
    32,
  );

  const mergedRaw: SanctumSave = {
    ...local,
    chronodust: Math.max(local.chronodust, remote.chronodust),
    totalRuns: Math.max(local.totalRuns, remote.totalRuns),
    victories: Math.max(local.victories, remote.victories),
    bestScore: Math.max(local.bestScore, remote.bestScore),
    bestAscension: Math.max(local.bestAscension, remote.bestAscension),
    unlockedAspects,
    unlockedLoadouts,
    selectedLoadouts: { ...local.selectedLoadouts },
    upgrades,
    tutorialCompleted: local.tutorialCompleted || remote.tutorialCompleted,
    dismissedHints: hints,
    settings: { ...local.settings },
    runHistory: mergeRunHistories(local.runHistory, remote.runHistory),
  };

  return migrateSave(mergedRaw);
}
