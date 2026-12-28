import { describe, expect, it } from "vitest";
import { mergeSavesSmart } from "../../src/sim/cloudSync";
import { hashSeed } from "../../src/sim/rng";
import { createRun } from "../../src/sim/run";
import {
  MAX_RUN_HISTORY,
  appendRunHistory,
  computeRunHistoryAnalytics,
  createRunHistoryEntry,
  decodeBuildShareCode,
  encodeBuildShareCode,
  formatBuildSummaryText,
  mergeRunHistories,
  sanitizeRunHistory,
} from "../../src/sim/runHistory";
import {
  DEFAULT_SETTINGS,
  SAVE_VERSION,
  createDefaultSave,
  exportSaveCode,
  importSaveCode,
  migrateSave,
  updateSettings,
} from "../../src/sim/save";
import type {
  AspectId,
  AspectLoadoutId,
  RunHistoryEntry,
  RunSummary,
  SanctumSave,
  TouchControlsMode,
} from "../../src/sim/types";

function makeHistoryEntry(overrides: Partial<RunHistoryEntry> = {}): RunHistoryEntry {
  return {
    id: "run_1",
    timestamp: "2026-12-28T12:00:00.000Z",
    seed: 0x12345678,
    mode: "standard",
    dailyDate: null,
    aspect: "chronomancer",
    loadout: "standard",
    ascension: 0,
    won: false,
    actReached: 1,
    floorReached: 4,
    score: 1000,
    chronodustEarned: 25,
    enemiesSlain: 12,
    maxCombo: 6,
    maxHit: 48,
    durationMs: 90000,
    deck: ["shard_bolt", "prism_lance+"],
    relics: ["chrono_quartz"],
    causeOfEnd: "Shattered by Sentinel",
    ...overrides,
  };
}

function makeSummary(overrides: Partial<RunSummary> = {}): RunSummary {
  return {
    seed: 0xdeadbeef,
    mode: "standard",
    dailyDate: null,
    aspect: "pyroclast",
    ascension: 3,
    won: true,
    actReached: 3,
    floorReached: 18,
    score: 14500,
    chronodustEarned: 210,
    enemiesSlain: 44,
    elitesSlain: 5,
    bossesSlain: 3,
    maxCombo: 19,
    maxHit: 320,
    durationMs: 420000,
    deckSize: 10,
    relicCount: 4,
    causeOfEnd: "Chrono-Archon Vanquished",
    ...overrides,
  };
}

