import { describe, expect, it } from "vitest";
import { chooseEnemyTelegraph, raycastToPillars } from "../../src/sim/ai";
import {
  applyDamageToEnemy,
  createArena,
  cycleHand,
  damagePillar,
  getCycleHandCost,
  spawnEnemy,
  stepArena,
} from "../../src/sim/arena";
import { getAscensionModifiers } from "../../src/sim/content/ascension";
import { getAspectLoadoutDef } from "../../src/sim/content/aspects";
import { createRng, shuffleInPlace } from "../../src/sim/rng";
import { createRun, selectMapNode } from "../../src/sim/run";
import {
  createDefaultSave,
  exportSaveCode,
  importSaveCode,
  isLoadoutUnlocked,
  migrateSave,
  selectAspectLoadout,
  unlockAspect,
  unlockAspectLoadout,
} from "../../src/sim/save";
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  type CardInstance,
  type InputState,
  TIME_SCALE_SLOW,
} from "../../src/sim/types";

function makeDeck(ids: readonly string[]): CardInstance[] {
  return ids.map((defId, idx) => ({ uid: `c_${idx}`, defId, upgraded: false }));
}

function idleInput(aimX = ARENA_WIDTH / 2 + 200, aimY = ARENA_HEIGHT / 2): InputState {
  return {
    moveX: 0,
    moveY: 0,
    aimX,
    aimY,
    dashPressed: false,
    castSlot: null,
    firePressed: false,
    cyclePressed: false,
  };
}

function makeBossArena(act: number, ascension = 0, runSeed = 505) {
  const deck = makeDeck([
    "shard_bolt",
    "shard_bolt",
    "prism_lance",
    "cinder_shot",
    "stasis_snare",
    "fracture_wave",
    "bastion_pulse",
    "temporal_surge",
  ]);
  const arena = createArena({
    runSeed,
    act,
    floorInAct: 5,
    nodeType: "boss",
    ascension,
    hp: 200,
    maxHp: 200,
    maxFlux: 140,
    fluxRegen: 25,
    speed: 285,
    deck,
    relics: [],
    dailyModifierId: null,
  });
  return arena;
}

