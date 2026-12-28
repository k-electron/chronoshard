import { describe, expect, it } from "vitest";
import {
  castCardSlot,
  createArena,
  cycleHand,
  drawCards,
  spawnEnemy,
  stepArena,
} from "../../src/sim/arena";
import { ASPECT_ORDER, LOADOUT_ORDER, getAspectLoadoutDef } from "../../src/sim/content/aspects";
import { getCardDef, getCardStats } from "../../src/sim/content/cards";
import { createRelicInstance } from "../../src/sim/content/relics";
import { checkMapPacing, generateActMap } from "../../src/sim/mapGen";
import { createRng, shuffleInPlace } from "../../src/sim/rng";
import { createRun } from "../../src/sim/run";
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  type AspectId,
  type AspectLoadoutId,
  type EnemyAiState,
  HAND_SIZE,
  type InputState,
  type RelicInstance,
} from "../../src/sim/types";

function collectAllCardUids(arena: ReturnType<typeof createArena>): string[] {
  return [
    ...arena.hand.map((c) => c.uid),
    ...arena.drawPile.map((c) => c.uid),
    ...arena.discardPile.map((c) => c.uid),
    ...arena.exhaustPile.map((c) => c.uid),
  ];
}

function buildCombatBotInput(
  arena: ReturnType<typeof createArena>,
  botMode: "tactical" | "idle",
): InputState {
  const pl = arena.player;
  const enemies = arena.enemies.filter((e) => e.hp > 0);
  if (enemies.length === 0) {
    return {
      moveX: 0,
      moveY: 0,
      aimX: pl.x + 120,
      aimY: pl.y,
      dashPressed: false,
      castSlot: null,
      firePressed: false,
      cyclePressed: false,
    };
  }

  // Target priority: Furnace Colossus heat vents first if alive, else nearest enemy
  const heatVent = arena.pillars.find((p) => p.kind === "heat_vent");
  let targetX = enemies[0]?.x ?? pl.x + 100;
  let targetY = enemies[0]?.y ?? pl.y;
  if (heatVent && enemies.some((e) => e.archetypeId === "boss_colossus")) {
    targetX = heatVent.x;
    targetY = heatVent.y;
  } else {
    let bestD = Number.POSITIVE_INFINITY;
    for (const e of enemies) {
      const d = Math.hypot(e.x - pl.x, e.y - pl.y);
      if (d < bestD) {
        bestD = d;
        targetX = e.x;
        targetY = e.y;
      }
    }
  }

  const targetDist = Math.hypot(targetX - pl.x, targetY - pl.y);

  // Pick highest-value affordable card slot (aware of card range vs target distance)
  let bestSlot: number | null = null;
  let bestScore = -1;
  let hasShortRangeCard = false;
  for (let i = 0; i < arena.hand.length; i += 1) {
    const c = arena.hand[i];
    if (!c) continue;
    const def = getCardDef(c.defId);
    const st = getCardStats(def, c.upgraded);
    if (
      (def.targetType === "arc" || def.targetType === "nova" || def.targetType === "dash_strike") &&
      st.baseDamage > 0
    ) {
      hasShortRangeCard = true;
    }
    if (pl.flux < st.cost) continue;
    let score = st.baseDamage + st.aegisGain * (pl.aegis < 18 ? 2.2 : 0.6) + st.healGain * 3;
    if (def.targetType === "self" && pl.aegis >= 25 && st.healGain === 0) score *= 0.25;
    if (def.targetType === "projectile") score += 6;
    if (
      (def.targetType === "arc" || def.targetType === "nova" || def.targetType === "dash_strike") &&
      st.baseDamage > 0 &&
      targetDist > st.range + 24
    ) {
      score *= 0.1;
    }
    if (def.targetType === "mine" && targetDist > st.range + 110) {
      score *= 0.2;
    }
    if (score > bestScore) {
      bestScore = score;
      bestSlot = i;
    }
  }

  if (botMode === "idle") {
    return {
      moveX: 0,
      moveY: 0,
      aimX: targetX,
      aimY: targetY,
      dashPressed: false,
      castSlot: bestSlot,
      firePressed: false,
      cyclePressed: false,
    };
  }

  // Tactical steering: orbit at safe range, evade enemy projectiles, hazards & pillars
  let mx = 0;
  let my = 0;
  let wantDash = false;

  // 1) Evade incoming enemy projectiles
  for (const p of arena.projectiles) {
    if (p.fromPlayer) continue;
    const dx = pl.x - p.x;
    const dy = pl.y - p.y;
    const d = Math.hypot(dx, dy);
    if (d < 130 && d > 0.1) {
      const perpX = -p.vy;
      const perpY = p.vx;
      const pm = Math.max(0.1, Math.hypot(perpX, perpY));
      const side = dx * (perpX / pm) + dy * (perpY / pm) >= 0 ? 1 : -1;
      mx += (perpX / pm) * side * 2.2 + (dx / d) * 1.1;
      my += (perpY / pm) * side * 2.2 + (dy / d) * 1.1;
      if (d < 62) wantDash = true;
    }
  }

  // 2) Evade active hazardous zones (lava_pool, gravity_well, chrono_warp)
  for (const hz of arena.hazards) {
    if (hz.fromPlayer) continue;
    if (hz.kind === "lava_pool" || hz.kind === "gravity_well" || hz.kind === "chrono_warp") {
      const dx = pl.x - hz.x;
      const dy = pl.y - hz.y;
      const d = Math.hypot(dx, dy);
      if (d < hz.radius + 45 && d > 0.1) {
        mx += (dx / d) * 2.5;
        my += (dy / d) * 2.5;
        if (hz.kind === "gravity_well" && d < hz.radius * 0.7) wantDash = true;
      }
    }
  }

  // 3) Avoid pillars & walls
  for (const p of arena.pillars) {
    const dx = pl.x - p.x;
    const dy = pl.y - p.y;
    const d = Math.hypot(dx, dy);
    if (d < p.radius + 64 && d > 0.1) {
      mx += (dx / d) * 1.8;
      my += (dy / d) * 1.8;
    }
  }
  const pad = 95;
  if (pl.x < pad) mx += 1.6;
  if (pl.x > ARENA_WIDTH - pad) mx -= 1.6;
  if (pl.y < pad) my += 1.6;
  if (pl.y > ARENA_HEIGHT - pad) my -= 1.6;

  // 4) Strafe around target at preferred range (closer for melee/arc Aegis kits)
  const desiredMax = hasShortRangeCard ? 135 : 290;
  const desiredMin = hasShortRangeCard ? 75 : 170;
  const dx = targetX - pl.x;
  const dy = targetY - pl.y;
  const d = Math.hypot(dx, dy);
  if (d > 1) {
    const ang = Math.atan2(dy, dx);
    if (d > desiredMax) {
      mx += Math.cos(ang) * 1.1;
      my += Math.sin(ang) * 1.1;
    } else if (d < desiredMin) {
      mx -= Math.cos(ang) * 1.1;
      my -= Math.sin(ang) * 1.1;
      wantDash = true;
    }
    const orbit = ang + Math.PI * 0.5;
    mx += Math.cos(orbit) * 0.85;
    my += Math.sin(orbit) * 0.85;
  }

  const mm = Math.hypot(mx, my);
  if (mm > 0.01) {
    mx /= mm;
    my /= mm;
  }

  return {
    moveX: mx,
    moveY: my,
    aimX: targetX,
    aimY: targetY,
    dashPressed: wantDash && pl.dashCooldown <= 0,
    castSlot: bestSlot,
    firePressed: false,
    cyclePressed: bestSlot === null && pl.flux >= 20 && pl.cycleCooldown <= 0,
  };
}