describe("Run history helpers", () => {
  it("createRunHistoryEntry captures upgraded deck cards, relics, loadout, and summary fields", () => {
    const run = createRun({
      seed: 0xdeadbeef,
      aspect: "pyroclast",
      loadout: "alternate",
      ascension: 3,
    });
    // Upgrade first card and replace deck/relics partially to confirm '+' suffix & ordering
    const firstCard = run.deck[0];
    if (!firstCard) {
      throw new Error("Expected starter deck to be non-empty");
    }
    firstCard.upgraded = true;
    const expectedDeck = run.deck.map((c) => (c.upgraded ? `${c.defId}+` : c.defId));
    const expectedRelics = run.relics.map((r) => r.defId);

    const summary = makeSummary({ seed: -1 });
    const entry = createRunHistoryEntry(run, summary, "hist_001", "2026-12-28T14:00:00.000Z");

    expect(entry.id).toBe("hist_001");
    expect(entry.timestamp).toBe("2026-12-28T14:00:00.000Z");
    expect(entry.seed).toBe(0xffffffff);
    expect(entry.aspect).toBe("pyroclast");
    expect(entry.loadout).toBe("alternate");
    expect(entry.ascension).toBe(3);
    expect(entry.won).toBe(true);
    expect(entry.score).toBe(14500);
    expect(entry.causeOfEnd).toBe("Chrono-Archon Vanquished");
    expect(entry.deck).toEqual(expectedDeck);
    expect(entry.deck[0]?.endsWith("+")).toBe(true);
    expect(entry.relics).toEqual(expectedRelics);
  });

  it("createRunHistoryEntry falls back for missing loadout/causeOfEnd and caps deck/relic lengths", () => {
    const run = createRun({ seed: 77, aspect: "aegis", loadout: "standard" });
    run.loadout = undefined;
    run.deck = Array.from({ length: 45 }, (_, idx) => ({
      uid: `c_${idx}`,
      defId: "aegis_dart",
      upgraded: idx % 2 === 0,
    }));
    run.relics = Array.from({ length: 20 }, (_, idx) => ({
      uid: `r_${idx}`,
      defId: "bastion_anvil",
      rarity: "common",
      affixes: [],
      counter: 0,
    }));

    const wonEntry = createRunHistoryEntry(
      run,
      makeSummary({ aspect: "aegis", won: true, causeOfEnd: "", ascension: 99 }),
      "h_won",
      "2026-12-28T14:01:00.000Z",
    );
    expect(wonEntry.loadout).toBe("standard");
    expect(wonEntry.causeOfEnd).toBe("victory");
    expect(wonEntry.ascension).toBe(10);
    expect(wonEntry.deck).toHaveLength(40);
    expect(wonEntry.relics).toHaveLength(16);

    const lostEntry = createRunHistoryEntry(
      run,
      makeSummary({ aspect: "aegis", won: false, causeOfEnd: "", score: -50 }),
      "h_lost",
      "2026-12-28T14:02:00.000Z",
    );
    expect(lostEntry.causeOfEnd).toBe("defeat");
    expect(lostEntry.score).toBe(0);
  });

  it("sanitizeRunHistory drops malformed entries, deduplicates IDs, enforces MAX_RUN_HISTORY, and preserves valid entries", () => {
    expect(sanitizeRunHistory(null)).toEqual([]);
    expect(sanitizeRunHistory({ not: "an array" })).toEqual([]);

    const validA = makeHistoryEntry({
      id: "valid_a",
      aspect: "aegis",
      loadout: "alternate",
      mode: "daily",
      dailyDate: "2026-12-28",
      won: true,
      actReached: 3,
      floorReached: 18,
      score: 9800,
    });
    const validADup = makeHistoryEntry({
      id: "valid_a",
      score: 123,
    });
    const normalizedItem = {
      id: "  norm_1  ",
      timestamp: "2026-12-28T10:00:00.000Z",
      seed: 99.9,
      mode: "unknown_mode",
      dailyDate: "",
      aspect: "pyroclast",
      loadout: "nonexistent",
      ascension: 42,
      won: false,
      actReached: 0,
      floorReached: -5,
      score: 500.7,
      deck: ["cinder_shot", "", 123, "x".repeat(49), "pyre_mine+"],
      relics: [null, "cinder_core", ""],
      causeOfEnd: "",
    };

    const raw = [
      null,
      "bad",
      { id: "   ", timestamp: "2026-12-28T00:00:00Z", seed: 1, aspect: "chronomancer" },
      { id: "no_ts", timestamp: "", seed: 1, aspect: "chronomancer" },
      { id: "bad_seed", timestamp: "2026-12-28T00:00:00Z", seed: Number.NaN, aspect: "aegis" },
      { id: "str_seed", timestamp: "2026-12-28T00:00:00Z", seed: "123", aspect: "aegis" },
      { id: "bad_asp", timestamp: "2026-12-28T00:00:00Z", seed: 5, aspect: "necro" },
      validA,
      validADup,
      normalizedItem,
    ];

    const sanitized = sanitizeRunHistory(raw);
    expect(sanitized).toHaveLength(2);
    expect(sanitized[0]).toEqual(validA);
    expect(sanitized[1]).toEqual({
      id: "norm_1",
      timestamp: "2026-12-28T10:00:00.000Z",
      seed: 99,
      mode: "standard",
      dailyDate: null,
      aspect: "pyroclast",
      loadout: "standard",
      ascension: 10,
      won: false,
      actReached: 1,
      floorReached: 0,
      score: 500,
      chronodustEarned: 0,
      enemiesSlain: 0,
      maxCombo: 0,
      maxHit: 0,
      durationMs: 0,
      deck: ["cinder_shot", "pyre_mine+"],
      relics: ["cinder_core"],
      causeOfEnd: "defeat",
    });

    const overCap = Array.from({ length: MAX_RUN_HISTORY + 10 }, (_, idx) =>
      makeHistoryEntry({ id: `cap_${idx}`, score: idx }),
    );
    const capped = sanitizeRunHistory(overCap);
    expect(MAX_RUN_HISTORY).toBe(30);
    expect(capped).toHaveLength(MAX_RUN_HISTORY);
    expect(capped[0]?.id).toBe("cap_0");
    expect(capped[MAX_RUN_HISTORY - 1]?.id).toBe(`cap_${MAX_RUN_HISTORY - 1}`);
  });

  it("appendRunHistory prepends newest entries, deduplicates by ID, and trims to MAX_RUN_HISTORY", () => {
    const save: SanctumSave = { ...createDefaultSave(), runHistory: undefined };

    const first = makeHistoryEntry({ id: "e_1", score: 100 });
    const second = makeHistoryEntry({ id: "e_2", score: 200 });
    appendRunHistory(save, first);
    appendRunHistory(save, second);
    expect(save.runHistory?.map((e) => e.id)).toEqual(["e_2", "e_1"]);

    // Re-appending e_1 replaces old copy and moves it to index 0
    const updatedFirst = makeHistoryEntry({ id: "e_1", score: 999 });
    appendRunHistory(save, updatedFirst);
    expect(save.runHistory?.map((e) => e.id)).toEqual(["e_1", "e_2"]);
    expect(save.runHistory?.[0]?.score).toBe(999);

    for (let i = 3; i <= MAX_RUN_HISTORY + 5; i += 1) {
      appendRunHistory(save, makeHistoryEntry({ id: `e_${i}`, score: i * 10 }));
    }
    expect(save.runHistory).toHaveLength(MAX_RUN_HISTORY);
    expect(save.runHistory?.[0]?.id).toBe(`e_${MAX_RUN_HISTORY + 5}`);
    expect(save.runHistory?.some((e) => e.id === "e_1")).toBe(false);
  });

  it("mergeRunHistories unions local and remote without ID or signature duplicates, sorts newest first, and trims", () => {
    expect(mergeRunHistories(undefined, undefined)).toEqual([]);

    const sharedById = makeHistoryEntry({
      id: "same_id",
      timestamp: "2026-12-28T11:00:00.000Z",
      score: 4000,
    });
    const sharedByIdRemote = makeHistoryEntry({
      id: "same_id",
      timestamp: "2026-12-28T11:00:00.000Z",
      score: 4001,
    });
    const sigLocal = makeHistoryEntry({
      id: "local_sig",
      timestamp: "2026-12-28T12:00:00.000Z",
      seed: 555,
      score: 2500,
      durationMs: 120000,
      aspect: "pyroclast",
    });
    const sigRemoteDup = makeHistoryEntry({
      id: "remote_sig_dup",
      timestamp: "2026-12-28T12:05:00.000Z",
      seed: 555,
      score: 2500,
      durationMs: 120000,
      aspect: "pyroclast",
    });
    const sameStatsDiffAspect = makeHistoryEntry({
      id: "diff_aspect",
      timestamp: "2026-12-28T13:00:00.000Z",
      seed: 555,
      score: 2500,
      durationMs: 120000,
      aspect: "aegis",
    });
    const invalidTs = makeHistoryEntry({
      id: "bad_ts",
      timestamp: "not-a-date",
      seed: 999,
      score: 100,
    });

    const merged = mergeRunHistories(
      [invalidTs, sharedById, sigLocal],
      [sharedByIdRemote, sigRemoteDup, sameStatsDiffAspect],
    );

    expect(merged.map((e) => e.id)).toEqual(["diff_aspect", "local_sig", "same_id", "bad_ts"]);
    expect(merged.find((e) => e.id === "same_id")?.score).toBe(4000);

    const localBatch = Array.from({ length: 20 }, (_, i) =>
      makeHistoryEntry({
        id: `loc_${i}`,
        seed: 1000 + i,
        timestamp: new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString(),
      }),
    );
    const remoteBatch = Array.from({ length: 20 }, (_, i) =>
      makeHistoryEntry({
        id: `rem_${i}`,
        seed: 2000 + i,
        timestamp: new Date(Date.UTC(2026, 11, 2, 0, i)).toISOString(),
      }),
    );
    const trimmed = mergeRunHistories(localBatch, remoteBatch);
    expect(trimmed).toHaveLength(MAX_RUN_HISTORY);
    expect(trimmed[0]?.id).toBe("rem_19");
    expect(trimmed[19]?.id).toBe("rem_0");
    expect(trimmed[20]?.id).toBe("loc_19");
    expect(trimmed[29]?.id).toBe("loc_10");
  });

  it("computeRunHistoryAnalytics handles empty history and computes aggregate and per-Aspect breakdowns", () => {
    const empty = computeRunHistoryAnalytics([]);
    expect(empty).toEqual({
      totalRuns: 0,
      totalWins: 0,
      winRate: 0,
      avgScore: 0,
      bestScore: 0,
      bestCombo: 0,
      bestHit: 0,
      byAspect: [
        { aspect: "chronomancer", runs: 0, wins: 0, winRate: 0, bestScore: 0 },
        { aspect: "pyroclast", runs: 0, wins: 0, winRate: 0, bestScore: 0 },
        { aspect: "aegis", runs: 0, wins: 0, winRate: 0, bestScore: 0 },
      ],
    });

    const history: RunHistoryEntry[] = [
      makeHistoryEntry({
        id: "r1",
        aspect: "chronomancer",
        won: true,
        score: 3000,
        maxCombo: 14,
        maxHit: 180,
      }),
      makeHistoryEntry({
        id: "r2",
        aspect: "chronomancer",
        won: false,
        score: 1200,
        maxCombo: 22,
        maxHit: 95,
      }),
      makeHistoryEntry({
        id: "r3",
        aspect: "pyroclast",
        won: true,
        score: 6001,
        maxCombo: 10,
        maxHit: 410,
      }),
      makeHistoryEntry({
        id: "r4",
        aspect: "aegis",
        won: false,
        score: 2000,
        maxCombo: 7,
        maxHit: 150,
      }),
    ];

    const analytics = computeRunHistoryAnalytics(history);
    expect(analytics.totalRuns).toBe(4);
    expect(analytics.totalWins).toBe(2);
    expect(analytics.winRate).toBeCloseTo(0.5);
    expect(analytics.avgScore).toBe(Math.round((3000 + 1200 + 6001 + 2000) / 4));
    expect(analytics.bestScore).toBe(6001);
    expect(analytics.bestCombo).toBe(22);
    expect(analytics.bestHit).toBe(410);
    expect(analytics.byAspect).toEqual([
      { aspect: "chronomancer", runs: 2, wins: 1, winRate: 0.5, bestScore: 3000 },
      { aspect: "pyroclast", runs: 1, wins: 1, winRate: 1, bestScore: 6001 },
      { aspect: "aegis", runs: 1, wins: 0, winRate: 0, bestScore: 2000 },
    ]);
  });
});

