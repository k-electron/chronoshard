import { describe, expect, it } from "vitest";
import {
  CYCLE_HAND_COST,
  applyDamageToEnemy,
  createArena,
  cycleHand,
  stepArena,
} from "../../src/sim/arena";
import { getCardDef } from "../../src/sim/content/cards";
import { createRelicInstance } from "../../src/sim/content/relics";
import { evaluateDamageCascade, triggerRelicEvent } from "../../src/sim/relicEngine";
import { createRng } from "../../src/sim/rng";
import type { CardInstance, InputState } from "../../src/sim/types";

function makeDeck(ids: string[]): CardInstance[] {
  return ids.map((defId, idx) => ({ uid: `c_${idx}`, defId, upgraded: false }));
}

function makeTestArena(relicIds: string[] = []) {
  const rng = createRng(4242);
  const relics = relicIds.map((id, i) => createRelicInstance(`r_${i}`, id, rng, "rare"));
  const deck = makeDeck([
    "shard_bolt",
    "cinder_shot",
    "cryo_prism",
    "fracture_wave",
    "thermal_arc",
    "shatter_lance",
    "cinder_catalyst",
    "bastion_pulse",
  ]);
  const arena = createArena({
    runSeed: 4242,
    act: 1,
    floorInAct: 0,
    nodeType: "combat",
    ascension: 0,
    hp: 100,
    maxHp: 100,
    maxFlux: 120,
    fluxRegen: 20,
    speed: 260,
    deck,
    relics,
    dailyModifierId: null,
  });
  return { arena, relics, rng };
}

const IDLE_INPUT: InputState = {
  moveX: 0,
  moveY: 0,
  aimX: 600,
  aimY: 340,
  dashPressed: false,
  castSlot: null,
  firePressed: false,
  cyclePressed: false,
};