function simulateFight(
  aspect: AspectId,
  loadout: AspectLoadoutId,
  act: number,
  nodeType: "combat" | "elite" | "boss",
  seed: number,
  botMode: "tactical" | "idle",
  extraRelicIds: string[] = [],
  extraCards: string[] = [],
  hp = 100,
) {
  const run = createRun({ seed, aspect, loadout });
  const rng = createRng(seed + 19);
  const deck = [
    ...run.deck,
    ...extraCards.map((defId, i) => ({ uid: `ex_${i}`, defId, upgraded: act >= 2 })),
  ];
  const relics: RelicInstance[] = [
    ...run.relics,
    ...extraRelicIds.map((id, i) =>
      createRelicInstance(`er_${i}`, id, rng, act >= 2 ? "rare" : "common"),
    ),
  ];
  const arena = createArena({
    runSeed: seed,
    act,
    floorInAct: nodeType === "boss" ? 5 : 0,
    nodeType,
    ascension: 0,
    hp,
    maxHp: hp,
    maxFlux: run.maxFlux + (act - 1) * 15,
    fluxRegen: run.fluxRegen + (act - 1) * 5,
    speed: run.speed,
    deck,
    relics,
    dailyModifierId: null,
  });

  let ticks = 0;
  let maxBossPhase = 1;
  let playerHits = 0;
  let blockedDmg = 0;
  let telegraphsFired = 0;
  const maxTicks = 60 * 95; // 95s real-time cap
  while (!arena.cleared && !arena.failed && ticks < maxTicks) {
    const input = buildCombatBotInput(arena, botMode);
    stepArena(arena, input, 1 / 60, relics);
    for (const ev of arena.events) {
      if (ev.type === "playerHurt") {
        playerHits += 1;
        blockedDmg += ev.blocked;
      } else if (ev.type === "telegraphFire") {
        telegraphsFired += 1;
      }
    }
    for (const e of arena.enemies) {
      if (e.isBoss && e.phase > maxBossPhase) maxBossPhase = e.phase;
    }
    ticks += 1;
  }

  return {
    cleared: arena.cleared,
    failed: arena.failed,
    hpLeft: arena.player.hp,
    elapsedSec: ticks / 60,
    simElapsed: Number(arena.elapsed.toFixed(2)),
    maxBossPhase,
    damageDealt: arena.player.damageDealt,
    playerHits,
    blockedDmg,
    telegraphsFired,
  };
}

