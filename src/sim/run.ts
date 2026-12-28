import { createArena, stepArena } from "./arena";
import { getAscensionModifiers } from "./content/ascension";
import { getAspectDef, getAspectLoadoutDef, getUpgradeDef } from "./content/aspects";
import { getCardDef, getCardsByRarity, rollCardRewardIds } from "./content/cards";
import { pickRandomEvent } from "./content/events";
import { createRelicInstance, rollRelicDefId, rollRelicRarity } from "./content/relics";
import { generateAllActMaps, getNodeById, getSelectableNodeIds } from "./mapGen";
import { computeRelicAffixTotals } from "./relicEngine";
import { type SeededRng, createRng, deriveSeed, getDailySeed, hashSeed, pickOne } from "./rng";
import { notifyTutorialRelicReorder, stepTutorialRun } from "./tutorial";
import type {
  AspectId,
  AspectLoadoutId,
  CardInstance,
  DailyModifier,
  InputState,
  MapNodeType,
  RelicInstance,
  RewardOffer,
  RunState,
  RunSummary,
  SanctumSave,
} from "./types";

export interface CreateRunOptions {
  seed?: number | string;
  mode?: "standard" | "daily";
  dailyDate?: string;
  aspect?: AspectId;
  loadout?: AspectLoadoutId;
  ascension?: number;
  save?: SanctumSave;
  startTimeMs?: number;
}

function nextCardUid(run: RunState): string {
  run.nextCardUid += 1;
  return `c_${run.nextCardUid}`;
}

function nextRelicUid(run: RunState): string {
  run.nextRelicUid += 1;
  return `r_${run.nextRelicUid}`;
}

function syncAffixStats(
  run: RunState,
  previousTotals: ReturnType<typeof computeRelicAffixTotals>,
): void {
  const nextTotals = computeRelicAffixTotals(run.relics);
  const hpDiff = nextTotals.maxHp - previousTotals.maxHp;
  if (hpDiff !== 0) {
    run.maxHp = Math.max(10, run.maxHp + hpDiff);
    if (hpDiff > 0) {
      run.hp = Math.min(run.maxHp, run.hp + hpDiff);
    } else {
      run.hp = Math.min(run.maxHp, run.hp);
    }
  }
  const fluxDiff = nextTotals.maxFlux - previousTotals.maxFlux;
  if (fluxDiff !== 0) {
    run.maxFlux = Math.max(30, run.maxFlux + fluxDiff);
  }
}

function addRelicToRun(run: RunState, relic: RelicInstance): void {
  const prevTotals = computeRelicAffixTotals(run.relics);
  run.relics.push(relic);
  syncAffixStats(run, prevTotals);
}

/**
 * Initialize a brand new deterministic run from a seed (or today's daily seed).
 */
