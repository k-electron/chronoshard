import { describe, expect, it } from "vitest";
import {
  SYNC_META_STORAGE_KEY,
  buildCloudEnvelope,
  createDefaultSyncMeta,
  evaluateCloudSync,
  loadSyncMeta,
  mergeSavesSmart,
  parseCloudEnvelope,
  persistSyncMeta,
} from "../../src/sim/cloudSync";
import { getLoadoutKey } from "../../src/sim/content/aspects";
import { getSelectableNodeIds } from "../../src/sim/mapGen";
import { createRun, selectMapNode } from "../../src/sim/run";
import {
  ACTIVE_RUN_BACKUP_KEY,
  ACTIVE_RUN_STORAGE_KEY,
  SAVE_BACKUP_KEY,
  SAVE_STORAGE_KEY,
  type StorageLike,
  clearActiveRun,
  createDefaultSave,
  loadActiveRun,
  loadSave,
  persistActiveRun,
  persistSave,
  validateSave,
} from "../../src/sim/save";
import { createTutorialRun } from "../../src/sim/tutorial";

function createMemoryStorage(): StorageLike & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

function makePopulatedSave(
  profileId: string,
  callsign: string,
  overrides: {
    chronodust?: number;
    totalRuns?: number;
    victories?: number;
    bestScore?: number;
    bestAscension?: number;
    tutorialCompleted?: boolean;
  } = {},
) {
  const save = createDefaultSave(profileId, callsign);
  save.chronodust = overrides.chronodust ?? 180;
  save.totalRuns = overrides.totalRuns ?? 4;
  save.victories = overrides.victories ?? 1;
  save.bestScore = overrides.bestScore ?? 3200;
  save.bestAscension = overrides.bestAscension ?? 0;
  save.tutorialCompleted = overrides.tutorialCompleted ?? true;
  return save;
}

describe("Crash-safe save .bak recovery", () => {
  it("recovers save A from SAVE_BACKUP_KEY when primary SAVE_STORAGE_KEY is corrupted", () => {
    const storage = createMemoryStorage();

    const saveA = makePopulatedSave("prof_a", "ChronoA", {
      chronodust: 120,
      totalRuns: 2,
      bestScore: 1500,
    });
    const saveB = makePopulatedSave("prof_b", "ChronoB", {
      chronodust: 450,
      totalRuns: 7,
      bestScore: 5400,
    });

    persistSave(saveA, storage);
    expect(storage.getItem(SAVE_BACKUP_KEY)).toBeNull();

    persistSave(saveB, storage);
    expect(storage.getItem(SAVE_BACKUP_KEY)).not.toBeNull();
    expect(loadSave(storage).callsign).toBe("ChronoB");

    // Simulate crash leaving truncated JSON in the primary slot
    storage.setItem(SAVE_STORAGE_KEY, '{"version":1,"profileId":"prof_b","chronodu');

    const recovered = loadSave(storage);
    expect(recovered).toEqual(saveA);
  });

  it("does not overwrite a valid backup with corrupted primary JSON on persist", () => {
    const storage = createMemoryStorage();
    const saveA = makePopulatedSave("prof_a", "SafeA", { chronodust: 90 });
    persistSave(saveA, storage);

    const saveB = makePopulatedSave("prof_b", "SafeB", { chronodust: 210 });
    persistSave(saveB, storage);

    // Corrupt primary before next write
    storage.setItem(SAVE_STORAGE_KEY, "{truncated");
    const saveC = makePopulatedSave("prof_c", "SafeC", { chronodust: 330 });
    persistSave(saveC, storage);

    expect(JSON.parse(storage.getItem(SAVE_BACKUP_KEY) ?? "{}").callsign).toBe("SafeA");
    storage.setItem(SAVE_STORAGE_KEY, "{broken");
    expect(loadSave(storage)).toEqual(saveA);
  });
});

