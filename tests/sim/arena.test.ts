import { describe, expect, it } from "vitest";
import {
  applyDamageToEnemy,
  castCardSlot,
  createArena,
  stepArena,
  tryDash,
} from "../../src/sim/arena";
import { createRng } from "../../src/sim/rng";
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  type CardInstance,
  HAND_SIZE,
  type InputState,
  TIME_SCALE_ACTIVE,
  TIME_SCALE_SLOW,
} from "../../src/sim/types";

function idleInput(aimX = ARENA_WIDTH / 2 + 200, aimY = ARENA_HEIGHT / 2): InputState {
  return {
    moveX: 0,
    moveY: 0,
    aimX,
    aimY,
    dashPressed: false,
    castSlot: null,
    firePressed: false,
  };
}

function makeCard(uid: string, defId: string, upgraded = false): CardInstance {
  return { uid, defId, upgraded };
}

function totalDeckUids(arena: ReturnType<typeof createArena>): string[] {
  return [
    ...arena.hand.map((c) => c.uid),
    ...arena.drawPile.map((c) => c.uid),
    ...arena.discardPile.map((c) => c.uid),
    ...arena.exhaustPile.map((c) => c.uid),
  ];
}

describe("Arena Simulation", () => {
  it("keeps kinetic time dilated at 0.05 when idle and snaps to 1.0 when moving or casting", () => {
    const deck = [
      makeCard("c1", "shard_bolt"),
      makeCard("c2", "shard_bolt"),
      makeCard("c3", "shard_bolt"),
      makeCard("c4", "shard_bolt"),
    ];
    const arena = createArena({
      runSeed: 101,
      act: 1,
      floorInAct: 0,
      nodeType: "combat",
      ascension: 0,
      hp: 80,
      maxHp: 80,
      maxFlux: 100,
      fluxRegen: 20,
      speed: 280,
      deck,
      relics: [],
      dailyModifierId: null,
    });

    for (let i = 0; i < 30; i += 1) {
      stepArena(arena, idleInput(), 1 / 60, []);
    }
    expect(arena.targetTimeScale).toBe(TIME_SCALE_SLOW);
    expect(arena.timeScale).toBeCloseTo(TIME_SCALE_SLOW, 2);

    // Move -> snaps to 1.0
    for (let i = 0; i < 30; i += 1) {
      stepArena(arena, { ...idleInput(), moveX: 1 }, 1 / 60, []);
    }
    expect(arena.targetTimeScale).toBe(TIME_SCALE_ACTIVE);
    expect(arena.timeScale).toBeGreaterThan(0.95);

    // Stop moving & cast -> castTimeTail keeps time active briefly
    stepArena(arena, { ...idleInput(), castSlot: 0 }, 1 / 60, []);
    expect(arena.castTimeTail).toBeGreaterThan(0.15);
    expect(arena.targetTimeScale).toBe(TIME_SCALE_ACTIVE);
  });

  it("grants dash i-frames and slides cleanly around pillars", () => {
    const arena = createArena({
      runSeed: 202,
      act: 1,
      floorInAct: 0,
      nodeType: "combat",
      ascension: 0,
      hp: 80,
      maxHp: 80,
      maxFlux: 100,
      fluxRegen: 20,
      speed: 280,
      deck: [makeCard("c1", "shard_bolt"), makeCard("c2", "shard_bolt")],
      relics: [],
      dailyModifierId: null,
    });

    arena.player.invulnTimer = 0;
    const dashed = tryDash(arena, 1, 0, []);
    expect(dashed).toBe(true);
    expect(arena.player.invulnTimer).toBeGreaterThan(0.2);

    // Dash directly into an enemy projectile -> zero damage taken
    arena.projectiles.push({
      id: "ep_test",
      fromPlayer: false,
      x: arena.player.x + 12,
      y: arena.player.y,
      vx: -200,
      vy: 0,
      radius: 8,
      damage: 25,
      element: "kinetic",
      life: 2,
      maxLife: 2,
      pierceLeft: 0,
      ricochetLeft: 0,
      hitIds: [],
      grazed: false,
      color: "#fff",
      knockback: 0,
      isCrit: false,
    });
    stepArena(arena, idleInput(), 1 / 60, []);
    expect(arena.player.hp).toBe(80);

    // Place player right at pillar surface and verify push-out prevents overlap
    const pillar = arena.pillars[0];
    if (!pillar) throw new Error("Expected at least one pillar");
    arena.player.x = pillar.x + 5;
    arena.player.y = pillar.y;
    stepArena(arena, idleInput(), 1 / 60, []);
    const dist = Math.hypot(arena.player.x - pillar.x, arena.player.y - pillar.y);
    expect(dist).toBeGreaterThanOrEqual(arena.player.radius + pillar.radius - 0.5);
  });

  it("detects near-miss Graze and restores Flux + increments combo", () => {
    const arena = createArena({
      runSeed: 303,
      act: 1,
      floorInAct: 0,
      nodeType: "combat",
      ascension: 0,
      hp: 80,
      maxHp: 80,
      maxFlux: 100,
      fluxRegen: 0,
      speed: 280,
      deck: [makeCard("c1", "shard_bolt")],
      relics: [],
      dailyModifierId: null,
    });
    arena.player.flux = 30;
    arena.player.invulnTimer = 0;

    // Enemy projectile passes 34px above player (outside hit radius 18+6=24, inside graze 18+36+6=60)
    arena.projectiles.push({
      id: "ep_graze",
      fromPlayer: false,
      x: arena.player.x,
      y: arena.player.y - 34,
      vx: 100,
      vy: 0,
      radius: 6,
      damage: 10,
      element: "kinetic",
      life: 2,
      maxLife: 2,
      pierceLeft: 0,
      ricochetLeft: 0,
      hitIds: [],
      grazed: false,
      color: "#fb7185",
      knockback: 0,
      isCrit: false,
    });

    stepArena(arena, idleInput(), 1 / 60, []);
    expect(arena.player.hp).toBe(80);
    expect(arena.player.grazedCount).toBe(1);
    expect(arena.player.comboCount).toBe(1);
    expect(arena.player.flux).toBeGreaterThanOrEqual(40);
    expect(arena.events.some((e) => e.type === "graze")).toBe(true);
  });

  it("maintains strict single-zone card invariant across casts, draws, reshuffles, and exhausts", () => {
    const deck = [
      makeCard("u1", "shard_bolt"),
      makeCard("u2", "temporal_surge"),
      makeCard("u3", "mend_protocol"), // exhausts
      makeCard("u4", "flame_sweep"),
      makeCard("u5", "prism_lance"),
      makeCard("u6", "stasis_snare"),
    ];
    const arena = createArena({
      runSeed: 404,
      act: 1,
      floorInAct: 0,
      nodeType: "combat",
      ascension: 0,
      hp: 80,
      maxHp: 80,
      maxFlux: 100,
      fluxRegen: 80,
      speed: 280,
      deck,
      relics: [],
      dailyModifierId: null,
    });

    const initialIds = new Set(deck.map((c) => c.uid));
    expect(arena.hand.length).toBe(HAND_SIZE);

    for (let step = 0; step < 120; step += 1) {
      stepArena(
        arena,
        {
          ...idleInput(arena.player.x + 200, arena.player.y),
          castSlot: step % 5 === 0 ? 0 : null,
        },
        1 / 60,
        [],
      );
      const ids = totalDeckUids(arena);
      expect(ids.length).toBe(deck.length);
      expect(new Set(ids).size).toBe(deck.length);
      for (const id of ids) {
        expect(initialIds.has(id)).toBe(true);
      }
    }
  });

  it("supports all 7 card target types cleanly (projectile, arc, nova, beam, mine, self, dash_strike)", () => {
    const deck = [
      makeCard("t1", "shard_bolt"),
      makeCard("t2", "fracture_wave"),
      makeCard("t3", "ignition_nova"),
      makeCard("t4", "prism_lance"),
      makeCard("t5", "pyre_mine"),
      makeCard("t6", "bastion_pulse"),
      makeCard("t7", "chrono_step"),
    ];
    const arena = createArena({
      runSeed: 505,
      act: 1,
      floorInAct: 0,
      nodeType: "combat",
      ascension: 0,
      hp: 80,
      maxHp: 80,
      maxFlux: 200,
      fluxRegen: 50,
      speed: 280,
      deck,
      relics: [],
      dailyModifierId: null,
    });

    // Place an enemy right along aim axis so AoE/beam/arc/dash hit it
    const enemy = arena.enemies[0];
    if (!enemy) throw new Error("Expected spawned enemy");
    enemy.x = arena.player.x + 120;
    enemy.y = arena.player.y;
    enemy.hp = 500;
    enemy.maxHp = 500;
    arena.player.aimAngle = 0;

    // Force all 7 cards into hand temporarily to exercise every branch
    arena.hand = deck.map((c) => ({ ...c }));
    arena.drawPile = [];
    for (let i = 0; i < 7; i += 1) {
      arena.player.flux = 200;
      const res = castCardSlot(arena, 0, []);
      expect(res.cast).toBe(true);
    }
    expect(arena.projectiles.length).toBeGreaterThanOrEqual(1);
    expect(arena.hazards.some((h) => h.kind === "beam_trace")).toBe(true);
    expect(arena.hazards.some((h) => h.kind === "mine")).toBe(true);
    expect(enemy.hp).toBeLessThan(500);
    // Fracture was either active or consumed by a Meltdown elemental reaction from Pyro hit
    expect(
      enemy.statuses.fracture > 0 ||
        arena.events.some((e) => e.type === "reaction" && e.reaction === "meltdown"),
    ).toBe(true);
    expect(enemy.statuses.scorch).toBeGreaterThan(0);
  });

  it("triggers boss phase transitions at 66% and 33% HP", () => {
    const arena = createArena({
      runSeed: 606,
      act: 1,
      floorInAct: 5,
      nodeType: "boss",
      ascension: 0,
      hp: 100,
      maxHp: 100,
      maxFlux: 100,
      fluxRegen: 20,
      speed: 280,
      deck: [makeCard("c1", "shard_bolt")],
      relics: [],
      dailyModifierId: null,
    });
    const boss = arena.enemies[0];
    if (!boss) throw new Error("Expected spawned boss");
    expect(boss.isBoss).toBe(true);
    expect(boss.phase).toBe(1);

    const rng = createRng(1);
    // Drop below 66%
    applyDamageToEnemy(arena, boss, Math.round(boss.maxHp * 0.48), "chrono", false, [], rng);
    expect(boss.phase).toBe(2);
    expect(boss.aiState).toBe("phase_shift");
    expect(arena.events.some((e) => e.type === "bossPhase" && e.phase === 2)).toBe(true);

    // Exit phase_shift before delivering Phase 3 burst
    boss.aiState = "move";
    applyDamageToEnemy(arena, boss, Math.round(boss.maxHp * 0.45), "pyro", false, [], rng);
    expect(boss.phase).toBe(3);
    expect(arena.events.some((e) => e.type === "bossPhase" && e.phase === 3)).toBe(true);
  });

  it("allows clearing Act 1 Floor 1 smoothly while careless standing still leads to defeat", () => {
    const deck = [
      makeCard("c1", "shard_bolt"),
      makeCard("c2", "shard_bolt"),
      makeCard("c3", "time_splinter"),
      makeCard("c4", "prism_lance"),
      makeCard("c5", "bastion_pulse"),
    ];
    const winArena = createArena({
      runSeed: 808,
      act: 1,
      floorInAct: 0,
      nodeType: "combat",
      ascension: 0,
      hp: 82,
      maxHp: 82,
      maxFlux: 100,
      fluxRegen: 22,
      speed: 285,
      deck,
      relics: [],
      dailyModifierId: null,
    });

    // Simple bot: strafe around center, aim at nearest enemy, fire affordable card
    for (let tick = 0; tick < 60 * 50 && !winArena.cleared && !winArena.failed; tick += 1) {
      const target = winArena.enemies[0];
      const aimX = target ? target.x : winArena.player.x + 100;
      const aimY = target ? target.y : winArena.player.y;
      const t = tick / 60;
      stepArena(
        winArena,
        {
          moveX: Math.cos(t * 2.1),
          moveY: Math.sin(t * 2.1),
          aimX,
          aimY,
          dashPressed: tick % 90 === 45,
          castSlot: null,
          firePressed: tick % 10 === 0,
        },
        1 / 60,
        [],
      );
    }
    expect(winArena.cleared).toBe(true);
    expect(winArena.realElapsed).toBeLessThan(45);

    // Standing still moving blindly with zero attacks loses eventually
    const loseArena = createArena({
      runSeed: 808,
      act: 1,
      floorInAct: 0,
      nodeType: "combat",
      ascension: 0,
      hp: 40,
      maxHp: 40,
      maxFlux: 100,
      fluxRegen: 20,
      speed: 285,
      deck,
      relics: [],
      dailyModifierId: null,
    });
    for (let tick = 0; tick < 60 * 30 && !loseArena.failed; tick += 1) {
      // Keep moving in place into active time without attacking or dodging
      const e = loseArena.enemies[0];
      const dirX = e ? Math.sign(e.x - loseArena.player.x) : 1;
      const dirY = e ? Math.sign(e.y - loseArena.player.y) : 0;
      stepArena(
        loseArena,
        {
          moveX: dirX,
          moveY: dirY,
          aimX: loseArena.player.x + 100,
          aimY: loseArena.player.y,
          dashPressed: false,
          castSlot: null,
          firePressed: false,
        },
        1 / 60,
        [],
      );
    }
    expect(loseArena.failed).toBe(true);
  });

  it("applies daily modifier effects (ironclad, hyperflux, chronostorm, overclocked, emberwake)", () => {
    const baseDeck = [makeCard("c1", "shard_bolt")];
    const baseParams = {
      runSeed: 909,
      act: 1,
      floorInAct: 0,
      nodeType: "combat" as const,
      ascension: 0,
      hp: 80,
      maxHp: 80,
      maxFlux: 100,
      fluxRegen: 20,
      speed: 280,
      deck: baseDeck,
      relics: [],
    };

    const normal = createArena({ ...baseParams, dailyModifierId: null });
    const ironclad = createArena({ ...baseParams, dailyModifierId: "ironclad" });
    expect(ironclad.player.aegis).toBe(12);
    expect(normal.player.aegis).toBe(0);
    const nEnemy = normal.enemies[0];
    const iEnemy = ironclad.enemies[0];
    if (!nEnemy || !iEnemy) throw new Error("Expected spawned enemies");
    expect(iEnemy.maxHp).toBe(Math.round(nEnemy.maxHp * 1.15));

    const hyperflux = createArena({ ...baseParams, dailyModifierId: "hyperflux" });
    expect(hyperflux.player.fluxRegen).toBeCloseTo(25, 2);
    const hEnemy = hyperflux.enemies[0];
    if (!hEnemy) throw new Error("Expected spawned enemy");
    expect(hEnemy.projectileSpeed).toBeCloseTo(nEnemy.projectileSpeed * 1.15, 2);

    const chrono = createArena({ ...baseParams, dailyModifierId: "chronostorm" });
    stepArena(chrono, idleInput(), 1 / 60, []);
    expect(chrono.targetTimeScale).toBe(0.03);

    const overclocked = createArena({ ...baseParams, dailyModifierId: "overclocked" });
    overclocked.player.flux = 100;
    castCardSlot(overclocked, 0, []);
    expect(overclocked.player.flux).toBe(89); // shard_bolt costs 12 - 1 = 11

    const ember = createArena({ ...baseParams, dailyModifierId: "emberwake" });
    tryDash(ember, 1, 0, []);
    expect(ember.hazards.some((h) => h.kind === "fire_pool")).toBe(true);
  });
});