export function createRun(options: CreateRunOptions = {}): RunState {
  const mode = options.mode ?? "standard";
  let seed: number;
  let dailyModifier: DailyModifier | null = null;
  let dailyDate: string | null = null;

  if (mode === "daily") {
    dailyModifier = getDailySeed(options.dailyDate);
    seed = dailyModifier.seed;
    dailyDate = dailyModifier.date;
  } else if (typeof options.seed === "string") {
    seed = hashSeed(options.seed);
  } else if (typeof options.seed === "number") {
    seed = options.seed >>> 0;
  } else {
    seed = hashSeed(`RUN_${options.startTimeMs ?? 1337}`);
  }

  const aspect: AspectId = options.aspect ?? options.save?.selectedAspect ?? "chronomancer";
  const loadout: AspectLoadoutId =
    options.loadout ?? options.save?.selectedLoadouts?.[aspect] ?? "standard";
  const loadoutDef = getAspectLoadoutDef(aspect, loadout);
  const ascension = Math.max(
    0,
    Math.min(10, options.ascension ?? options.save?.selectedAscension ?? 0),
  );
  const aspectDef = getAspectDef(aspect);
  const upgrades = options.save?.upgrades;

  const vitalityBonus = (upgrades?.vitality ?? 0) * getUpgradeDef("vitality").valuePerLevel;
  const fluxBonus = (upgrades?.flux_well ?? 0) * getUpgradeDef("flux_well").valuePerLevel;
  const dmgBonusPct = (upgrades?.prism_edge ?? 0) * getUpgradeDef("prism_edge").valuePerLevel;
  const speedBonus = (upgrades?.swift_step ?? 0) * getUpgradeDef("swift_step").valuePerLevel;
  const goldBonusPct = (upgrades?.fortune ?? 0) * getUpgradeDef("fortune").valuePerLevel;
  const dustBonusPct =
    (upgrades?.chronodust_gain ?? 0) * getUpgradeDef("chronodust_gain").valuePerLevel;

  const baseMaxHp = Math.round(
    (aspectDef.starterHp + vitalityBonus) *
      (dailyModifier?.modifierId === "glass_prism" ? 0.85 : 1.0),
  );

  const mapsByAct = generateAllActMaps(seed, dailyModifier?.modifierId ?? null);
  const outerRng = createRng(deriveSeed(seed, "outer_loop"));

  const run: RunState = {
    seed,
    mode,
    dailyDate,
    dailyModifier,
    aspect,
    loadout,
    ascension,
    act: 1,
    floor: 0,
    maxActs: 3,
    screen: "map",
    map: mapsByAct[0] as NonNullable<(typeof mapsByAct)[number]>,
    mapsByAct,
    visitedNodeIds: [],
    currentNodeId: null,
    hp: baseMaxHp,
    maxHp: baseMaxHp,
    maxFlux: aspectDef.starterMaxFlux + fluxBonus,
    fluxRegen: aspectDef.starterFluxRegen + (upgrades?.flux_well ?? 0) * 1.5,
    speed: aspectDef.starterSpeed + speedBonus,
    gold: 50,
    deck: [],
    relics: [],
    arena: null,
    reward: null,
    currentEvent: null,
    vaultRelics: [],
    forgeActionsLeft: 0,
    score: 0,
    startTimeMs: options.startTimeMs ?? 0,
    durationMs: 0,
    won: false,
    enemiesSlain: 0,
    elitesSlain: 0,
    bossesSlain: 0,
    maxCombo: 0,
    maxHit: 0,
    reactionsTriggered: 0,
    pendingEvents: [],
    lastEventResult: null,
    causeOfEnd: "",
    rngState: outerRng.getState(),
    nextCardUid: 0,
    nextRelicUid: 0,
    metaDamageBonusPct: dmgBonusPct,
    metaGoldBonusPct: goldBonusPct,
    metaDustBonusPct: dustBonusPct,
    summary: null,
  };

  // Build starter deck from selected Aspect loadout
  for (const defId of loadoutDef.starterDeckIds) {
    run.deck.push({
      uid: nextCardUid(run),
      defId,
      upgraded: false,
    });
  }

  // Add Aspect loadout starter relic
  addRelicToRun(run, createRelicInstance(nextRelicUid(run), loadoutDef.starterRelicId, outerRng));

  run.rngState = outerRng.getState();
  return run;
}

function buildRewardOffer(run: RunState, sourceType: MapNodeType, rng: SeededRng): RewardOffer {
  const affixTotals = computeRelicAffixTotals(run.relics);
  const ascMods = getAscensionModifiers(run.ascension);
  const goldMult = (1 + affixTotals.goldBonus + run.metaGoldBonusPct / 100) * ascMods.goldMult;

  const baseGold =
    sourceType === "boss"
      ? 95 + run.act * 25
      : sourceType === "elite"
        ? 55 + run.act * 15
        : 28 + run.act * 10;
  const gildedBonus =
    sourceType === "elite" && run.dailyModifier?.modifierId === "gilded_vault" ? 35 : 0;
  const gold = Math.round(baseGold * goldMult) + gildedBonus;

  const cardIds = rollCardRewardIds(
    rng,
    run.act,
    3,
    sourceType === "elite" || sourceType === "boss",
  );
  const cards: CardInstance[] = cardIds.map((defId) => ({
    uid: nextCardUid(run),
    defId,
    upgraded: false,
  }));

  const relics: RelicInstance[] = [];
  if (sourceType === "elite" || sourceType === "boss") {
    const rarity = rollRelicRarity(rng, run.act, sourceType === "boss");
    const defId = rollRelicDefId(
      rng,
      rarity,
      run.relics.map((r) => r.defId),
    );
    relics.push(createRelicInstance(nextRelicUid(run), defId, rng, rarity));
  }

  return {
    gold,
    cards,
    relics,
    cardClaimed: false,
    relicClaimed: relics.length === 0,
    sourceType,
  };
}

