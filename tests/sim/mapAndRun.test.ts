import { describe, expect, it } from "vitest";
import { generateActMap, getSelectableNodeIds, validateActMap } from "../../src/sim/mapGen";
import {
  chooseCardReward,
  chooseEventOption,
  claimRelicReward,
  claimVaultRelic,
  createRun,
  forgePurgeCard,
  forgeRerollRelic,
  forgeUpgradeCard,
  proceedToMap,
  reorderRelic,
  selectMapNode,
  stepRun,
} from "../../src/sim/run";
import { ARENA_HEIGHT, ARENA_WIDTH, type InputState } from "../../src/sim/types";

function clearCurrentCombat(run: ReturnType<typeof createRun>): void {
  const arena = run.arena;
  if (!arena) throw new Error("Expected active arena");
  arena.enemies = [];
  arena.wave = arena.maxWaves - 1;
  arena.waveDelayTimer = 0;
  const idle: InputState = {
    moveX: 0,
    moveY: 0,
    aimX: ARENA_WIDTH / 2 + 100,
    aimY: ARENA_HEIGHT / 2,
    dashPressed: false,
    castSlot: null,
    firePressed: false,
  };
  stepRun(run, idle, 1 / 60);
}

describe("Map DAG Generator & Run State Machine", () => {
  it("generates valid, fully reachable 6-row Act DAGs across 25 seeds for all 3 Acts", () => {
    const digests = new Set<string>();
    for (let seed = 1000; seed < 1025; seed += 1) {
      for (const act of [1, 2, 3]) {
        const mapA = generateActMap(seed, act);
        const mapB = generateActMap(seed, act);
        expect(mapA).toEqual(mapB);
        expect(mapA.rows).toBe(6);
        expect(validateActMap(mapA)).toBe(true);
        const bossNodes = mapA.nodes.filter((n) => n.type === "boss");
        expect(bossNodes.length).toBe(1);
        expect(bossNodes[0]?.row).toBe(5);
        digests.add(JSON.stringify(mapA.nodes.map((n) => `${n.type}:${n.nextIds.join(",")}`)));
      }
    }
    expect(digests.size).toBeGreaterThan(60);
  });

  it("produces deterministic daily runs with daily modifier attached", () => {
    const r1 = createRun({ mode: "daily", dailyDate: "2026-12-28" });
    const r2 = createRun({ mode: "daily", dailyDate: "2026-12-28" });
    expect(r1.seed).toBe(r2.seed);
    expect(r1.dailyModifier).toEqual(r2.dailyModifier);
    expect(r1.map).toEqual(r2.map);
  });

  it("reorders relics cleanly for Balatro-style left-to-right cascades", () => {
    const run = createRun({ seed: 42, aspect: "chronomancer" });
    run.relics.push({
      uid: "extra_1",
      defId: "fractal_lens",
      rarity: "common",
      affixes: [],
      counter: 0,
    });
    const firstBefore = run.relics[0]?.uid;
    const secondBefore = run.relics[1]?.uid;
    expect(reorderRelic(run, 0, 1)).toBe(true);
    expect(run.relics[0]?.uid).toBe(secondBefore);
    expect(run.relics[1]?.uid).toBe(firstBefore);
    expect(reorderRelic(run, -1, 1)).toBe(false);
  });

  it("walks a full 3-Act run from Act 1 through Victory summary including rewards, forge, vault, and events", () => {
    const run = createRun({ seed: 7777, aspect: "chronomancer" });
    expect(run.screen).toBe("map");
    expect(run.act).toBe(1);

    let steps = 0;
    let sawForge = false;
    let sawVault = false;
    let sawEvent = false;
    let sawElite = false;

    while (run.screen !== "summary" && steps < 40) {
      steps += 1;
      expect(run.screen).toBe("map");
      const options = getSelectableNodeIds(run.map, run.currentNodeId, run.visitedNodeIds);
      expect(options.length).toBeGreaterThan(0);

      // Prefer non-combat nodes first to exercise all room types
      const preferred =
        options.find((id) => {
          const t = run.map.nodes.find((n) => n.id === id)?.type;
          return (
            (t === "forge" && !sawForge) ||
            (t === "vault" && !sawVault) ||
            (t === "event" && !sawEvent) ||
            (t === "elite" && !sawElite)
          );
        }) ?? options[0];
      if (!preferred) throw new Error("Expected at least one selectable node");

      expect(selectMapNode(run, preferred)).toBe(true);

      if (run.screen === "combat") {
        if (run.arena?.nodeType === "elite") sawElite = true;
        clearCurrentCombat(run);
        expect(run.screen).toBe("reward");
        expect(run.reward).not.toBeNull();
        if (run.reward?.cards[0]) {
          expect(chooseCardReward(run, run.reward.cards[0].uid)).toBe(true);
        }
        if (run.reward && !run.reward.relicClaimed && run.reward.relics[0]) {
          expect(claimRelicReward(run, run.reward.relics[0].uid)).toBe(true);
        }
        expect(proceedToMap(run)).toBe(true);
      } else if (run.screen === "forge") {
        sawForge = true;
        const firstCard = run.deck.find((c) => !c.upgraded);
        if (firstCard) expect(forgeUpgradeCard(run, firstCard.uid)).toBe(true);
        const tailCard = run.deck[run.deck.length - 1];
        if (run.deck.length > 5 && tailCard) {
          expect(forgePurgeCard(run, tailCard.uid)).toBe(true);
        }
        expect(proceedToMap(run)).toBe(true);
      } else if (run.screen === "vault") {
        sawVault = true;
        const offered = run.vaultRelics[0];
        if (!offered) throw new Error("Expected vault relic offer");
        expect(claimVaultRelic(run, offered.uid)).toBe(true);
      } else if (run.screen === "event") {
        sawEvent = true;
        const validChoice = run.currentEvent?.choices.find(
          (c) =>
            (c.requiresGold === undefined || run.gold >= c.requiresGold) &&
            (c.requiresMinHp === undefined || run.hp >= c.requiresMinHp),
        );
        if (!validChoice) throw new Error("Expected valid event choice");
        expect(chooseEventOption(run, validChoice.id)).toBe(true);
      }
    }

    expect(run.screen).toBe("summary");
    expect(run.won).toBe(true);
    expect(run.act).toBe(3);
    expect(run.bossesSlain).toBe(0); // cleared synthetically without enemy kill events
    expect(run.summary).not.toBeNull();
    expect(run.summary?.chronodustEarned).toBeGreaterThanOrEqual(90);
    expect(run.summary?.score).toBeGreaterThan(1500);
  });

  it("supports rerolling a relic at a Forge", () => {
    const run = createRun({ seed: 99, aspect: "pyroclast" });
    run.screen = "forge";
    run.forgeActionsLeft = 2;
    const oldUid = run.relics[0]?.uid;
    if (!oldUid) throw new Error("Expected starter relic");
    expect(forgeRerollRelic(run, oldUid)).toBe(true);
    expect(run.forgeActionsLeft).toBe(1);
    expect(run.relics[0]?.uid).not.toBe(oldUid);
  });
});
