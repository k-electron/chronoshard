import { describe, expect, it } from "vitest";
import { ALL_CARD_IDS, getCardDef } from "../../src/sim/content/cards";
import { ENEMIES } from "../../src/sim/content/enemies";
import { EVENTS } from "../../src/sim/content/events";
import { ALL_RELIC_IDS, createRelicInstance } from "../../src/sim/content/relics";
import {
  computeRelicAffixTotals,
  evaluateDamageCascade,
  triggerRelicEvent,
} from "../../src/sim/relicEngine";
import { createRng } from "../../src/sim/rng";
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  PLAYER_RADIUS,
  type PlayerState,
  type RelicInstance,
} from "../../src/sim/types";

function makePlayer(): PlayerState {
  return {
    x: ARENA_WIDTH / 2,
    y: ARENA_HEIGHT / 2,
    vx: 0,
    vy: 0,
    radius: PLAYER_RADIUS,
    aimAngle: 0,
    hp: 80,
    maxHp: 80,
    aegis: 0,
    flux: 40,
    maxFlux: 100,
    fluxRegen: 20,
    dashCooldown: 0,
    dashTimer: 0,
    dashDirX: 1,
    dashDirY: 0,
    invulnTimer: 0,
    overheat: 0,
    comboCount: 0,
    comboTimer: 0,
    speed: 280,
    grazedCount: 0,
    damageDealt: 0,
    cycleCooldown: 0,
    reprisalCooldown: 0,
    dashCount: 0,
  };
}