/**
 * Select a reachable node on the current Act map and enter it.
 */
export function selectMapNode(run: RunState, nodeId: string): boolean {
  if (run.screen !== "map") return false;
  const selectable = getSelectableNodeIds(run.map, run.currentNodeId, run.visitedNodeIds);
  if (!selectable.includes(nodeId)) return false;

  const node = getNodeById(run.map, nodeId);
  if (!node) return false;

  run.currentNodeId = nodeId;
  run.visitedNodeIds.push(nodeId);
  run.floor = (run.act - 1) * run.map.rows + node.row + 1;
  run.lastEventResult = null;
  run.reward = null;

  const rng = createRng(run.rngState);
  const ascMods = getAscensionModifiers(run.ascension);

  switch (node.type) {
    case "combat":
    case "elite":
    case "boss": {
      run.arena = createArena({
        runSeed: run.seed,
        act: run.act,
        floorInAct: node.row,
        nodeType: node.type,
        ascension: run.ascension,
        hp: run.hp,
        maxHp: run.maxHp,
        maxFlux: run.maxFlux,
        fluxRegen: run.fluxRegen,
        speed: run.speed,
        deck: run.deck,
        relics: run.relics,
        dailyModifierId: run.dailyModifier?.modifierId ?? null,
        metaDamageBonusPct: run.metaDamageBonusPct,
      });
      run.screen = "combat";
      break;
    }
    case "forge": {
      run.forgeActionsLeft = ascMods.forgeActions;
      run.hp = Math.min(run.maxHp, run.hp + Math.round(run.maxHp * ascMods.forgeHealPct));
      run.screen = "forge";
      node.completed = true;
      break;
    }
    case "vault": {
      const offers: RelicInstance[] = [];
      const exclude = run.relics.map((r) => r.defId);
      for (let i = 0; i < 3; i += 1) {
        const rarityBoostAct =
          run.dailyModifier?.modifierId === "gilded_vault" ? run.act + 3 : run.act;
        const rarity = rollRelicRarity(rng, rarityBoostAct, true);
        const defId = rollRelicDefId(rng, rarity, exclude);
        exclude.push(defId);
        offers.push(createRelicInstance(nextRelicUid(run), defId, rng, rarity));
      }
      run.vaultRelics = offers;
      run.screen = "vault";
      node.completed = true;
      break;
    }
    case "event": {
      const ev = pickRandomEvent(rng, run.pendingEvents);
      run.currentEvent = ev;
      run.pendingEvents.push(ev.id);
      run.screen = "event";
      node.completed = true;
      break;
    }
  }

  run.rngState = rng.getState();
  return true;
}

/**
 * Step the run simulation. When inside combat, advances the arena and handles
 * clear/defeat transitions cleanly.
 */
