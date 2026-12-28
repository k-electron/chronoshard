import { describe, expect, it } from "vitest";
import {
  DEFAULT_SETTINGS,
  SAVE_VERSION,
  type StorageLike,
  TUTORIAL_COMPLETION_DUST,
  completeTutorial,
  createDefaultSave,
  exportSaveCode,
  getUpgradeCost,
  importSaveCode,
  loadSave,
  migrateSave,
  persistSave,
  purchaseUpgrade,
  recordRunResult,
  selectAscension,
  selectAspect,
  unlockAspect,
  updateSettings,
} from "../../src/sim/save";

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
}

describe("Sanctum Save System", () => {
  it("persists and loads default v1 saves via StorageLike", () => {
    const store = createMemoryStorage();
    const save = createDefaultSave("prof_1", "ChronoPilot");
    save.chronodust = 250;
    persistSave(save, store);

    const loaded = loadSave(store);
    expect(loaded.version).toBe(SAVE_VERSION);
    expect(loaded.profileId).toBe("prof_1");
    expect(loaded.callsign).toBe("ChronoPilot");
    expect(loaded.chronodust).toBe(250);
    expect(loaded.unlockedAspects).toEqual(["chronomancer"]);
  });

  it("migrates legacy v0/partial saves and refuses newer versions", () => {
    const migrated = migrateSave({ callsign: "OldGuard", chronodust: 88 });
    expect(migrated.version).toBe(1);
    expect(migrated.callsign).toBe("OldGuard");
    expect(migrated.chronodust).toBe(88);
    expect(migrated.unlockedAspects).toContain("chronomancer");
    expect(migrated.upgrades.vitality).toBe(0);

    expect(() => migrateSave({ version: 99, callsign: "Future" })).toThrow(/Newer save version/);
  });

  it("round-trips base64 export/import codes with Unicode callsigns and rejects tampering", () => {
    const save = createDefaultSave("prof_u", "Aether·★");
    save.chronodust = 420;
    save.bestScore = 9876;
    save.unlockedAspects = ["chronomancer", "pyroclast"];
    save.upgrades.prism_edge = 3;

    const code = exportSaveCode(save);
    expect(code.startsWith("CS1:")).toBe(true);

    const imported = importSaveCode(code);
    expect(imported).toEqual(save);

    // Tamper one character of the checksum or payload
    const tampered = `${code.slice(0, -2)}AA`;
    expect(() => importSaveCode(tampered)).toThrow(/integrity|checksum|base64/i);
  });

  it("handles upgrade purchases, aspect unlocks, and ascension unlocks properly", () => {
    const save = createDefaultSave();
    expect(purchaseUpgrade(save, "vitality")).toBe(false);
    expect(unlockAspect(save, "pyroclast")).toBe(false);
    expect(selectAscension(save, 1)).toBe(false);

    save.chronodust = 300;
    const cost0 = getUpgradeCost(save, "vitality");
    expect(purchaseUpgrade(save, "vitality")).toBe(true);
    expect(save.upgrades.vitality).toBe(1);
    expect(save.chronodust).toBe(300 - cost0);

    expect(unlockAspect(save, "pyroclast")).toBe(true);
    expect(save.unlockedAspects).toContain("pyroclast");
    expect(selectAspect(save, "pyroclast")).toBe(true);
    expect(selectAspect(save, "aegis")).toBe(false);

    // Record first victory -> unlocks Ascension 1
    recordRunResult(save, {
      seed: 123,
      mode: "standard",
      dailyDate: null,
      aspect: "pyroclast",
      ascension: 0,
      won: true,
      actReached: 3,
      floorReached: 18,
      score: 4200,
      chronodustEarned: 150,
      enemiesSlain: 25,
      elitesSlain: 3,
      bossesSlain: 3,
      maxCombo: 9,
      maxHit: 180,
      durationMs: 120000,
      deckSize: 12,
      relicCount: 6,
      causeOfEnd: "Victory",
    });

    expect(save.totalRuns).toBe(1);
    expect(save.victories).toBe(1);
    expect(save.bestScore).toBe(4200);
    expect(selectAscension(save, 1)).toBe(true);
    expect(selectAscension(save, 2)).toBe(false);
  });

  it("handles idempotent tutorial completion reward and settings migration/updates", () => {
    const save = migrateSave({ callsign: "Legacy", chronodust: 10 });
    expect(save.tutorialCompleted).toBe(false);
    expect(save.settings).toEqual(DEFAULT_SETTINGS);

    expect(completeTutorial(save)).toBe(true);
    expect(save.tutorialCompleted).toBe(true);
    expect(save.chronodust).toBe(10 + TUTORIAL_COMPLETION_DUST);

    // Repeating tutorial does NOT grant duplicate Chronodust
    expect(completeTutorial(save)).toBe(false);
    expect(save.chronodust).toBe(10 + TUTORIAL_COMPLETION_DUST);

    updateSettings(save, {
      musicVolume: 0.25,
      screenShake: 0,
      reduceFlashes: true,
      highContrastTelegraphs: true,
    });
    expect(save.settings.musicVolume).toBe(0.25);
    expect(save.settings.screenShake).toBe(0);
    expect(save.settings.reduceFlashes).toBe(true);
    expect(save.settings.highContrastTelegraphs).toBe(true);

    const code = exportSaveCode(save);
    const reimported = importSaveCode(code);
    expect(reimported.tutorialCompleted).toBe(true);
    expect(reimported.settings.reduceFlashes).toBe(true);
    expect(reimported.settings.highContrastTelegraphs).toBe(true);
  });
});
