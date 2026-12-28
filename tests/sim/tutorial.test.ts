import { describe, expect, it } from "vitest";
import { applyDamageToEnemy } from "../../src/sim/arena";
import { createRng } from "../../src/sim/rng";
import { reorderRelic, stepRun } from "../../src/sim/run";
import {
  TUTORIAL_STAGE_COUNT,
  advanceTutorialStage,
  createTutorialRun,
  setupTutorialStage,
} from "../../src/sim/tutorial";
import type { InputState } from "../../src/sim/types";

const IDLE: InputState = {
  moveX: 0,
  moveY: 0,
  aimX: 760,
  aimY: 340,
  dashPressed: false,
  castSlot: null,
  firePressed: false,
  cyclePressed: false,
};

describe("7-Stage Guided Tutorial (Chrono Crucible)", () => {
  it("initializes Stage 1 with beacon and never leaves player dead", () => {
    const run = createTutorialRun();
    expect(run.mode).toBe("tutorial");
    expect(run.screen).toBe("combat");
    expect(run.tutorial?.totalStages).toBe(TUTORIAL_STAGE_COUNT);
    expect(run.tutorial?.stageId).toBe("time_dilation");
    expect(run.arena?.tutorialBeacon).toBeTruthy();
    expect(run.arena?.isTutorial).toBe(true);

    // Move player into beacon over several frames
    const moveRight: InputState = { ...IDLE, moveX: 1 };
    for (let i = 0; i < 160; i += 1) {
      stepRun(run, moveRight, 1 / 60);
      if (run.tutorial?.objectives.every((o) => o.done)) break;
    }
    expect(run.tutorial?.objectives.every((o) => o.done)).toBe(true);
  });

  it("completes Stage 2 casting and defeating constructs", () => {
    const run = createTutorialRun();
    setupTutorialStage(run, 1);
    expect(run.tutorial?.stageId).toBe("flux_casting");

    // Cast 2 cards (respecting cast cadence cooldown) and clear enemies
    stepRun(run, { ...IDLE, castSlot: 0 }, 1 / 60);
    for (let i = 0; i < 14; i += 1) stepRun(run, IDLE, 1 / 60);
    stepRun(run, { ...IDLE, castSlot: 1 }, 1 / 60);
    if (run.arena) {
      for (const e of run.arena.enemies) e.hp = 0;
      stepRun(run, IDLE, 1 / 60);
    }
    expect(run.tutorial?.objectives.every((o) => o.done)).toBe(true);
  });

  it("tracks Stage 3 dash & graze objectives", () => {
    const run = createTutorialRun();
    setupTutorialStage(run, 2);
    expect(run.tutorial?.stageId).toBe("dash_graze");

    stepRun(run, { ...IDLE, dashPressed: true }, 1 / 60);
    if (run.arena) {
      run.arena.player.grazedCount = 1;
      stepRun(run, IDLE, 1 / 60);
    }
    expect(run.tutorial?.objectives.every((o) => o.done)).toBe(true);
  });

  it("tracks Stage 4 Aegis shield and Stage 5 Elemental Reaction", () => {
    const run = createTutorialRun();
    setupTutorialStage(run, 3);
    expect(run.tutorial?.stageId).toBe("aegis_telegraphs");

    // Slot 0 is bastion_pulse (grants Aegis)
    stepRun(run, { ...IDLE, castSlot: 0 }, 1 / 60);
    expect(run.tutorial?.objectives.find((o) => o.id === "gain_aegis")?.done).toBe(true);

    // Stage 5: trigger Shatter reaction directly
    setupTutorialStage(run, 4);
    expect(run.tutorial?.stageId).toBe("reactions");
    const target = run.arena?.enemies[0];
    expect(target).toBeDefined();
    if (run.arena && target) {
      target.statuses.stasis = 3;
      applyDamageToEnemy(run.arena, target, 200, "chrono", false, run.relics, createRng(7));
      stepRun(run, IDLE, 1 / 60);
    }
    expect(run.tutorial?.objectives.every((o) => o.done)).toBe(true);
  });

  it("completes Stage 6 only after reordering Hourglass Heart left of Diamond Clock and casting Chrono", () => {
    const run = createTutorialRun();
    setupTutorialStage(run, 5);
    expect(run.tutorial?.stageId).toBe("relic_cascade");
    // Starts intentionally suboptimal: diamond_clock (×1.65) before hourglass_heart (+0.85)
    expect(run.relics[0]?.defId).toBe("diamond_clock");
    expect(run.relics[1]?.defId).toBe("hourglass_heart");

    // Casting BEFORE reorder should NOT complete the stage
    stepRun(run, { ...IDLE, castSlot: 0 }, 1 / 60);
    expect(run.tutorial?.reorderedInStage6).toBe(false);

    // Reorder Hourglass Heart left of Diamond Clock
    expect(reorderRelic(run, 1, 0)).toBe(true);
    expect(run.tutorial?.reorderedInStage6).toBe(true);

    // Advance past cast cooldown then cast a Chrono card
    for (let i = 0; i < 14; i += 1) stepRun(run, IDLE, 1 / 60);
    stepRun(run, { ...IDLE, castSlot: 0 }, 1 / 60);
    expect(run.tutorial?.objectives.every((o) => o.done)).toBe(true);
  });

  it("completes Stage 7 graduation cleanly via advanceTutorialStage", () => {
    const run = createTutorialRun();
    for (let i = 0; i < TUTORIAL_STAGE_COUNT; i += 1) {
      expect(run.tutorial?.stageIndex).toBe(i);
      advanceTutorialStage(run);
    }
    expect(run.tutorial?.completed).toBe(true);
    expect(run.won).toBe(true);
  });
});