describe("Build share codes and summary formatting", () => {
  it("round-trips CSB1 codes strictly with isFullBuild: true across aspects, loadouts, and ascensions", () => {
    const cases: Array<{
      seed: number;
      aspect: AspectId;
      loadout: AspectLoadoutId;
      ascension: number;
    }> = [
      { seed: 0, aspect: "chronomancer", loadout: "standard", ascension: 0 },
      { seed: 0x000abcde, aspect: "chronomancer", loadout: "alternate", ascension: 5 },
      { seed: 0xdeadbeef, aspect: "pyroclast", loadout: "alternate", ascension: 10 },
      { seed: 0x12345678, aspect: "aegis", loadout: "standard", ascension: 1 },
      { seed: 0xffffffff, aspect: "aegis", loadout: "alternate", ascension: 7 },
    ];

    for (const spec of cases) {
      const code = encodeBuildShareCode(spec);
      expect(code).toMatch(/^CSB1:[a-z_]+:[a-z_]+:A\d{1,2}:[0-9A-F]{8}$/);
      const decoded = decodeBuildShareCode(`  ${code}  `);
      expect(decoded).toEqual({
        ok: true,
        seed: spec.seed >>> 0,
        aspect: spec.aspect,
        loadout: spec.loadout,
        ascension: spec.ascension,
        isFullBuild: true,
      });
    }

    // Encode clamps out-of-range ascension and decode accepts lowercase hex
    expect(
      encodeBuildShareCode({
        seed: 0x1a,
        aspect: "pyroclast",
        loadout: "standard",
        ascension: 15,
      }),
    ).toBe("CSB1:pyroclast:standard:A10:0000001A");
    expect(decodeBuildShareCode("CSB1:pyroclast:standard:A4:deadbeef")).toEqual({
      ok: true,
      seed: 0xdeadbeef,
      aspect: "pyroclast",
      loadout: "standard",
      ascension: 4,
      isFullBuild: true,
    });
  });

  it("rejects empty, malformed, unknown aspect/loadout, and out-of-range ascension CSB1 codes", () => {
    const invalidInputs = [
      "",
      "   ",
      "CSB1:",
      "CSB1:chronomancer:standard:A0",
      "CSB1:chronomancer:standard:A0:GGGGGGGG",
      "CSB1:chronomancer:standard:A0:123456789",
      "CSB1:voidwalker:standard:A0:DEADBEEF",
      "CSB1:chronomancer:sniper:A0:DEADBEEF",
      "CSB1:chronomancer:standard:A11:DEADBEEF",
      "CSB1:chronomancer:standard:A99:DEADBEEF",
      "x",
      "bad seed!!",
    ];

    for (const input of invalidInputs) {
      const result = decodeBuildShareCode(input);
      expect(result.ok).toBe(false);
    }
  });

  it("accepts plain numeric seeds and alphanumeric custom seeds with isFullBuild: false", () => {
    expect(decodeBuildShareCode("0")).toEqual({
      ok: true,
      seed: 0,
      isFullBuild: false,
    });
    expect(decodeBuildShareCode("421337")).toEqual({
      ok: true,
      seed: 421337,
      isFullBuild: false,
    });
    expect(decodeBuildShareCode("CHRONO-2026_Run")).toEqual({
      ok: true,
      seed: hashSeed("CHRONO-2026_Run"),
      isFullBuild: false,
    });
  });

  it("reproduces identical map nodes and starter deck/relics from a decoded CSB1 share code", () => {
    const code = encodeBuildShareCode({
      seed: 0xc0ffee42,
      aspect: "pyroclast",
      loadout: "alternate",
      ascension: 6,
    });
    const decoded = decodeBuildShareCode(code);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;

    expect(decoded.isFullBuild).toBe(true);
    const runA = createRun({
      seed: decoded.seed,
      aspect: decoded.aspect,
      loadout: decoded.loadout,
      ascension: decoded.ascension,
    });
    const runB = createRun({
      seed: decoded.seed,
      aspect: decoded.aspect,
      loadout: decoded.loadout,
      ascension: decoded.ascension,
    });

    expect(runA.seed).toBe(0xc0ffee42);
    expect(runA.aspect).toBe("pyroclast");
    expect(runA.loadout).toBe("alternate");
    expect(runA.ascension).toBe(6);
    expect(runA.mapsByAct).toEqual(runB.mapsByAct);
    expect(runA.map.nodes).toEqual(runB.map.nodes);
    expect(runA.deck).toEqual(runB.deck);
    expect(runA.relics).toEqual(runB.relics);
    expect(runA.relics[0]?.defId).toBe("blast_mirror");
  });

  it("formatBuildSummaryText includes outcome, score, Aspect/Loadout names, Ascension, counts, and CSB1 code", () => {
    const winEntry = makeHistoryEntry({
      seed: 0xdeadbeef,
      aspect: "pyroclast",
      loadout: "alternate",
      ascension: 7,
      won: true,
      score: 18450,
      deck: ["cinder_shot", "pyre_mine+", "blast_wave"],
      relics: ["blast_mirror", "cinder_core"],
    });
    const expectedCode = encodeBuildShareCode({
      seed: winEntry.seed,
      aspect: winEntry.aspect,
      loadout: winEntry.loadout,
      ascension: winEntry.ascension,
    });
    const winText = formatBuildSummaryText(winEntry);

    expect(winText).toContain("VICTORY");
    expect(winText).toContain(winEntry.score.toLocaleString());
    expect(winText).toContain("Pyroclast (Slag Trapper)");
    expect(winText).toContain("A7");
    expect(winText).toContain("2 Relics / 3 Cards");
    expect(winText).toContain(expectedCode);

    const lossEntry = makeHistoryEntry({
      seed: 0x0000002a,
      aspect: "aegis",
      loadout: "alternate",
      ascension: 2,
      won: false,
      actReached: 2,
      floorReached: 0,
      score: 3200,
      deck: ["aegis_dart"],
      relics: ["phase_greaves"],
    });
    const lossText = formatBuildSummaryText(lossEntry);
    expect(lossText).toContain("DEFEAT (Act 2-1)");
    expect(lossText).toContain("Aegis Warden (Kinetic Striker)");
    expect(lossText).toContain("A2");
    expect(lossText).toContain("1 Relics / 1 Cards");
    expect(lossText).toContain("CSB1:aegis:alternate:A2:0000002A");
  });
});

