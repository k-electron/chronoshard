import { describe, expect, it } from "vitest";
import { createArena, spawnEnemy, stepArena } from "../../src/sim/arena";
import {
  ACTION_ORDER,
  DEFAULT_KEY_BINDINGS,
  applyRadialDeadzone,
  auditKeyBindings,
  formatKeyCodeLabel,
  rebindAction,
  resolveKeyBindings,
} from "../../src/sim/inputBindings";
import { createRng } from "../../src/sim/rng";
import {
  SAVE_VERSION,
  createDefaultSave,
  exportSaveCode,
  importSaveCode,
  updateSettings,
} from "../../src/sim/save";
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  type CardInstance,
  type EnemyArchetypeId,
  type Hazard,
  type InputState,
  type Projectile,
} from "../../src/sim/types";

describe("Input bindings & radial deadzone", () => {
  it("passes auditKeyBindings for DEFAULT_KEY_BINDINGS", () => {
    expect(auditKeyBindings(DEFAULT_KEY_BINDINGS)).toEqual({ ok: true, problems: [] });
  });

  it("rebindAction swaps cleanly on conflict and rejects Escape", () => {
    // Rebind dash ("Space") onto moveUp ("KeyW") -> swaps moveUp to "Space"
    const swapResult = rebindAction(DEFAULT_KEY_BINDINGS, "dash", "KeyW");
    expect(swapResult.ok).toBe(true);
    if (swapResult.ok) {
      expect(swapResult.swappedWith).toBe("moveUp");
      expect(swapResult.bindings.dash).toBe("KeyW");
      expect(swapResult.bindings.moveUp).toBe("Space");
      expect(auditKeyBindings(swapResult.bindings)).toEqual({ ok: true, problems: [] });
    }

    // Rebinding to reserved Escape must be rejected
    const escResult = rebindAction(DEFAULT_KEY_BINDINGS, "dash", "Escape");
    expect(escResult.ok).toBe(false);
    if (!escResult.ok) {
      expect(escResult.reason).toContain("Escape");
    }
  });

  it("resolveKeyBindings strips Escape and duplicate codes safely", () => {
    const resolved = resolveKeyBindings({
      moveUp: "Escape",
      moveDown: "KeyQ",
      dash: "KeyQ",
      cast1: "KeyE",
      cast2: "Escape",
    });

    expect(auditKeyBindings(resolved)).toEqual({ ok: true, problems: [] });
    expect(resolved.moveUp).not.toBe("Escape");
    expect(resolved.cast2).not.toBe("Escape");
    expect(resolved.moveDown).toBe("KeyQ");
    expect(resolved.dash).not.toBe("KeyQ");
    expect(resolved.cast1).toBe("KeyE");

    const values = ACTION_ORDER.map((action) => resolved[action]);
    expect(new Set(values).size).toBe(ACTION_ORDER.length);
  });

  it("formatKeyCodeLabel formats common key codes cleanly", () => {
    expect(formatKeyCodeLabel("KeyW")).toBe("W");
    expect(formatKeyCodeLabel("Digit1")).toBe("1");
    expect(formatKeyCodeLabel("Space")).toBe("SPACE");
    expect(formatKeyCodeLabel("ShiftLeft")).toBe("SHIFT");
    expect(formatKeyCodeLabel("Tab")).toBe("TAB");
    expect(formatKeyCodeLabel("ArrowUp")).toBe("↑");
  });

  it("applyRadialDeadzone filters jitter, prevents diagonal clipping, scales smoothly, and guards invalid params", () => {
    // Inside deadzone (hypot(0.1, 0.1) ~= 0.141 < 0.2)
    expect(applyRadialDeadzone(0.1, 0.1, 0.2)).toEqual({ x: 0, y: 0 });

    // Full diagonal input is normalized to length <= 1.0
    const diag = applyRadialDeadzone(1, 1, 0.2, 1.15);
    const diagMag = Math.hypot(diag.x, diag.y);
    expect(diagMag).toBeLessThanOrEqual(1.0);
    expect(diagMag).toBeGreaterThan(0.99);
    expect(diag.x).toBeCloseTo(diag.y, 5);

    // Smooth monotonic scaling past deadzone
    const low = applyRadialDeadzone(0.35, 0, 0.2, 1.0);
    const mid = applyRadialDeadzone(0.6, 0, 0.2, 1.0);
    const high = applyRadialDeadzone(0.9, 0, 0.2, 1.0);
    expect(low.x).toBeGreaterThan(0);
    expect(mid.x).toBeGreaterThan(low.x);
    expect(high.x).toBeGreaterThan(mid.x);
    expect(mid.x).toBeCloseTo(0.5, 5);

    // Invalid deadzone / curve values safely return (0, 0)
    expect(applyRadialDeadzone(0.8, 0.5, 1.0, 1.15)).toEqual({ x: 0, y: 0 });
    expect(applyRadialDeadzone(0.8, 0.5, -0.1, 1.15)).toEqual({ x: 0, y: 0 });
    expect(applyRadialDeadzone(0.8, 0.5, 0.2, 0)).toEqual({ x: 0, y: 0 });
  });

  it("persists rebound keys and showPerfHud through updateSettings, exportSaveCode, and importSaveCode at SAVE_VERSION 1", () => {
    const save = createDefaultSave("bind_prof", "Binder");
    const rebound = rebindAction(DEFAULT_KEY_BINDINGS, "dash", "ShiftLeft");
    expect(rebound.ok).toBe(true);
    if (!rebound.ok) return;

    const swappedCast = rebindAction(rebound.bindings, "cast1", "KeyQ");
    expect(swappedCast.ok).toBe(true);
    if (!swappedCast.ok) return;

    updateSettings(save, {
      showPerfHud: true,
      keyBindings: swappedCast.bindings,
    });

    const code = exportSaveCode(save);
    const imported = importSaveCode(code);

    expect(imported.version).toBe(SAVE_VERSION);
    expect(SAVE_VERSION).toBe(1);
    expect(imported.settings.showPerfHud).toBe(true);
    expect(imported.settings.keyBindings).toEqual(swappedCast.bindings);
    expect(imported.settings.keyBindings?.dash).toBe("ShiftLeft");
    expect(imported.settings.keyBindings?.cast1).toBe("KeyQ");
  });
});