describe("Elemental Reactions, Hand Cycling & Sprint Relics", () => {
  it("triggers SHATTER when Chrono or Kinetic hits an enemy in Stasis", () => {
    const { arena, relics, rng } = makeTestArena(["resonance_core"]);
    const enemy = arena.enemies[0];
    expect(enemy).toBeDefined();
    if (!enemy) return;
    enemy.hp = 200;
    enemy.maxHp = 200;
    enemy.statuses.stasis = 3.0;
    arena.player.flux = 60;
    arena.player.aegis = 0;

    applyDamageToEnemy(arena, enemy, 20, "chrono", false, relics, rng);

    expect(enemy.statuses.stasis).toBe(0);
    expect(arena.reactionsTriggered).toBe(1);
    expect(arena.events.some((e) => e.type === "reaction" && e.reaction === "shatter")).toBe(true);
    // 4 radial shrapnel projectiles spawned
    expect(arena.projectiles.filter((p) => p.fromPlayer).length).toBe(4);
    // resonance_core triggered: +10 Flux, +6 Aegis
    expect(arena.player.flux).toBe(70);
    expect(arena.player.aegis).toBe(6);
  });

  it("triggers MELTDOWN AoE without infinite recursion when Pyro hits Fractured enemy", () => {
    const { arena, relics, rng } = makeTestArena();
    const e1 = arena.enemies[0];
    const e2 = arena.enemies[1];
    expect(e1).toBeDefined();
    expect(e2).toBeDefined();
    if (!e1 || !e2) return;
    e1.hp = 250;
    e1.maxHp = 250;
    e2.hp = 250;
    e2.maxHp = 250;
    e1.x = 600;
    e1.y = 340;
    e2.x = 640;
    e2.y = 340;
    e1.statuses.fracture = 3.0;
    e2.statuses.fracture = 3.0; // Also fractured — must NOT recurse infinitely!

    applyDamageToEnemy(arena, e1, 20, "pyro", false, relics, rng);

    expect(e1.statuses.fracture).toBe(0);
    expect(arena.reactionsTriggered).toBe(1);
    expect(arena.events.some((e) => e.type === "reaction" && e.reaction === "meltdown")).toBe(true);
    expect(e2.hp).toBeLessThan(250);
    expect(e2.statuses.scorchStacks).toBeGreaterThanOrEqual(2);
  });

  it("triggers THERMAL SHOCK and refunds Flux when Chrono hits Scorched enemy", () => {
    const { arena, relics, rng } = makeTestArena();
    const enemy = arena.enemies[0];
    expect(enemy).toBeDefined();
    if (!enemy) return;
    enemy.hp = 200;
    enemy.statuses.scorch = 4.0;
    enemy.statuses.scorchStacks = 3;
    arena.player.flux = 40;

    applyDamageToEnemy(arena, enemy, 15, "chrono", false, relics, rng);

    expect(enemy.statuses.scorchStacks).toBe(0);
    expect(arena.reactionsTriggered).toBe(1);
    expect(arena.events.some((e) => e.type === "reaction" && e.reaction === "thermal_shock")).toBe(
      true,
    );
    expect(arena.player.flux).toBeGreaterThan(40);
  });

  it("triggers BASTION REPRISAL when Aegis absorbs a full enemy hit", () => {
    const { arena, relics } = makeTestArena();
    const enemy = arena.enemies[0];
    expect(enemy).toBeDefined();
    if (!enemy) return;
    enemy.hp = 120;
    enemy.x = arena.player.x + 15;
    enemy.y = arena.player.y;
    arena.player.aegis = 40;
    arena.player.invulnTimer = 0;

    // Step arena so contact damage hits player while holding Aegis
    stepArena(arena, IDLE_INPUT, 1 / 60, relics);

    expect(arena.events.some((e) => e.type === "reaction" && e.reaction === "bastion_pulse")).toBe(
      true,
    );
    expect(enemy.hp).toBeLessThan(120);
  });

  it("cycles hand via cycleHand() costing 15 Flux and setting cooldown", () => {
    const { arena, rng } = makeTestArena();
    const beforeUids = arena.hand.map((c) => c.uid);
    const fluxBefore = arena.player.flux;

    const ok = cycleHand(arena, rng);
    expect(ok).toBe(true);
    expect(arena.player.flux).toBe(fluxBefore - CYCLE_HAND_COST);
    expect(arena.player.cycleCooldown).toBeGreaterThan(0);
    expect(arena.hand.length).toBe(4);
    expect(arena.discardPile.length).toBe(4);
    expect(arena.hand.map((c) => c.uid)).not.toEqual(beforeUids);

    // Blocked while on cooldown
    expect(cycleHand(arena, rng)).toBe(false);
  });

  it("supports vault_magnet (Aegis bonus) and tempo_metronome (every 3rd cast)", () => {
    const { arena, relics } = makeTestArena(["vault_magnet", "tempo_metronome"]);
    const shard = getCardDef("shard_bolt");

    // No Aegis -> vault_magnet inactive; counter 0 -> tempo_metronome inactive
    const baseNoAegis = evaluateDamageCascade(shard, 10, relics, {
      comboCount: 0,
      playerHpRatio: 1,
      playerAegis: 0,
      skipCritRoll: true,
    });
    expect(baseNoAegis.base).toBe(10);

    // With Aegis -> vault_magnet adds +14 base
    const withAegis = evaluateDamageCascade(shard, 10, relics, {
      comboCount: 0,
      playerHpRatio: 1,
      playerAegis: 12,
      skipCritRoll: true,
    });
    expect(withAegis.base).toBeGreaterThan(10);

    // Advance tempo_metronome counter twice -> counter === 2 activates ×1.50
    triggerRelicEvent("onCast", relics, arena.player);
    triggerRelicEvent("onCast", relics, arena.player);
    const thirdCast = evaluateDamageCascade(shard, 10, relics, {
      comboCount: 0,
      playerHpRatio: 1,
      playerAegis: 0,
      skipCritRoll: true,
    });
    expect(thirdCast.steps.some((s) => s.relicName === "Tempo Metronome")).toBe(true);
  });
});