describe("Save and cloud sync Stage 3 integration", () => {
  it("round-trips postProcessing, touchControls, and runHistory across exportSaveCode/importSaveCode at SAVE_VERSION 1", () => {
    expect(SAVE_VERSION).toBe(1);
    expect(DEFAULT_SETTINGS.postProcessing).toBe(true);
    expect(DEFAULT_SETTINGS.touchControls).toBe("auto");

    const save = createDefaultSave("prof_s3", "ShareRunner");
    updateSettings(save, { postProcessing: false, touchControls: "on" });

    const entry = makeHistoryEntry({
      id: "saved_run_1",
      aspect: "aegis",
      loadout: "alternate",
      won: true,
      score: 11220,
      deck: ["aegis_dart+", "ward_nova"],
      relics: ["phase_greaves"],
    });
    appendRunHistory(save, entry);

    const code = exportSaveCode(save);
    const imported = importSaveCode(code);

    expect(imported.version).toBe(1);
    expect(imported.settings.postProcessing).toBe(false);
    expect(imported.settings.touchControls).toBe("on");
    expect(imported.runHistory).toEqual([entry]);

    updateSettings(save, { touchControls: "off" });
    expect(importSaveCode(exportSaveCode(save)).settings.touchControls).toBe("off");
  });

  it("falls back to 'auto' when touchControls is invalid in updateSettings or migrateSave", () => {
    const save = createDefaultSave();
    updateSettings(save, { touchControls: "on" });
    expect(save.settings.touchControls).toBe("on");

    updateSettings(save, { touchControls: "gamepad" as TouchControlsMode });
    expect(save.settings.touchControls).toBe("auto");

    const migrated = migrateSave({
      version: 1,
      settings: {
        postProcessing: false,
        touchControls: "invalid_mode",
      },
      runHistory: [makeHistoryEntry({ id: "kept_1" }), { broken: true }],
    });
    expect(migrated.settings.postProcessing).toBe(false);
    expect(migrated.settings.touchControls).toBe("auto");
    expect(migrated.runHistory?.map((e) => e.id)).toEqual(["kept_1"]);
  });

  it("mergeSavesSmart preserves and unions runHistory from both local and remote saves cleanly", () => {
    const localOnly = makeHistoryEntry({
      id: "local_only",
      timestamp: "2026-12-28T14:00:00.000Z",
      seed: 101,
      score: 3100,
    });
    const remoteOnly = makeHistoryEntry({
      id: "remote_only",
      timestamp: "2026-12-28T13:00:00.000Z",
      seed: 202,
      score: 5200,
      aspect: "pyroclast",
    });
    const sharedById = makeHistoryEntry({
      id: "shared_id",
      timestamp: "2026-12-28T12:00:00.000Z",
      seed: 303,
      score: 4000,
    });
    const sharedBySignatureLocal = makeHistoryEntry({
      id: "sig_local",
      timestamp: "2026-12-28T11:00:00.000Z",
      seed: 404,
      score: 6100,
      durationMs: 250000,
      aspect: "aegis",
    });
    const sharedBySignatureRemote = makeHistoryEntry({
      id: "sig_remote",
      timestamp: "2026-12-28T11:01:00.000Z",
      seed: 404,
      score: 6100,
      durationMs: 250000,
      aspect: "aegis",
    });

    const local = createDefaultSave("loc", "Local");
    local.chronodust = 120;
    updateSettings(local, { postProcessing: false, touchControls: "off" });
    local.runHistory = [localOnly, sharedById, sharedBySignatureLocal];

    const remote = createDefaultSave("rem", "Remote");
    remote.chronodust = 240;
    remote.unlockedAspects = ["chronomancer", "pyroclast"];
    remote.runHistory = [remoteOnly, { ...sharedById, score: 9999 }, sharedBySignatureRemote];

    const merged = mergeSavesSmart(local, remote);
    expect(merged.chronodust).toBe(240);
    expect(merged.unlockedAspects).toEqual(["chronomancer", "pyroclast"]);
    expect(merged.settings.postProcessing).toBe(false);
    expect(merged.settings.touchControls).toBe("off");
    expect(merged.runHistory?.map((e) => e.id)).toEqual([
      "local_only",
      "remote_only",
      "shared_id",
      "sig_local",
    ]);
    expect(merged.runHistory?.find((e) => e.id === "shared_id")?.score).toBe(4000);

    // Works when one side has no runHistory field
    const emptyRemote = createDefaultSave("empty", "Empty");
    emptyRemote.runHistory = undefined;
    expect(mergeSavesSmart(local, emptyRemote).runHistory?.map((e) => e.id)).toEqual([
      "local_only",
      "shared_id",
      "sig_local",
    ]);
    expect(mergeSavesSmart(emptyRemote, remote).runHistory?.map((e) => e.id)).toEqual([
      "remote_only",
      "shared_id",
      "sig_remote",
    ]);
  });
});
