import { getRelicDef } from "./content/relics";
import type { SeededRng } from "./rng";
import type {
  CardDef,
  CascadeStep,
  DamageBreakdown,
  PlayerState,
  RelicAffixStat,
  RelicInstance,
} from "./types";

export interface RelicAffixTotals {
  maxHp: number;
  fluxRegen: number;
  maxFlux: number;
  speed: number;
  critChance: number;
  critDamage: number;
  aegisOnCast: number;
  flatDamage: number;
  multBonus: number;
  grazeFlux: number;
  dashCooldownReduction: number;
  goldBonus: number;
}

export function createEmptyAffixTotals(): RelicAffixTotals {
  return {
    maxHp: 0,
    fluxRegen: 0,
    maxFlux: 0,
    speed: 0,
    critChance: 0,
    critDamage: 0,
    aegisOnCast: 0,
    flatDamage: 0,
    multBonus: 0,
    grazeFlux: 0,
    dashCooldownReduction: 0,
    goldBonus: 0,
  };
}

/**
 * Sum all Diablo-style affix modifiers across the equipped Prism Relic rack.
 * Always recomputed from source relics to prevent drift on reorder/reroll.
 */
export function computeRelicAffixTotals(relics: readonly RelicInstance[]): RelicAffixTotals {
  const totals = createEmptyAffixTotals();
  for (const relic of relics) {
    for (const affix of relic.affixes) {
      const stat: RelicAffixStat = affix.stat;
      totals[stat] += affix.value;
    }
  }
  // Cap dash cooldown reduction so player never reaches 0ms infinite dash
  totals.dashCooldownReduction = Math.min(0.6, totals.dashCooldownReduction);
  totals.critChance = Math.min(0.85, totals.critChance);
  return totals;
}

export interface CascadeContext {
  comboCount: number;
  playerHpRatio: number;
  playerAegis?: number;
  metaDamageBonusPct?: number;
  dailyDamageMult?: number;
  doubleRelicMult?: boolean;
  skipCritRoll?: boolean;
}

/**
 * Strictly left-to-right Prism Relic cascade evaluator (Balatro-style).
 * Relic slot order matters: placing +Mult BEFORE ×Mult multiplies the added mult,
 * while placing ×Mult BEFORE +Mult adds AFTER the multiplication.
 */
export function evaluateDamageCascade(
  cardDef: CardDef,
  baseCardDamage: number,
  relics: readonly RelicInstance[],
  ctx: CascadeContext,
  rng?: SeededRng,
): DamageBreakdown {
  const affixTotals = computeRelicAffixTotals(relics);
  const steps: CascadeStep[] = [];

  let runningBase = Math.max(0, baseCardDamage);
  let runningMult = 1.0;

  if (runningBase > 0 && affixTotals.flatDamage > 0) {
    runningBase += affixTotals.flatDamage;
    steps.push({
      relicUid: "affix_base",
      relicName: "Relic Affixes",
      icon: "◇",
      kind: "base",
      valueText: `+${affixTotals.flatDamage}`,
      runningBase,
      runningMult,
    });
  }

  if (runningBase > 0 && affixTotals.multBonus > 0) {
    runningMult += affixTotals.multBonus;
    steps.push({
      relicUid: "affix_mult",
      relicName: "Relic Affixes",
      icon: "◎",
      kind: "addMult",
      valueText: `+${affixTotals.multBonus.toFixed(2)}`,
      runningBase,
      runningMult: round2(runningMult),
    });
  }

  if (runningBase > 0 && ctx.metaDamageBonusPct && ctx.metaDamageBonusPct > 0) {
    const bonus = ctx.metaDamageBonusPct / 100;
    runningMult += bonus;
    steps.push({
      relicUid: "sanctum_edge",
      relicName: "Prism Edge",
      icon: "◆",
      kind: "addMult",
      valueText: `+${bonus.toFixed(2)}`,
      runningBase,
      runningMult: round2(runningMult),
    });
  }

  // Evaluate each equipped relic strictly LEFT -> RIGHT
  for (const relic of relics) {
    if (runningBase <= 0) break;
    const def = getRelicDef(relic.defId);

    if (def.elementFilter && def.elementFilter !== cardDef.element) continue;
    if (def.tagFilter && !cardDef.tags.includes(def.tagFilter)) continue;

    if (def.trigger === "base") {
      let addBase = def.baseValue;
      if (def.id === "pendulum_weight") {
        addBase = def.baseValue * relic.counter;
      } else if (def.id === "vault_magnet" && (ctx.playerAegis ?? 0) <= 0) {
        continue;
      }
      if (addBase <= 0) continue;
      runningBase += addBase;
      steps.push({
        relicUid: relic.uid,
        relicName: def.name,
        icon: def.icon,
        kind: "base",
        valueText: `+${Math.round(addBase)}`,
        runningBase: round2(runningBase),
        runningMult: round2(runningMult),
      });
    } else if (def.trigger === "addMult") {
      let addMult = def.baseValue;
      if (def.id === "echo_dial") {
        addMult = Math.min(1.5, def.baseValue * Math.max(0, ctx.comboCount));
      }
      if (ctx.doubleRelicMult) {
        addMult *= 2;
      }
      if (addMult <= 0) continue;
      runningMult += addMult;
      steps.push({
        relicUid: relic.uid,
        relicName: def.name,
        icon: def.icon,
        kind: "addMult",
        valueText: `+${addMult.toFixed(2)}`,
        runningBase: round2(runningBase),
        runningMult: round2(runningMult),
      });
    } else if (def.trigger === "xMult") {
      let factor = def.baseValue;
      if (def.id === "sovereign_crest" && ctx.playerHpRatio <= 0.5) {
        continue;
      }
      if (def.id === "tempo_metronome" && relic.counter !== 2) {
        continue;
      }
      if (def.id === "reaper_prism") {
        factor = def.baseValue + relic.counter * 0.1;
      }
      if (ctx.doubleRelicMult && factor > 1) {
        factor = 1 + (factor - 1) * 2;
      }
      if (factor <= 1) continue;
      runningMult *= factor;
      steps.push({
        relicUid: relic.uid,
        relicName: def.name,
        icon: def.icon,
        kind: "xMult",
        valueText: `×${factor.toFixed(2)}`,
        runningBase: round2(runningBase),
        runningMult: round2(runningMult),
      });
    }
  }

  // Daily modifier glass-cannon scaling
  if (runningBase > 0 && ctx.dailyDamageMult && ctx.dailyDamageMult !== 1) {
    runningMult *= ctx.dailyDamageMult;
    steps.push({
      relicUid: "daily_mod",
      relicName: "Daily Mod",
      icon: "✹",
      kind: "xMult",
      valueText: `×${ctx.dailyDamageMult.toFixed(2)}`,
      runningBase: round2(runningBase),
      runningMult: round2(runningMult),
    });
  }

  // Crit check
  let isCrit = false;
  if (runningBase > 0 && !ctx.skipCritRoll && rng) {
    const critChance = 0.08 + affixTotals.critChance;
    if (rng.next() < critChance) {
      isCrit = true;
      const critMult = 1.5 + affixTotals.critDamage;
      runningMult *= critMult;
      steps.push({
        relicUid: "crit",
        relicName: "Critical Prism",
        icon: "✦",
        kind: "bonus",
        valueText: `×${critMult.toFixed(2)}`,
        runningBase: round2(runningBase),
        runningMult: round2(runningMult),
      });
    }
  }

  const total = runningBase <= 0 ? 0 : Math.max(1, Math.round(runningBase * runningMult));

  return {
    base: round2(runningBase),
    mult: round2(runningMult),
    total,
    crit: isCrit,
    element: cardDef.element,
    steps,
  };
}