describe("Headless simulation CPU frame budget", () => {
  it("steps a heavy boss arena (boss + 6 enemies + projectiles + hazards) for 600 frames under 2.5 ms/frame", () => {
    const deck: CardInstance[] = [
      { uid: "c_0", defId: "shard_bolt", upgraded: false },
      { uid: "c_1", defId: "prism_lance", upgraded: false },
      { uid: "c_2", defId: "cinder_shot", upgraded: false },
      { uid: "c_3", defId: "stasis_snare", upgraded: false },
      { uid: "c_4", defId: "fracture_wave", upgraded: false },
      { uid: "c_5", defId: "bastion_pulse", upgraded: false },
      { uid: "c_6", defId: "temporal_surge", upgraded: false },
      { uid: "c_7", defId: "shard_bolt", upgraded: true },
    ];

    const arena = createArena({
      runSeed: 9001,
      act: 3,
      floorInAct: 5,
      nodeType: "boss",
      ascension: 4,
      hp: 50000,
      maxHp: 50000,
      maxFlux: 200,
      fluxRegen: 45,
      speed: 290,
      deck,
      relics: [],
      dailyModifierId: null,
    });

    const rng = createRng(arena.rngState);
    const extras: readonly EnemyArchetypeId[] = [
      "acolyte",
      "sniper",
      "charger",
      "mortar",
      "weaver",
      "bulwark",
    ];
    for (let i = 0; i < extras.length; i += 1) {
      const archetypeId = extras[i];
      if (!archetypeId) continue;
      const enemy = spawnEnemy(arena, { archetypeId }, rng, i, extras.length);
      arena.enemies.push(enemy);
    }
    arena.rngState = rng.getState();

    // Seed heavy projectiles
    const projectiles: Projectile[] = [];
    for (let i = 0; i < 40; i += 1) {
      const angle = (i / 40) * Math.PI * 2;
      const fromPlayer = i % 3 === 0;
      projectiles.push({
        id: `bench_p_${i}`,
        fromPlayer,
        x: ARENA_WIDTH / 2 + Math.cos(angle) * (fromPlayer ? 60 : 220),
        y: ARENA_HEIGHT / 2 + Math.sin(angle) * (fromPlayer ? 60 : 180),
        vx: Math.cos(angle + 0.4) * (fromPlayer ? 420 : 180),
        vy: Math.sin(angle + 0.4) * (fromPlayer ? 420 : 180),
        radius: 7,
        damage: 8,
        element: fromPlayer ? "chrono" : "pyro",
        life: 6,
        maxLife: 6,
        pierceLeft: 2,
        ricochetLeft: 2,
        hitIds: [],
        grazed: false,
        color: fromPlayer ? "#38bdf8" : "#f97316",
        knockback: 20,
        isCrit: false,
      });
    }
    arena.projectiles.push(...projectiles);

    // Seed heavy hazards
    const hazards: Hazard[] = [
      {
        id: "bench_h_lava",
        kind: "lava_pool",
        fromPlayer: false,
        x: ARENA_WIDTH * 0.3,
        y: ARENA_HEIGHT * 0.35,
        radius: 70,
        damage: 6,
        element: "pyro",
        life: 12,
        maxLife: 12,
        armed: true,
        tickTimer: 0.25,
        color: "#ea580c",
      },
      {
        id: "bench_h_grav",
        kind: "gravity_well",
        fromPlayer: false,
        x: ARENA_WIDTH * 0.72,
        y: ARENA_HEIGHT * 0.55,
        radius: 130,
        damage: 5,
        element: "chrono",
        life: 12,
        maxLife: 12,
        armed: true,
        tickTimer: 0.3,
        color: "#a855f7",
        pullStrength: 120,
      },
      {
        id: "bench_h_stasis",
        kind: "stasis_field",
        fromPlayer: true,
        x: ARENA_WIDTH * 0.5,
        y: ARENA_HEIGHT * 0.42,
        radius: 95,
        damage: 4,
        element: "chrono",
        life: 12,
        maxLife: 12,
        armed: true,
        tickTimer: 0.2,
        color: "#22d3ee",
        statusApplied: "stasis",
        statusDuration: 2,
      },
      {
        id: "bench_h_fire",
        kind: "fire_pool",
        fromPlayer: true,
        x: ARENA_WIDTH * 0.6,
        y: ARENA_HEIGHT * 0.28,
        radius: 80,
        damage: 5,
        element: "pyro",
        life: 12,
        maxLife: 12,
        armed: true,
        tickTimer: 0.25,
        color: "#fb923c",
        statusApplied: "scorch",
        statusDuration: 2.5,
        statusStacks: 1,
      },
      {
        id: "bench_h_mine",
        kind: "mine",
        fromPlayer: true,
        x: ARENA_WIDTH * 0.42,
        y: ARENA_HEIGHT * 0.68,
        radius: 65,
        damage: 18,
        element: "kinetic",
        life: 12,
        maxLife: 12,
        armed: true,
        tickTimer: 0,
        color: "#e2e8f0",
      },
      {
        id: "bench_h_mortar",
        kind: "mortar_zone",
        fromPlayer: false,
        x: ARENA_WIDTH * 0.25,
        y: ARENA_HEIGHT * 0.65,
        radius: 75,
        damage: 12,
        element: "pyro",
        life: 10,
        maxLife: 10,
        armed: false,
        tickTimer: 0,
        color: "#ef4444",
      },
    ];
    arena.hazards.push(...hazards);

    expect(arena.enemies.length).toBeGreaterThanOrEqual(7);
    expect(arena.enemies.some((e) => e.isBoss)).toBe(true);

    const frames = 600;
    const dt = 1 / 60;
    const input: InputState = {
      moveX: 1,
      moveY: 0,
      aimX: ARENA_WIDTH / 2,
      aimY: ARENA_HEIGHT / 2,
      dashPressed: false,
      castSlot: null,
      firePressed: false,
      cyclePressed: false,
    };

    const start = performance.now();
    for (let f = 0; f < frames; f += 1) {
      const t = f * 0.05;
      input.moveX = Math.cos(t);
      input.moveY = Math.sin(t);
      input.aimX = ARENA_WIDTH / 2 + Math.cos(t * 1.7) * 260;
      input.aimY = ARENA_HEIGHT / 2 + Math.sin(t * 1.7) * 180;
      input.castSlot = f % 25 === 0 ? f % 4 : null;
      input.firePressed = input.castSlot !== null;
      input.dashPressed = f % 90 === 0;

      stepArena(arena, input, dt, []);
    }
    const elapsedMs = performance.now() - start;
    const avgMsPerFrame = elapsedMs / frames;

    console.info(
      `[perf] heavy boss arena: ${frames} frames in ${elapsedMs.toFixed(2)} ms (${avgMsPerFrame.toFixed(4)} ms/frame)`,
    );

    expect(arena.failed).toBe(false);
    expect(avgMsPerFrame).toBeLessThan(2.5);
  });
});