describe("Bespoke Act Bosses", () => {
  it("Glass Archon fires rotating laser_sweep beams blocked by pillars and escalates beam count per phase", () => {
    const arena = makeBossArena(1);
    const boss = arena.enemies[0];
    expect(boss?.archetypeId).toBe("boss_archon");
    if (!boss) return;

    expect(arena.templateId).toBe("archon_sanctum");
    expect(arena.pillars.some((p) => p.kind === "obsidian")).toBe(true);
    expect(arena.pillars.some((p) => p.kind === "crystal")).toBe(true);

    // Raycast directly through a pillar stops at the pillar edge
    const obs = arena.pillars.find((p) => p.kind === "obsidian");
    expect(obs).toBeDefined();
    if (obs) {
      const ang = Math.atan2(obs.y - boss.y, obs.x - boss.x);
      const ray = raycastToPillars(boss.x, boss.y, ang, 920, arena.pillars);
      expect(ray.hitPillar).not.toBeNull();
      expect(ray.dist).toBeLessThan(920);
    }

    // Trigger Phase 1 laser_sweep (2nd pattern in Archon sequence)
    boss.bossPatternIndex = 1;
    expect(chooseEnemyTelegraph(boss, arena)).toBe("laser_sweep");
    boss.aiState = "telegraph";
    boss.telegraphType = "laser_sweep";
    boss.telegraphDuration = 0.05;
    boss.telegraphTimer = 0.01;
    boss.telegraphAngle = 0;

    stepArena(arena, { ...idleInput(), moveX: 1 }, 0.04, []);
    const p1Beams = arena.hazards.filter((h) => h.kind === "laser_beam");
    expect(p1Beams.length).toBe(1);

    // Phase 2 -> 2 simultaneous rotating beams
    arena.hazards = [];
    boss.phase = 2;
    boss.aiState = "telegraph";
    boss.telegraphType = "laser_sweep";
    boss.telegraphDuration = 0.05;
    boss.telegraphTimer = 0.01;
    stepArena(arena, { ...idleInput(), moveX: 1 }, 0.04, []);
    expect(arena.hazards.filter((h) => h.kind === "laser_beam").length).toBe(2);

    // Phase 3 -> 3 simultaneous rotating beams
    arena.hazards = [];
    boss.phase = 3;
    boss.aiState = "telegraph";
    boss.telegraphType = "laser_sweep";
    boss.telegraphDuration = 0.05;
    boss.telegraphTimer = 0.01;
    stepArena(arena, { ...idleInput(), moveX: 1 }, 0.04, []);
    expect(arena.hazards.filter((h) => h.kind === "laser_beam").length).toBe(3);

    // Verify beam angle actually rotates on subsequent steps
    const beamBefore = arena.hazards.find((h) => h.kind === "laser_beam")?.angle ?? 0;
    stepArena(arena, { ...idleInput(), moveX: 1 }, 0.05, []);
    const beamAfter = arena.hazards.find((h) => h.kind === "laser_beam")?.angle ?? 0;
    expect(beamAfter).not.toBe(beamBefore);
  });

  it("Furnace Colossus has slag armor reduced by destroying Heat Vents and spawns ticking lava pools", () => {
    const arena = makeBossArena(2);
    const boss = arena.enemies[0];
    expect(boss?.archetypeId).toBe("boss_colossus");
    if (!boss) return;

    const vents = arena.pillars.filter((p) => p.kind === "heat_vent");
    expect(vents.length).toBe(2);
    const rng = createRng(100);

    // With 2 active heat vents, slag armor reduces direct damage by 20%
    boss.shield = 200;
    const shieldBefore = boss.shield;
    applyDamageToEnemy(arena, boss, 100, "kinetic", false, [], rng);
    const absorbedWith2Vents = shieldBefore - boss.shield;
    expect(absorbedWith2Vents).toBe(80);

    // Destroy 1 Heat Vent -> strips 50% shield, applies Fracture, deals 8% Max HP rupture dmg
    const firstVent = vents[0];
    if (!firstVent) return;
    boss.shield = 200;
    const hpBeforeRupture = boss.hp;
    const destroyed = damagePillar(arena, firstVent, 999, [], rng);
    expect(destroyed).toBe(true);
    expect(arena.events.some((e) => e.type === "pillarBreak" && e.kind === "heat_vent")).toBe(true);
    expect(boss.statuses.fracture).toBeGreaterThan(0);
    expect(boss.hp).toBeLessThan(hpBeforeRupture);

    // Trigger lava_zone -> spawns persistent lava_pool that damages player standing inside
    boss.aiState = "telegraph";
    boss.telegraphType = "lava_zone";
    boss.telegraphDuration = 0.05;
    boss.telegraphTimer = 0.01;
    boss.telegraphX = arena.player.x;
    boss.telegraphY = arena.player.y;
    arena.player.invulnTimer = 0;

    stepArena(arena, { ...idleInput(), moveX: 0.2 }, 0.04, []);
    const pools = arena.hazards.filter((h) => h.kind === "lava_pool");
    expect(pools.length).toBeGreaterThanOrEqual(2);

    const hpStart = arena.player.hp;
    for (let i = 0; i < 40; i += 1) {
      stepArena(arena, { ...idleInput(), moveX: 0.2 }, 0.03, []);
    }
    expect(arena.player.hp).toBeLessThan(hpStart);
  });

  it("Singularity Prime gravity_well pulls player inward and chrono_warp raises slow-mo floor & boosts enemy shots", () => {
    const arena = makeBossArena(3);
    const boss = arena.enemies[0];
    expect(boss?.archetypeId).toBe("boss_singularity");
    if (!boss) return;

    // Put gravity well 120px to the right of player
    const wellX = arena.player.x + 120;
    const wellY = arena.player.y;
    const startX = arena.player.x;
    arena.hazards.push({
      id: "gw_test",
      kind: "gravity_well",
      fromPlayer: false,
      x: wellX,
      y: wellY,
      radius: 175,
      damage: 8,
      element: "chrono",
      life: 5,
      maxLife: 5,
      armed: true,
      tickTimer: 1,
      color: "#a855f7",
      pullStrength: 215,
    });
    // Move slightly or let active sim step pull player inward
    for (let i = 0; i < 15; i += 1) {
      stepArena(arena, { ...idleInput(), moveY: 0.1 }, 0.02, []);
    }
    expect(arena.player.x).toBeGreaterThan(startX + 4);

    // Chrono Warp field raises slow-mo floor above TIME_SCALE_SLOW even when idle
    arena.hazards = [
      {
        id: "cw_test",
        kind: "chrono_warp",
        fromPlayer: false,
        x: arena.player.x,
        y: arena.player.y,
        radius: 155,
        damage: 0,
        element: "chrono",
        life: 5,
        maxLife: 5,
        armed: true,
        tickTimer: 0,
        color: "#fbbf24",
      },
    ];
    for (let i = 0; i < 40; i += 1) {
      stepArena(arena, idleInput(), 0.04, []);
    }
    expect(arena.inChronoWarp).toBe(true);
    expect(arena.targetTimeScale).toBeGreaterThan(0.3);
    expect(arena.timeScale).toBeGreaterThan(TIME_SCALE_SLOW + 0.25);

    // Enemy projectile inside warp moves 1.35x faster than identical shot outside warp
    const startInside = arena.player.x;
    const startOutside = 950;
    arena.projectiles = [
      {
        id: "p_in",
        fromPlayer: false,
        x: startInside,
        y: arena.player.y - 60,
        vx: 100,
        vy: 0,
        radius: 5,
        damage: 5,
        element: "kinetic",
        life: 3,
        maxLife: 3,
        pierceLeft: 0,
        ricochetLeft: 0,
        hitIds: [],
        grazed: true,
        color: "#fff",
        knockback: 0,
        isCrit: false,
      },
      {
        id: "p_out",
        fromPlayer: false,
        x: startOutside,
        y: 80,
        vx: 100,
        vy: 0,
        radius: 5,
        damage: 5,
        element: "kinetic",
        life: 3,
        maxLife: 3,
        pierceLeft: 0,
        ricochetLeft: 0,
        hitIds: [],
        grazed: true,
        color: "#fff",
        knockback: 0,
        isCrit: false,
      },
    ];
    stepArena(arena, idleInput(), 0.04, []);
    const movedIn =
      (arena.projectiles.find((p) => p.id === "p_in")?.x ?? startInside) - startInside;
    const movedOut =
      (arena.projectiles.find((p) => p.id === "p_out")?.x ?? startOutside) - startOutside;
    expect(movedIn / movedOut).toBeCloseTo(1.35, 1);
  });
});