export function stepRun(run: RunState, input: InputState, realDt: number): void {
  if (run.mode === "tutorial") {
    stepTutorialRun(run, input, realDt);
    return;
  }
  if (run.screen !== "combat" || !run.arena) return;

  run.durationMs += Math.round(Math.max(0, Math.min(0.05, realDt)) * 1000);
  stepArena(run.arena, input, realDt, run.relics);

  // Sync player HP & combat stats back to outer run state
  run.hp = run.arena.player.hp;
  run.reactionsTriggered = Math.max(run.reactionsTriggered, run.arena.reactionsTriggered);
  if (run.arena.maxComboInArena > run.maxCombo) run.maxCombo = run.arena.maxComboInArena;
  if (run.arena.maxHitInArena > run.maxHit) run.maxHit = run.arena.maxHitInArena;

  if (run.arena.failed) {
    run.enemiesSlain += run.arena.killsInArena;
    run.elitesSlain += run.arena.elitesKilledInArena;
    run.bossesSlain += run.arena.bossesKilledInArena;
    run.won = false;
    run.causeOfEnd = `Fell on Act ${run.act}, Floor ${run.floor}`;
    run.screen = "summary";
    run.summary = computeRunSummary(run);
    return;
  }

  if (run.arena.cleared) {
    run.enemiesSlain += run.arena.killsInArena;
    run.elitesSlain += run.arena.elitesKilledInArena;
    run.bossesSlain += run.arena.bossesKilledInArena;

    const currentNode = run.currentNodeId ? getNodeById(run.map, run.currentNodeId) : undefined;
    if (currentNode) currentNode.completed = true;

    const sourceType: MapNodeType = run.arena.nodeType;
    run.score +=
      (sourceType === "boss" ? 900 : sourceType === "elite" ? 350 : 150) * run.act +
      run.arena.player.grazedCount * 15;

    const rng = createRng(run.rngState);
    const reward = buildRewardOffer(run, sourceType, rng);
    run.gold += reward.gold;
    run.reward = reward;
    run.rngState = rng.getState();

    // Post-combat vitality restore (reduced at Ascension 3+)
    const ascMods = getAscensionModifiers(run.ascension);
    if (sourceType === "boss") {
      run.hp = Math.min(run.maxHp, run.hp + Math.round(run.maxHp * ascMods.bossHealPct));
    } else {
      run.hp = Math.min(run.maxHp, run.hp + ascMods.combatHeal);
    }

    run.screen = "reward";
  }
}

export function chooseCardReward(run: RunState, cardUid: string): boolean {
  if (run.screen !== "reward" || !run.reward || run.reward.cardClaimed) return false;
  const card = run.reward.cards.find((c) => c.uid === cardUid);
  if (!card) return false;
  run.deck.push(card);
  run.reward.cardClaimed = true;
  return true;
}

export function claimRelicReward(run: RunState, relicUid: string): boolean {
  if (run.screen !== "reward" || !run.reward || run.reward.relicClaimed) return false;
  const relic = run.reward.relics.find((r) => r.uid === relicUid);
  if (!relic) return false;
  addRelicToRun(run, relic);
  run.reward.relicClaimed = true;
  return true;
}

export function skipReward(run: RunState): boolean {
  if (run.screen !== "reward" || !run.reward) return false;
  run.reward.cardClaimed = true;
  run.reward.relicClaimed = true;
  return proceedToMap(run);
}

/**
 * Leave reward/forge/vault/event screens and return to map (or advance Act / Victory).
 */
export function proceedToMap(run: RunState): boolean {
  const wasBossReward = run.reward?.sourceType === "boss";
  run.arena = null;
  run.reward = null;
  run.currentEvent = null;
  run.vaultRelics = [];

  if (wasBossReward) {
    if (run.act >= run.maxActs) {
      run.won = true;
      run.score += 1500 + run.ascension * 400 + run.hp * 8;
      run.causeOfEnd = "Shattered the Singularity Prime";
      run.screen = "summary";
      run.summary = computeRunSummary(run);
      return true;
    }
    // Advance to the next Act
    run.act += 1;
    run.map = run.mapsByAct[run.act - 1] as NonNullable<(typeof run.mapsByAct)[number]>;
    run.currentNodeId = null;
  }

  run.screen = "map";
  return true;
}

export function forgeUpgradeCard(run: RunState, cardUid: string): boolean {
  if (run.screen !== "forge" || run.forgeActionsLeft <= 0) return false;
  const card = run.deck.find((c) => c.uid === cardUid);
  if (!card || card.upgraded) return false;
  card.upgraded = true;
  run.forgeActionsLeft -= 1;
  return true;
}