describe("Mid-run suspend & resume persistence", () => {
  it("persists and resumes a safe outer-loop run with exact state and arena === null", () => {
    const storage = createMemoryStorage();
    const save = makePopulatedSave("prof_run", "Runner", { chronodust: 100 });
    const run = createRun({ seed: "RESUME_SEED_42", save, startTimeMs: 1000 });
    run.gold = 142;
    run.hp = Math.max(10, run.maxHp - 17);
    run.floor = 3;
    run.act = 2;

    // On map screen (safe outer-loop boundary)
    expect(run.screen).toBe("map");
    expect(persistActiveRun(run, storage)).toBe(true);

    const loadedMap = loadActiveRun(storage);
    expect(loadedMap).not.toBeNull();
    expect(loadedMap?.screen).toBe("map");
    expect(loadedMap?.act).toBe(2);
    expect(loadedMap?.floor).toBe(3);
    expect(loadedMap?.deck).toEqual(run.deck);
    expect(loadedMap?.relics).toEqual(run.relics);
    expect(loadedMap?.hp).toBe(run.hp);
    expect(loadedMap?.gold).toBe(142);
    expect(loadedMap?.arena).toBeNull();

    // Also verify another safe outer-loop screen (forge) strips any stale arena snapshot
    const forgeRun = createRun({ seed: "FORGE_SEED_99", save });
    forgeRun.screen = "forge";
    forgeRun.floor = 4;
    forgeRun.hp = Math.max(1, forgeRun.maxHp - 9);
    forgeRun.forgeActionsLeft = 2;

    expect(persistActiveRun(forgeRun, storage)).toBe(true);
    const loadedForge = loadActiveRun(storage);
    expect(loadedForge?.screen).toBe("forge");
    expect(loadedForge?.act).toBe(forgeRun.act);
    expect(loadedForge?.floor).toBe(4);
    expect(loadedForge?.deck).toEqual(forgeRun.deck);
    expect(loadedForge?.relics).toEqual(forgeRun.relics);
    expect(loadedForge?.hp).toBe(forgeRun.hp);
    expect(loadedForge?.forgeActionsLeft).toBe(2);
    expect(loadedForge?.arena).toBeNull();

    // Verify all other safe outer-loop screens are accepted
    for (const screen of ["vault", "event", "reward"] as const) {
      const outerRun = createRun({ seed: `SAFE_${screen}` });
      outerRun.screen = screen;
      expect(persistActiveRun(outerRun, storage)).toBe(true);
      expect(loadActiveRun(storage)?.screen).toBe(screen);
      expect(loadActiveRun(storage)?.arena).toBeNull();
    }
  });

  it("refuses to persist combat, summary, and tutorial runs", () => {
    const storage = createMemoryStorage();

    // Enter a real combat node on the generated map
    const combatRun = createRun({ seed: "NO_SAVE_COMBAT" });
    const selectable = getSelectableNodeIds(
      combatRun.map,
      combatRun.currentNodeId,
      combatRun.visitedNodeIds,
    );
    const firstNode = selectable[0];
    expect(firstNode).toBeDefined();
    if (firstNode) {
      expect(selectMapNode(combatRun, firstNode)).toBe(true);
    }
    expect(combatRun.screen).toBe("combat");
    expect(persistActiveRun(combatRun, storage)).toBe(false);
    expect(storage.getItem(ACTIVE_RUN_STORAGE_KEY)).toBeNull();

    // Summary screen is not resumable
    const summaryRun = createRun({ seed: "NO_SAVE_SUMMARY" });
    summaryRun.screen = "summary";
    expect(persistActiveRun(summaryRun, storage)).toBe(false);
    expect(storage.getItem(ACTIVE_RUN_STORAGE_KEY)).toBeNull();

    // Tutorial mode is not resumable even if screen is set to map
    const tutorialRun = createTutorialRun();
    tutorialRun.screen = "map";
    expect(tutorialRun.mode).toBe("tutorial");
    expect(persistActiveRun(tutorialRun, storage)).toBe(false);
    expect(storage.getItem(ACTIVE_RUN_STORAGE_KEY)).toBeNull();
  });

  it("falls back to ACTIVE_RUN_BACKUP_KEY when primary active run is corrupted", () => {
    const storage = createMemoryStorage();

    const runA = createRun({ seed: "BACKUP_RUN_A" });
    runA.screen = "map";
    runA.hp = 61;
    runA.floor = 2;

    const runB = createRun({ seed: "BACKUP_RUN_B" });
    runB.screen = "event";
    runB.hp = 48;
    runB.floor = 5;

    expect(persistActiveRun(runA, storage)).toBe(true);
    expect(persistActiveRun(runB, storage)).toBe(true);
    expect(storage.getItem(ACTIVE_RUN_BACKUP_KEY)).not.toBeNull();

    storage.setItem(ACTIVE_RUN_STORAGE_KEY, '{"mode":"standard","screen":"ev');
    const recovered = loadActiveRun(storage);
    expect(recovered).not.toBeNull();
    expect(recovered?.seed).toBe(runA.seed);
    expect(recovered?.screen).toBe("map");
    expect(recovered?.hp).toBe(61);
    expect(recovered?.floor).toBe(2);
    expect(recovered?.arena).toBeNull();
  });

  it("clearActiveRun removes both primary and backup storage keys", () => {
    const storage = createMemoryStorage();
    const runA = createRun({ seed: "CLEAR_A" });
    const runB = createRun({ seed: "CLEAR_B" });

    persistActiveRun(runA, storage);
    persistActiveRun(runB, storage);
    expect(storage.getItem(ACTIVE_RUN_STORAGE_KEY)).not.toBeNull();
    expect(storage.getItem(ACTIVE_RUN_BACKUP_KEY)).not.toBeNull();

    clearActiveRun(storage);
    expect(storage.getItem(ACTIVE_RUN_STORAGE_KEY)).toBeNull();
    expect(storage.getItem(ACTIVE_RUN_BACKUP_KEY)).toBeNull();
    expect(loadActiveRun(storage)).toBeNull();
  });
});