describe("Content Library & Prism Relic Cascade Engine", () => {
  it("contains the full required content counts", () => {
    expect(ALL_CARD_IDS.length).toBeGreaterThanOrEqual(36);
    expect(ALL_RELIC_IDS.length).toBeGreaterThanOrEqual(30);
    const allEnemies = Object.values(ENEMIES);
    expect(allEnemies.filter((e) => !e.isBoss).length).toBeGreaterThanOrEqual(8);
    expect(allEnemies.filter((e) => e.isBoss).length).toBe(3);
    expect(EVENTS.length).toBeGreaterThanOrEqual(8);
  });

  it("rolls affix counts according to rarity tiers (Common 0-1, Rare 1-2, Mythic 2-3)", () => {
    const rng = createRng(555);
    for (let i = 0; i < 40; i += 1) {
      const common = createRelicInstance(`c_${i}`, "chrono_quartz", rng, "common");
      const rare = createRelicInstance(`r_${i}`, "fractal_lens", rng, "rare");
      const mythic = createRelicInstance(`m_${i}`, "solar_crown", rng, "mythic");
      expect(common.affixes.length).toBeGreaterThanOrEqual(0);
      expect(common.affixes.length).toBeLessThanOrEqual(1);
      expect(rare.affixes.length).toBeGreaterThanOrEqual(1);
      expect(rare.affixes.length).toBeLessThanOrEqual(2);
      expect(mythic.affixes.length).toBeGreaterThanOrEqual(2);
      expect(mythic.affixes.length).toBeLessThanOrEqual(3);
    }
  });

  it("evaluates strictly LEFT-TO-RIGHT so +Mult BEFORE ×Mult deals more damage than ×Mult BEFORE +Mult", () => {
    const card = getCardDef("prism_lance"); // chrono element
    const addMultRelic: RelicInstance = {
      uid: "r_add",
      defId: "hourglass_heart", // +0.85 Mult to chrono
      rarity: "rare",
      affixes: [],
      counter: 0,
    };
    const xMultRelic: RelicInstance = {
      uid: "r_x",
      defId: "diamond_clock", // ×1.65 Mult to chrono
      rarity: "mythic",
      affixes: [],
      counter: 0,
    };

    const goodOrder = evaluateDamageCascade(card, 20, [addMultRelic, xMultRelic], {
      comboCount: 0,
      playerHpRatio: 1,
      skipCritRoll: true,
    });
    const badOrder = evaluateDamageCascade(card, 20, [xMultRelic, addMultRelic], {
      comboCount: 0,
      playerHpRatio: 1,
      skipCritRoll: true,
    });

    // (1 + 0.85) * 1.65 = 3.0525 -> 20 * 3.0525 = 61
    // (1 * 1.65) + 0.85 = 2.50   -> 20 * 2.50   = 50
    expect(goodOrder.total).toBeGreaterThan(badOrder.total);
    expect(goodOrder.total).toBe(61);
    expect(badOrder.total).toBe(50);
    expect(goodOrder.steps.length).toBe(2);
    expect(goodOrder.steps[0]?.kind).toBe("addMult");
    expect(goodOrder.steps[1]?.kind).toBe("xMult");
  });

  it("updates stateful counters and reactive triggers (onDash, onGraze, onKill, onCast)", () => {
    const player = makePlayer();
    player.hp = 50;
    const relics: RelicInstance[] = [
      { uid: "p1", defId: "pendulum_weight", rarity: "rare", affixes: [], counter: 0 },
      { uid: "p2", defId: "phase_greaves", rarity: "common", affixes: [], counter: 0 },
      { uid: "p3", defId: "slipstream_ring", rarity: "common", affixes: [], counter: 0 },
      { uid: "p4", defId: "soul_siphon", rarity: "rare", affixes: [], counter: 0 },
      { uid: "p5", defId: "reaper_prism", rarity: "mythic", affixes: [], counter: 0 },
      { uid: "p6", defId: "flux_capacitor", rarity: "rare", affixes: [], counter: 0 },
    ];

    triggerRelicEvent("onDash", relics, player);
    expect(relics[0]?.counter).toBe(1);
    expect(player.aegis).toBe(6);

    triggerRelicEvent("onGraze", relics, player);
    expect(player.aegis).toBe(10);

    triggerRelicEvent("onKill", relics, player);
    expect(relics[4]?.counter).toBe(1);
    expect(player.hp).toBe(52);

    // Every 4th cast triggers Flux Capacitor refund
    const fluxBefore = player.flux;
    triggerRelicEvent("onCast", relics, player);
    triggerRelicEvent("onCast", relics, player);
    triggerRelicEvent("onCast", relics, player);
    expect(player.flux).toBe(fluxBefore);
    triggerRelicEvent("onCast", relics, player);
    expect(player.flux).toBe(fluxBefore + 18);

    // Confirm Pendulum Weight & Reaper Prism now contribute to cascade
    const breakdown = evaluateDamageCascade(getCardDef("shard_bolt"), 10, relics, {
      comboCount: 0,
      playerHpRatio: 1,
      skipCritRoll: true,
    });
    expect(breakdown.base).toBe(14); // 10 + 4*1
    expect(breakdown.mult).toBe(1.45); // 1.35 + 0.1*1
  });

  it("caps dashCooldownReduction and critChance cleanly when summing affixes", () => {
    const relics: RelicInstance[] = [
      {
        uid: "a1",
        defId: "chrono_quartz",
        rarity: "mythic",
        counter: 0,
        affixes: [
          { id: "x1", label: "-50% Dash CD", stat: "dashCooldownReduction", value: 0.5 },
          { id: "x2", label: "+60% Crit", stat: "critChance", value: 0.6 },
        ],
      },
      {
        uid: "a2",
        defId: "fractal_lens",
        rarity: "mythic",
        counter: 0,
        affixes: [
          { id: "x3", label: "-40% Dash CD", stat: "dashCooldownReduction", value: 0.4 },
          { id: "x4", label: "+50% Crit", stat: "critChance", value: 0.5 },
        ],
      },
    ];
    const totals = computeRelicAffixTotals(relics);
    expect(totals.dashCooldownReduction).toBe(0.6);
    expect(totals.critChance).toBe(0.85);
  });
});