describe("New Enemy Archetypes & Destructible Cover", () => {
  it("Bulwark mitigates frontal hits and emits shieldDeflect, while flank hits deal full damage", () => {
    const arena = makeBossArena(1);
    const rng = createRng(77);
    const bulwark = spawnEnemy(arena, { archetypeId: "bulwark" }, rng, 0, 1, { x: 600, y: 340 });
    bulwark.facingAngle = 0; // Facing right (+X)
    bulwark.hp = 500;
    bulwark.maxHp = 500;
    arena.enemies = [bulwark];

    // Frontal hit (origin right of enemy)
    applyDamageToEnemy(arena, bulwark, 40, "kinetic", false, [], rng, 0, 0, false, 700, 340);
    expect(500 - bulwark.hp).toBe(14); // round(40 * 0.35)
    expect(arena.events.some((e) => e.type === "shieldDeflect")).toBe(true);

    // Flank hit from behind (origin left of enemy)
    const hpAfterFront = bulwark.hp;
    applyDamageToEnemy(arena, bulwark, 40, "kinetic", false, [], rng, 0, 0, false, 500, 340);
    expect(hpAfterFront - bulwark.hp).toBe(40);
  });

  it("Conduit caps summoned Shardlings at 2 per summoner", () => {
    const arena = makeBossArena(2);
    const rng = createRng(88);
    const conduit = spawnEnemy(arena, { archetypeId: "conduit" }, rng, 0, 1, { x: 700, y: 300 });
    arena.enemies = [conduit];

    expect(chooseEnemyTelegraph(conduit, arena)).toBe("summon");
    conduit.aiState = "telegraph";
    conduit.telegraphType = "summon";
    conduit.telegraphDuration = 0.05;
    conduit.telegraphTimer = 0.01;
    stepArena(arena, { ...idleInput(), moveX: 0.2 }, 0.04, []);

    const minions = arena.enemies.filter((e) => e.summonerId === conduit.id);
    expect(minions.length).toBe(2);
    // Subsequent selection falls back to orb_burst while cap is filled
    expect(chooseEnemyTelegraph(conduit, arena)).toBe("orb_burst");
  });

  it("Splitter splits into 2 Shardlings on death so the wave does not clear prematurely", () => {
    const arena = makeBossArena(1);
    const rng = createRng(99);
    const splitter = spawnEnemy(arena, { archetypeId: "splitter" }, rng, 0, 1, { x: 650, y: 340 });
    arena.enemies = [splitter];
    arena.wave = arena.maxWaves - 1;

    applyDamageToEnemy(arena, splitter, 999, "kinetic", false, [], rng);
    stepArena(arena, idleInput(), 0.02, []);

    expect(arena.cleared).toBe(false);
    expect(arena.enemies.filter((e) => e.archetypeId === "shardling").length).toBe(2);
  });

  it("Destructible crystal cover shatters into a Flux Shard and emits pillarBreak", () => {
    const arena = makeBossArena(1);
    const crystal = arena.pillars.find((p) => p.kind === "crystal");
    expect(crystal).toBeDefined();
    if (!crystal) return;
    const rng = createRng(111);
    const beforeCount = arena.pillars.length;
    const pickupsBefore = arena.pickups.length;

    expect(damagePillar(arena, crystal, 999, [], rng)).toBe(true);
    expect(arena.pillars.length).toBe(beforeCount - 1);
    expect(arena.events.some((e) => e.type === "pillarBreak" && e.kind === "crystal")).toBe(true);
    expect(arena.pickups.length).toBe(pickupsBefore + 1);
  });
});