describe("Cloud sync decision engine & envelope parsing", () => {
  it("uploads local when cloud is empty", () => {
    const local = makePopulatedSave("local_1", "Pilot");
    const meta = createDefaultSyncMeta();
    expect(evaluateCloudSync(local, meta, null)).toEqual({ action: "upload_local" });
  });

  it("downloads cloud when local is a fresh guest and cloud has progress", () => {
    const freshGuest = createDefaultSave("guest_1", "Warden");
    const cloudSave = makePopulatedSave("cloud_1", "CloudAce", {
      chronodust: 320,
      victories: 2,
      totalRuns: 6,
      bestScore: 7100,
    });
    const remote = buildCloudEnvelope(cloudSave, 3, "save_cloud_3", "2026-12-28T10:00:00.000Z");
    const decision = evaluateCloudSync(freshGuest, createDefaultSyncMeta(), remote);

    expect(decision.action).toBe("download_cloud");
    if (decision.action === "download_cloud") {
      expect(decision.remote.saveId).toBe("save_cloud_3");
    }
  });

  it("returns up_to_date when local and cloud are progress-equivalent", () => {
    const local = makePopulatedSave("local_id_a", "SamePilot", {
      chronodust: 240,
      totalRuns: 5,
      victories: 1,
      bestScore: 4400,
    });
    const remoteSave = makePopulatedSave("different_profile_id", "SamePilot", {
      chronodust: 240,
      totalRuns: 5,
      victories: 1,
      bestScore: 4400,
    });
    const remote = buildCloudEnvelope(remoteSave, 2, "save_eq_2", "2026-12-28T11:00:00.000Z");

    const decision = evaluateCloudSync(local, createDefaultSyncMeta(), remote);
    expect(decision.action).toBe("up_to_date");
  });

  it("uploads local when lastSaveId matches remote.saveId and local has newer progress", () => {
    const local = makePopulatedSave("local_1", "Pilot", {
      chronodust: 500,
      totalRuns: 8,
      victories: 2,
      bestScore: 6800,
    });
    const remoteSave = makePopulatedSave("local_1", "Pilot", {
      chronodust: 300,
      totalRuns: 6,
      victories: 1,
      bestScore: 5100,
    });
    const remote = buildCloudEnvelope(remoteSave, 4, "save_rev_4", "2026-12-28T12:00:00.000Z");
    const meta = {
      ...createDefaultSyncMeta(),
      provider: "puter" as const,
      username: "pilot",
      baseRevision: 4,
      lastSaveId: "save_rev_4",
      lastSyncedAt: "2026-12-28T12:00:00.000Z",
    };

    expect(evaluateCloudSync(local, meta, remote)).toEqual({ action: "upload_local" });
  });

  it("detects conflict with accurate summaries when a guest with progress signs into a populated Puter account", () => {
    const local = makePopulatedSave("guest_local", "GuestHero", {
      chronodust: 140,
      totalRuns: 3,
      victories: 0,
      bestScore: 1900,
    });
    local.upgrades.vitality = 2;

    const remoteSave = makePopulatedSave("puter_acct", "PuterHero", {
      chronodust: 610,
      totalRuns: 11,
      victories: 3,
      bestScore: 9500,
      bestAscension: 2,
    });
    remoteSave.unlockedAspects = ["chronomancer", "pyroclast"];
    remoteSave.upgrades.prism_edge = 3;

    const remote = buildCloudEnvelope(remoteSave, 5, "puter_save_5", "2026-12-28T09:30:00.000Z");
    const meta = {
      ...createDefaultSyncMeta(),
      provider: "puter" as const,
      username: "puter_user",
      baseRevision: 0,
      lastSaveId: null,
    };

    const decision = evaluateCloudSync(local, meta, remote);
    expect(decision.action).toBe("conflict");
    if (decision.action === "conflict") {
      expect(decision.localSummary).toEqual({
        callsign: "GuestHero",
        chronodust: 140,
        victories: 0,
        totalRuns: 3,
        bestScore: 1900,
        bestAscension: 0,
        aspectsUnlocked: 1,
        loadoutsUnlocked: 3,
        upgradeLevels: 2,
        tutorialCompleted: true,
        revision: 0,
        updatedAt: null,
      });
      expect(decision.remoteSummary).toEqual({
        callsign: "PuterHero",
        chronodust: 610,
        victories: 3,
        totalRuns: 11,
        bestScore: 9500,
        bestAscension: 2,
        aspectsUnlocked: 2,
        loadoutsUnlocked: 3,
        upgradeLevels: 3,
        tutorialCompleted: true,
        revision: 5,
        updatedAt: "2026-12-28T09:30:00.000Z",
      });
      expect(decision.reason).toContain("different saved progress");
    }
  });

  it("never silently overwrites on two-device stale revision divergence", () => {
    const local = makePopulatedSave("dev_a", "DualPilot", {
      chronodust: 400,
      totalRuns: 6,
      victories: 1,
      bestScore: 4200,
    });
    const remoteSave = makePopulatedSave("dev_b", "DualPilot", {
      chronodust: 380,
      totalRuns: 7,
      victories: 2,
      bestScore: 4800,
    });
    const remote = buildCloudEnvelope(remoteSave, 3, "save_dev_b_3", "2026-12-28T13:00:00.000Z");
    const meta = {
      ...createDefaultSyncMeta(),
      provider: "puter" as const,
      username: "dual_pilot",
      baseRevision: 2,
      lastSaveId: "save_shared_2",
      lastSyncedAt: "2026-12-28T11:30:00.000Z",
    };

    const decision = evaluateCloudSync(local, meta, remote);
    expect(decision.action).toBe("conflict");
    if (decision.action === "conflict") {
      expect(decision.reason).toContain("rev 3");
      expect(decision.reason).toContain("rev 2");
    }
  });

  it("parses both structured CloudSaveEnvelope and legacy raw SanctumSave JSON strings, rejecting invalid/future payloads", () => {
    const baseSave = makePopulatedSave("env_prof", "EnvelopePilot", { chronodust: 275 });
    const env = buildCloudEnvelope(
      baseSave,
      7,
      "env_save_7",
      "2026-12-28T13:15:00.000Z",
      "Desktop",
    );

    const parsedStructured = parseCloudEnvelope(JSON.stringify(env));
    expect(parsedStructured).not.toBeNull();
    expect(parsedStructured?.revision).toBe(7);
    expect(parsedStructured?.saveId).toBe("env_save_7");
    expect(parsedStructured?.deviceLabel).toBe("Desktop");
    expect(parsedStructured?.save).toEqual(baseSave);

    const parsedLegacy = parseCloudEnvelope(
      JSON.stringify({ callsign: "LegacyCloud", chronodust: 95, totalRuns: 3 }),
    );
    expect(parsedLegacy).not.toBeNull();
    expect(parsedLegacy?.revision).toBe(1);
    expect(parsedLegacy?.saveId).toBe("legacy_raw_save");
    expect(parsedLegacy?.save.callsign).toBe("LegacyCloud");
    expect(parsedLegacy?.save.chronodust).toBe(95);
    expect(parsedLegacy?.save.totalRuns).toBe(3);

    expect(parseCloudEnvelope(null)).toBeNull();
    expect(parseCloudEnvelope("")).toBeNull();
    expect(parseCloudEnvelope("not valid json {{{")).toBeNull();
    expect(parseCloudEnvelope("[]")).toBeNull();
    expect(parseCloudEnvelope(JSON.stringify({ version: 99, callsign: "Future" }))).toBeNull();
    expect(
      parseCloudEnvelope(
        JSON.stringify({
          schemaVersion: 1,
          revision: 2,
          saveId: "future_nested",
          save: { version: 42, callsign: "FutureNested" },
        }),
      ),
    ).toBeNull();
  });

  it("mergeSavesSmart computes monotonic best-of-both merge preserving local identity/settings", () => {
    const local = createDefaultSave("local_prof", "LocalName");
    local.chronodust = 200;
    local.totalRuns = 9;
    local.victories = 1;
    local.bestScore = 3100;
    local.bestAscension = 1;
    local.unlockedAspects = ["chronomancer", "pyroclast"];
    local.unlockedLoadouts = [...local.unlockedLoadouts, getLoadoutKey("pyroclast", "alternate")];
    local.upgrades.vitality = 3;
    local.upgrades.prism_edge = 1;
    local.tutorialCompleted = false;
    local.dismissedHints = ["hint_a", "hint_shared"];
    local.settings.musicVolume = 0.2;
    local.settings.reduceFlashes = true;

    const remote = createDefaultSave("remote_prof", "RemoteName");
    remote.chronodust = 550;
    remote.totalRuns = 6;
    remote.victories = 4;
    remote.bestScore = 8800;
    remote.bestAscension = 3;
    remote.unlockedAspects = ["chronomancer", "aegis"];
    remote.unlockedLoadouts = [...remote.unlockedLoadouts, getLoadoutKey("aegis", "alternate")];
    remote.upgrades.vitality = 1;
    remote.upgrades.prism_edge = 4;
    remote.upgrades.flux_well = 2;
    remote.tutorialCompleted = true;
    remote.dismissedHints = ["hint_shared", "hint_b"];
    remote.settings.musicVolume = 0.9;
    remote.settings.reduceFlashes = false;

    const merged = mergeSavesSmart(local, remote);
    expect(validateSave(merged)).toBe(true);
    expect(merged.callsign).toBe("LocalName");
    expect(merged.profileId).toBe("local_prof");
    expect(merged.settings.musicVolume).toBe(0.2);
    expect(merged.settings.reduceFlashes).toBe(true);
    expect(merged.chronodust).toBe(550);
    expect(merged.totalRuns).toBe(9);
    expect(merged.victories).toBe(4);
    expect(merged.bestScore).toBe(8800);
    expect(merged.bestAscension).toBe(3);
    expect(merged.unlockedAspects).toEqual(["chronomancer", "pyroclast", "aegis"]);
    expect(merged.unlockedLoadouts).toContain(getLoadoutKey("pyroclast", "alternate"));
    expect(merged.unlockedLoadouts).toContain(getLoadoutKey("aegis", "alternate"));
    expect(merged.upgrades.vitality).toBe(3);
    expect(merged.upgrades.prism_edge).toBe(4);
    expect(merged.upgrades.flux_well).toBe(2);
    expect(merged.tutorialCompleted).toBe(true);
    expect(merged.dismissedHints).toEqual(["hint_a", "hint_shared", "hint_b"]);
  });

  it("round-trips SyncMeta and falls back to defaults on corrupted storage", () => {
    const storage = createMemoryStorage();
    const meta = {
      provider: "puter" as const,
      username: "chrono_user",
      baseRevision: 12,
      lastSaveId: "save_12",
      lastSyncedAt: "2026-12-28T13:20:00.000Z",
      autoSyncOptIn: true,
    };

    persistSyncMeta(meta, storage);
    expect(loadSyncMeta(storage)).toEqual(meta);

    // Corrupt JSON falls back cleanly
    storage.setItem(SYNC_META_STORAGE_KEY, "{not-json");
    expect(loadSyncMeta(storage)).toEqual(createDefaultSyncMeta());

    // Invalid fields are sanitized cleanly
    storage.setItem(
      SYNC_META_STORAGE_KEY,
      JSON.stringify({ provider: "unknown", baseRevision: -5, autoSyncOptIn: "yes" }),
    );
    expect(loadSyncMeta(storage)).toEqual(createDefaultSyncMeta());
  });
});