export function forgePurgeCard(run: RunState, cardUid: string): boolean {
  if (run.screen !== "forge" || run.forgeActionsLeft <= 0) return false;
  if (run.deck.length <= 4) return false; // Never leave player unable to fill hand
  const idx = run.deck.findIndex((c) => c.uid === cardUid);
  if (idx < 0) return false;
  run.deck.splice(idx, 1);
  run.forgeActionsLeft -= 1;
  return true;
}

export function forgeRerollRelic(run: RunState, relicUid: string): boolean {
  if (run.screen !== "forge" || run.forgeActionsLeft <= 0) return false;
  const idx = run.relics.findIndex((r) => r.uid === relicUid);
  if (idx < 0) return false;
  const prevTotals = computeRelicAffixTotals(run.relics);
  const old = run.relics[idx] as RelicInstance;
  const rng = createRng(run.rngState);
  const newDefId = rollRelicDefId(
    rng,
    old.rarity,
    run.relics.map((r) => r.defId),
  );
  const rerolled = createRelicInstance(nextRelicUid(run), newDefId, rng, old.rarity);
  run.relics[idx] = rerolled;
  run.rngState = rng.getState();
  run.forgeActionsLeft -= 1;
  syncAffixStats(run, prevTotals);
  return true;
}

export function claimVaultRelic(run: RunState, relicUid: string): boolean {
  if (run.screen !== "vault") return false;
  const relic = run.vaultRelics.find((r) => r.uid === relicUid);
  if (!relic) return false;
  addRelicToRun(run, relic);
  return proceedToMap(run);
}

export function chooseEventOption(run: RunState, choiceId: string): boolean {
  if (run.screen !== "event" || !run.currentEvent) return false;
  const choice = run.currentEvent.choices.find((c) => c.id === choiceId);
  if (!choice) return false;
  if (choice.requiresGold !== undefined && run.gold < choice.requiresGold) return false;
  if (choice.requiresMinHp !== undefined && run.hp < choice.requiresMinHp) return false;

  const eff = choice.effect;
  const rng = createRng(run.rngState);
  const notes: string[] = [];

  if (eff.maxHpDelta) {
    run.maxHp = Math.max(10, run.maxHp + eff.maxHpDelta);
    run.hp = Math.min(run.maxHp, run.hp);
    notes.push(`${eff.maxHpDelta > 0 ? "+" : ""}${eff.maxHpDelta} Max HP`);
  }
  if (eff.hpDelta) {
    run.hp = Math.max(1, Math.min(run.maxHp, run.hp + eff.hpDelta));
    notes.push(`${eff.hpDelta > 0 ? "+" : ""}${eff.hpDelta} HP`);
  }
  if (eff.healPercent) {
    const heal = Math.round(run.maxHp * eff.healPercent);
    run.hp = Math.min(run.maxHp, run.hp + heal);
    notes.push(`Healed ${heal} HP`);
  }
  if (eff.goldDelta) {
    run.gold = Math.max(0, run.gold + eff.goldDelta);
    notes.push(`${eff.goldDelta > 0 ? "+" : ""}${eff.goldDelta} Gold`);
  }
  if (eff.maxFluxDelta) {
    run.maxFlux += eff.maxFluxDelta;
    notes.push(`+${eff.maxFluxDelta} Max Flux`);
  }
  if (eff.addRelicRarity) {
    const defId = rollRelicDefId(
      rng,
      eff.addRelicRarity,
      run.relics.map((r) => r.defId),
    );
    addRelicToRun(run, createRelicInstance(nextRelicUid(run), defId, rng, eff.addRelicRarity));
    notes.push(`Claimed ${eff.addRelicRarity} Relic`);
  }
  if (eff.addCardRarity) {
    const pool = getCardsByRarity(eff.addCardRarity);
    if (pool.length > 0) {
      const def = pickOne(pool, rng);
      run.deck.push({ uid: nextCardUid(run), defId: def.id, upgraded: false });
      notes.push(`Added ${def.name}`);
    }
  }
  if (eff.upgradeRandomCard) {
    const unupgraded = run.deck.filter((c) => !c.upgraded);
    if (unupgraded.length > 0) {
      const target = pickOne(unupgraded, rng);
      target.upgraded = true;
      notes.push(`Upgraded ${getCardDef(target.defId).name}+`);
    }
  }
  if (eff.purgeRandomCard && run.deck.length > 4) {
    const unupgraded = run.deck.filter((c) => !c.upgraded);
    const pool = unupgraded.length > 0 ? unupgraded : run.deck;
    const victim = pickOne(pool, rng);
    const idx = run.deck.findIndex((c) => c.uid === victim.uid);
    if (idx >= 0) {
      run.deck.splice(idx, 1);
      notes.push(`Purged ${getCardDef(victim.defId).name}`);
    }
  }
  if (eff.gambleWinChance !== undefined) {
    if (rng.next() < eff.gambleWinChance) {
      if (eff.gambleWinGold) {
        run.gold += eff.gambleWinGold;
        notes.push(`WON +${eff.gambleWinGold} Gold`);
      }
      if (eff.gambleWinRelic) {
        const defId = rollRelicDefId(
          rng,
          eff.gambleWinRelic,
          run.relics.map((r) => r.defId),
        );
        addRelicToRun(run, createRelicInstance(nextRelicUid(run), defId, rng, eff.gambleWinRelic));
        notes.push(`WON ${eff.gambleWinRelic} Relic`);
      }
    } else if (eff.gambleLoseHp) {
      run.hp = Math.max(1, run.hp - eff.gambleLoseHp);
      notes.push(`LOST -${eff.gambleLoseHp} HP`);
    }
  }

  run.rngState = rng.getState();
  run.lastEventResult = notes.length > 0 ? notes.join(" · ") : "Nothing happened.";
  proceedToMap(run);
  return true;
}