describe("Ascension 1-10 Mutators & Alternate Aspect Loadouts", () => {
  it("applies rule mutators across A1, A2, A3, A7, A9, and A10", () => {
    expect(getAscensionModifiers(0).cycleHandCost).toBe(15);
    expect(getCycleHandCost(0)).toBe(15);
    expect(getCycleHandCost(7)).toBe(20);

    const a0Arena = makeBossArena(1, 0);
    const a1Arena = makeBossArena(1, 1);
    expect(a1Arena.enemies[0]?.telegraphDuration ?? 99).toBeLessThan(
      a0Arena.enemies[0]?.telegraphDuration ?? 0,
    );

    const a2Run = createRun({ seed: 303, ascension: 2 });
    const a2Arena = createArena({
      runSeed: 303,
      act: 1,
      floorInAct: 2,
      nodeType: "elite",
      ascension: 2,
      hp: 100,
      maxHp: 100,
      maxFlux: 100,
      fluxRegen: 20,
      speed: 280,
      deck: a2Run.deck,
      relics: a2Run.relics,
      dailyModifierId: null,
    });
    expect(a2Arena.enemies.some((e) => e.isElite && e.shield > 0)).toBe(true);

    // A7 cycleHand rejects with 17 Flux (needs 20)
    const a7Arena = makeBossArena(1, 7);
    a7Arena.player.flux = 17;
    a7Arena.player.cycleCooldown = 0;
    expect(cycleHand(a7Arena)).toBe(false);
    a7Arena.player.flux = 20;
    expect(cycleHand(a7Arena)).toBe(true);

    // A9 Forge grants 1 action instead of 2
    const a9Run = createRun({ seed: 404, ascension: 9 });
    const forgeNode = a9Run.map.nodes.find((n) => n.row === 4 && n.type === "forge");
    if (forgeNode) {
      a9Run.currentNodeId = forgeNode.prevIds[0] ?? null;
      expect(selectMapNode(a9Run, forgeNode.id)).toBe(true);
      expect(a9Run.forgeActionsLeft).toBe(1);
    }
    expect(getAscensionModifiers(10).extraDamageMult).toBeGreaterThan(1.1);
    expect(getAscensionModifiers(3).combatHeal).toBe(3);
  });

  it("unlocks, equips, migrates (SAVE_VERSION=1), and spawns alternate Aspect loadouts", () => {
    // Legacy save without loadout fields migrates cleanly
    const legacy = migrateSave({
      version: 1,
      profileId: "legacy_p",
      callsign: "OldTimer",
      chronodust: 200,
      unlockedAspects: ["chronomancer"],
    });
    expect(isLoadoutUnlocked(legacy, "chronomancer", "standard")).toBe(true);
    expect(isLoadoutUnlocked(legacy, "chronomancer", "alternate")).toBe(false);
    expect(legacy.selectedLoadouts.chronomancer).toBe("standard");

    // Unlock and equip alternate Chronomancer loadout (Rift Sniper)
    const save = createDefaultSave("p_alt", "Sniper");
    save.chronodust = 300;
    expect(unlockAspectLoadout(save, "chronomancer", "alternate")).toBe(true);
    expect(selectAspectLoadout(save, "chronomancer", "alternate")).toBe(true);
    expect(save.selectedLoadouts.chronomancer).toBe("alternate");

    // Locked Aspect cannot unlock loadout until Aspect is unlocked
    expect(unlockAspectLoadout(save, "pyroclast", "alternate")).toBe(false);
    expect(unlockAspect(save, "pyroclast")).toBe(true);
    expect(unlockAspectLoadout(save, "pyroclast", "alternate")).toBe(true);

    // Export / import round-trip preserves loadouts
    const reimported = importSaveCode(exportSaveCode(save));
    expect(reimported.selectedLoadouts.chronomancer).toBe("alternate");
    expect(isLoadoutUnlocked(reimported, "chronomancer", "alternate")).toBe(true);

    // createRun applies alternate deck and starter relic
    const run = createRun({ seed: 909, aspect: "chronomancer", save: reimported });
    const altDef = getAspectLoadoutDef("chronomancer", "alternate");
    expect(run.loadout).toBe("alternate");
    expect(run.relics[0]?.defId).toBe(altDef.starterRelicId);
    expect(run.deck.map((c) => c.defId)).toEqual([...altDef.starterDeckIds]);

    // Sanity check shuffle helper export still works cleanly
    const arr = [1, 2, 3, 4];
    shuffleInPlace(arr, createRng(12));
    expect(arr.length).toBe(4);
  });
});