describe("Quantitative Invariants, AI Steering & Balance Harness", () => {
  it("preserves single-zone card invariant across 10,000 randomized combat actions", () => {
    const rng = createRng(20261228);
    let totalActions = 0;
    const targetActions = 10_000;

    for (const aspect of ASPECT_ORDER) {
      for (const loadout of LOADOUT_ORDER) {
        const def = getAspectLoadoutDef(aspect, loadout);
        const run = createRun({ seed: 1000 + totalActions, aspect, loadout });
        const arena = createArena({
          runSeed: 1000 + totalActions,
          act: 1,
          floorInAct: 1,
          nodeType: "combat",
          ascension: 0,
          hp: 9999,
          maxHp: 9999,
          maxFlux: 200,
          fluxRegen: 40,
          speed: 280,
          deck: run.deck,
          relics: run.relics,
          dailyModifierId: null,
        });
        const expectedCount = def.starterDeckIds.length;
        const expectedSet = new Set(collectAllCardUids(arena));

        const perBuild = Math.ceil(targetActions / 6);
        for (let i = 0; i < perBuild && totalActions < targetActions; i += 1) {
          // Keep enemies alive & player flush with Flux so draws/casts/cycles hammer zone shuffling
          if (arena.enemies.length > 0 && arena.enemies[0]) {
            arena.enemies[0].hp = Math.max(arena.enemies[0].hp, 5000);
          }
          arena.player.flux = 200;
          arena.player.cycleCooldown = 0;

          const roll = rng.next();
          if (roll < 0.55) {
            castCardSlot(arena, rng.int(0, Math.max(0, arena.hand.length - 1)), run.relics, rng);
          } else if (roll < 0.72) {
            cycleHand(arena, rng);
          } else if (roll < 0.86) {
            drawCards(arena, 2, rng);
          } else {
            stepArena(
              arena,
              {
                moveX: rng.range(-1, 1),
                moveY: rng.range(-1, 1),
                aimX: rng.range(100, ARENA_WIDTH - 100),
                aimY: rng.range(100, ARENA_HEIGHT - 100),
                dashPressed: false,
                castSlot: null,
                firePressed: false,
                cyclePressed: false,
              },
              1 / 60,
              run.relics,
            );
          }

          const allUids = collectAllCardUids(arena);
          expect(allUids.length).toBe(expectedCount);
          const seen = new Set(allUids);
          expect(seen.size).toBe(expectedCount);
          for (const uid of allUids) {
            expect(expectedSet.has(uid)).toBe(true);
          }
          expect(arena.hand.length).toBeLessThanOrEqual(HAND_SIZE);
          totalActions += 1;
        }
      }
    }

    expect(totalActions).toBe(targetActions);
  });

  it("Fisher-Yates shuffleInPlace passes chi-square uniformity test (24,000 trials, chi2 < 41.6)", () => {
    const rng = createRng(999111);
    const counts = new Map<string, number>();
    const trials = 24_000;
    for (let i = 0; i < trials; i += 1) {
      const arr = [0, 1, 2, 3];
      shuffleInPlace(arr, rng);
      const key = arr.join(",");
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    expect(counts.size).toBe(24);
    const expected = trials / 24;
    let chi2 = 0;
    for (const c of counts.values()) {
      chi2 += ((c - expected) * (c - expected)) / expected;
    }
    // Critical value for df=23 at p=0.01 is ~41.64
    expect(chi2).toBeLessThan(41.6);
  });

  it("passes 500-seed Act 1-3 map pacing acceptance checks with 0% reject rate", () => {
    for (let seed = 1; seed <= 500; seed += 1) {
      for (const act of [1, 2, 3]) {
        const map = generateActMap(seed * 37, act);
        const result = checkMapPacing(map);
        expect(result.ok, `seed=${seed} act=${act}: ${result.reason ?? ""}`).toBe(true);
      }
    }
  });

  it("keeps enemies moving around pillars without sticking or rapid AI state flicker across all arena layouts", () => {
    const archetypes = ["acolyte", "charger", "bulwark", "splitter", "conduit"] as const;
    for (const templateSeed of [0, 1, 2]) {
      const arena = createArena({
        runSeed: templateSeed,
        act: 1,
        floorInAct: 0,
        nodeType: "combat",
        ascension: 0,
        hp: 9999,
        maxHp: 9999,
        maxFlux: 100,
        fluxRegen: 20,
        speed: 240,
        deck: [],
        relics: [],
        dailyModifierId: null,
      });
      const rng = createRng(400 + templateSeed);
      arena.enemies = archetypes.map((id, idx) => {
        const e = spawnEnemy(arena, { archetypeId: id }, rng, idx, archetypes.length, {
          x: 200 + idx * 140,
          y: 160 + (idx % 2) * 320,
        });
        e.hp = 9999;
        e.maxHp = 9999;
        e.attackCooldown = 99; // Keep in move state to test obstacle steering cleanly
        return e;
      });

      const lastState = new Map<string, EnemyAiState>();
      const transitions = new Map<string, number>();
      const prevWindowPos = new Map<string, { x: number; y: number }>();
      let stuckChecks = 0;

      for (let tick = 0; tick < 60 * 12; tick += 1) {
        const angle = tick * 0.015;
        stepArena(
          arena,
          {
            moveX: Math.cos(angle),
            moveY: Math.sin(angle),
            aimX: arena.player.x + 100,
            aimY: arena.player.y,
            dashPressed: false,
            castSlot: null,
            firePressed: false,
          },
          1 / 60,
          [],
        );

        for (const e of arena.enemies) {
          const prevSt = lastState.get(e.id);
          if (prevSt && prevSt !== e.aiState) {
            transitions.set(e.id, (transitions.get(e.id) ?? 0) + 1);
          }
          lastState.set(e.id, e.aiState);
        }

        // Check net displacement across 2.5s windows (150 ticks)
        if (tick % 150 === 0) {
          for (const e of arena.enemies) {
            const p = prevWindowPos.get(e.id);
            if (p && e.aiState === "move" && e.statuses.stasis <= 0) {
              const moved = Math.hypot(e.x - p.x, e.y - p.y);
              expect(moved, `${e.archetypeId} stuck in ${arena.templateId}`).toBeGreaterThan(10);
              stuckChecks += 1;
            }
            prevWindowPos.set(e.id, { x: e.x, y: e.y });
          }
        }
      }
      expect(stuckChecks).toBeGreaterThan(0);
      for (const [, count] of transitions) {
        expect(count / 12).toBeLessThan(10);
      }
    }
  });

  it("tactical bot clears Act 1 Floor 1 across all 6 Aspect loadouts and beats idle baseline", () => {
    const seeds = [11, 22, 33, 44, 55, 66, 77, 88, 99, 110];
    for (const aspect of ASPECT_ORDER) {
      for (const loadout of LOADOUT_ORDER) {
        let wins = 0;
        let hpSum = 0;
        for (const s of seeds) {
          const res = simulateFight(aspect, loadout, 1, "combat", s, "tactical");
          if (res.cleared) {
            wins += 1;
            hpSum += res.hpLeft;
          }
        }
        expect(
          wins / seeds.length,
          `${aspect}:${loadout} winRate=${wins}/${seeds.length} avgHp=${Math.round(hpSum / Math.max(1, wins))}`,
        ).toBeGreaterThanOrEqual(0.8);
      }
    }

    // Tactical bot outperforms stationary no-dodge baseline on Act 1 Boss (hits, total dmg taken, speed)
    let tacHits = 0;
    let idleHits = 0;
    let tacDmgTaken = 0;
    let idleDmgTaken = 0;
    let tacSec = 0;
    let idleSec = 0;
    for (const s of [11, 22, 33, 44, 55]) {
      const tac = simulateFight("chronomancer", "standard", 1, "boss", s, "tactical");
      const idle = simulateFight("chronomancer", "standard", 1, "boss", s, "idle");
      tacHits += tac.playerHits;
      idleHits += idle.playerHits;
      tacDmgTaken += 100 - tac.hpLeft + tac.blockedDmg;
      idleDmgTaken += 100 - idle.hpLeft + idle.blockedDmg;
      tacSec += tac.elapsedSec;
      idleSec += idle.elapsedSec;
    }
    expect(tacHits).toBeLessThan(idleHits);
    expect(tacDmgTaken).toBeLessThan(idleDmgTaken);
    expect(tacSec).toBeLessThan(idleSec);
  });

  it("Act 1, Act 2, and Act 3 bespoke bosses reach Phase 3, last >4s, and are beatable with Act-scaled kits", () => {
    const act1 = simulateFight(
      "chronomancer",
      "standard",
      1,
      "boss",
      701,
      "tactical",
      ["hourglass_heart", "fractal_lens"],
      ["prism_lance", "stasis_snare"],
      110,
    );
    expect(act1.maxBossPhase, "Act 1 Archon should hit Phase 3").toBe(3);
    expect(act1.elapsedSec, "Act 1 Archon should not instant-melt").toBeGreaterThan(4);
    expect(act1.cleared, `Act 1 boss failed hpLeft=${act1.hpLeft} t=${act1.elapsedSec}`).toBe(true);

    const act2 = simulateFight(
      "pyroclast",
      "standard",
      2,
      "boss",
      702,
      "tactical",
      ["hourglass_heart", "diamond_clock", "ember_prism"],
      ["solar_beam", "fracture_wave", "ignition_nova", "bastion_pulse"],
      125,
    );
    expect(act2.maxBossPhase, "Act 2 Colossus should hit Phase 3").toBe(3);
    expect(act2.elapsedSec, "Act 2 Colossus should not instant-melt").toBeGreaterThan(4);
    expect(act2.cleared, `Act 2 boss failed hpLeft=${act2.hpLeft} t=${act2.elapsedSec}`).toBe(true);

    const act3 = simulateFight(
      "aegis",
      "standard",
      3,
      "boss",
      703,
      "tactical",
      ["hourglass_heart", "diamond_clock", "sovereign_crest", "aegis_loom"],
      ["shatter_lance", "prism_overdrive", "immortal_aegis", "mend_protocol", "kinetic_flurry"],
      140,
    );
    expect(act3.maxBossPhase, "Act 3 Singularity should hit Phase 3").toBe(3);
    expect(act3.elapsedSec, "Act 3 Singularity should not instant-melt").toBeGreaterThan(4);
    expect(act3.cleared, `Act 3 boss failed hpLeft=${act3.hpLeft} t=${act3.elapsedSec}`).toBe(true);
  });
});