/**
 * Reorder a Prism Relic in the rack (critical for Balatro-style left-to-right cascades).
 */
export function reorderRelic(run: RunState, fromIndex: number, toIndex: number): boolean {
  if (
    fromIndex < 0 ||
    fromIndex >= run.relics.length ||
    toIndex < 0 ||
    toIndex >= run.relics.length ||
    fromIndex === toIndex
  ) {
    return false;
  }
  const [moved] = run.relics.splice(fromIndex, 1);
  if (!moved) return false;
  run.relics.splice(toIndex, 0, moved);
  notifyTutorialRelicReorder(run);
  return true;
}

export function awardChronodust(run: RunState): number {
  const base =
    run.enemiesSlain * 4 +
    run.elitesSlain * 18 +
    run.bossesSlain * 45 +
    (run.won ? 90 : 0) +
    run.ascension * (run.won ? 25 : 6) +
    Math.floor(run.score / 120);
  const mult = 1 + run.metaDustBonusPct / 100;
  return Math.max(10, Math.round(base * mult));
}

export function computeRunSummary(run: RunState): RunSummary {
  const finalScore = Math.max(
    run.score,
    run.enemiesSlain * 40 +
      run.elitesSlain * 150 +
      run.bossesSlain * 600 +
      run.maxCombo * 25 +
      run.maxHit * 3 +
      (run.won ? 1500 : 0),
  );
  run.score = finalScore;
  const chronodustEarned = awardChronodust(run);
  return {
    seed: run.seed,
    mode: run.mode === "daily" ? "daily" : "standard",
    dailyDate: run.dailyDate,
    aspect: run.aspect,
    ascension: run.ascension,
    won: run.won,
    actReached: run.act,
    floorReached: run.floor,
    score: finalScore,
    chronodustEarned,
    enemiesSlain: run.enemiesSlain,
    elitesSlain: run.elitesSlain,
    bossesSlain: run.bossesSlain,
    maxCombo: run.maxCombo,
    maxHit: run.maxHit,
    durationMs: run.durationMs,
    deckSize: run.deck.length,
    relicCount: run.relics.length,
    causeOfEnd: run.causeOfEnd || (run.won ? "Victory" : "Defeated"),
  };
}