export interface RelicEventOutcome {
  fluxGained: number;
  aegisGained: number;
  hpGained: number;
  triggeredNames: string[];
}

/**
 * Trigger reactive Prism Relic effects (onGraze, onDash, onKill, onCast)
 * and advance stateful relic counters deterministically.
 */
export function triggerRelicEvent(
  eventType: "onGraze" | "onDash" | "onKill" | "onCast" | "onReaction",
  relics: RelicInstance[],
  player: PlayerState,
): RelicEventOutcome {
  const outcome: RelicEventOutcome = {
    fluxGained: 0,
    aegisGained: 0,
    hpGained: 0,
    triggeredNames: [],
  };

  for (const relic of relics) {
    const def = getRelicDef(relic.defId);

    if (eventType === "onDash" && def.id === "pendulum_weight") {
      const cap = def.maxCounter ?? 6;
      if (relic.counter < cap) {
        relic.counter += 1;
        outcome.triggeredNames.push(def.name);
      }
    }

    if (eventType === "onKill" && def.id === "reaper_prism") {
      const cap = def.maxCounter ?? 5;
      if (relic.counter < cap) {
        relic.counter += 1;
        outcome.triggeredNames.push(def.name);
      }
    }

    if (eventType === "onCast" && def.id === "tempo_metronome") {
      const cap = def.maxCounter ?? 3;
      relic.counter = (relic.counter + 1) % cap;
      if (relic.counter === 2) {
        outcome.triggeredNames.push(def.name);
      }
    }

    if (def.trigger !== eventType) continue;

    if (eventType === "onGraze" && def.id === "slipstream_ring") {
      outcome.fluxGained += def.baseValue;
      outcome.aegisGained += 4;
      outcome.triggeredNames.push(def.name);
    } else if (eventType === "onDash" && def.id === "phase_greaves") {
      outcome.aegisGained += def.baseValue;
      outcome.fluxGained += 6;
      outcome.triggeredNames.push(def.name);
    } else if (eventType === "onKill" && def.id === "soul_siphon") {
      outcome.hpGained += def.baseValue;
      outcome.fluxGained += 8;
      outcome.triggeredNames.push(def.name);
    } else if (eventType === "onCast" && def.id === "flux_capacitor") {
      relic.counter += 1;
      const cap = def.maxCounter ?? 4;
      if (relic.counter >= cap) {
        relic.counter = 0;
        outcome.fluxGained += def.baseValue;
        outcome.triggeredNames.push(def.name);
      }
    } else if (eventType === "onCast" && def.id === "aegis_loom") {
      outcome.aegisGained += def.baseValue;
      outcome.triggeredNames.push(def.name);
    } else if (eventType === "onReaction" && def.id === "resonance_core") {
      outcome.fluxGained += def.baseValue;
      outcome.aegisGained += 6;
      outcome.triggeredNames.push(def.name);
    }
  }

  // Apply affix aegis-on-cast bonus
  if (eventType === "onCast") {
    const totals = computeRelicAffixTotals(relics);
    if (totals.aegisOnCast > 0) {
      outcome.aegisGained += totals.aegisOnCast;
    }
  }

  if (outcome.fluxGained > 0) {
    player.flux = Math.min(player.maxFlux, player.flux + outcome.fluxGained);
  }
  if (outcome.aegisGained > 0) {
    player.aegis = Math.min(player.maxHp, player.aegis + outcome.aegisGained);
  }
  if (outcome.hpGained > 0) {
    player.hp = Math.min(player.maxHp, player.hp + outcome.hpGained);
  }

  return outcome;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
