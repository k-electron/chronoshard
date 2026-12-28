import type { AscensionMutatorDef } from "../types";

export const ASCENSION_MUTATORS: readonly AscensionMutatorDef[] = [
  {
    tier: 1,
    id: "keen_reflexes",
    name: "Keen Reflexes",
    description: "Enemy telegraphs fill 10% faster.",
    shortTag: "−10% Telegraph",
  },
  {
    tier: 2,
    id: "reinforced_shells",
    name: "Reinforced Shells",
    description: "Elites start combat with +20% Max HP as Shield.",
    shortTag: "+20% Elite Shield",
  },
  {
    tier: 3,
    id: "scarcity_protocol",
    name: "Scarcity Protocol",
    description: "Reduced heals: Battle 6→3 HP, Boss 40%→30%, Forge 25%→20%.",
    shortTag: "Less Healing",
  },
  {
    tier: 4,
    id: "hyper_velocity",
    name: "Hyper-Velocity",
    description: "Enemy projectiles travel 12% faster.",
    shortTag: "+12% Shot Speed",
  },
  {
    tier: 5,
    id: "vanguard_surge",
    name: "Vanguard Surge",
    description: "Elite encounters deploy 1 additional flanker escort.",
    shortTag: "+1 Elite Escort",
  },
  {
    tier: 6,
    id: "tempered_bosses",
    name: "Tempered Bosses",
    description: "Bosses gain +15% Max HP and +25% phase-shift shields.",
    shortTag: "Tougher Bosses",
  },
  {
    tier: 7,
    id: "flux_tax",
    name: "Flux Tax",
    description: "Cycling your hand costs 20 Flux instead of 15.",
    shortTag: "20 FLX Cycle",
  },
  {
    tier: 8,
    id: "relentless_cadence",
    name: "Relentless Cadence",
    description: "Enemy attack cooldowns are 12% shorter.",
    shortTag: "−12% Cooldown",
  },
  {
    tier: 9,
    id: "cursed_economy",
    name: "Cursed Economy",
    description: "Gold rewards −20% and Forge grants 1 action instead of 2.",
    shortTag: "−20% Gold / 1 Forge",
  },
  {
    tier: 10,
    id: "singularity_overdrive",
    name: "Singularity Overdrive",
    description: "Boss Phase 3 attacks 15% faster and all enemies deal +15% damage.",
    shortTag: "Overdrive +15% DMG",
  },
];

export interface AscensionModifiers {
  tier: number;
  telegraphDurationMult: number;
  eliteShieldPct: number;
  combatHeal: number;
  bossHealPct: number;
  forgeHealPct: number;
  enemyProjSpeedMult: number;
  eliteEscort: boolean;
  bossHpMult: number;
  bossShieldMult: number;
  cycleHandCost: number;
  enemyCooldownMult: number;
  goldMult: number;
  forgeActions: number;
  bossP3SpeedMult: number;
  extraDamageMult: number;
}

export function getAscensionMutator(tier: number): AscensionMutatorDef | undefined {
  return ASCENSION_MUTATORS.find((m) => m.tier === tier);
}

export function getActiveAscensionMutators(tier: number): AscensionMutatorDef[] {
  const clamped = Math.max(0, Math.min(10, Math.floor(tier)));
  return ASCENSION_MUTATORS.filter((m) => m.tier <= clamped);
}

export function getAscensionModifiers(tier: number): AscensionModifiers {
  const t = Math.max(0, Math.min(10, Math.floor(tier)));
  return {
    tier: t,
    telegraphDurationMult: t >= 1 ? 0.9 : 1.0,
    eliteShieldPct: t >= 2 ? 0.2 : 0,
    combatHeal: t >= 3 ? 3 : 6,
    bossHealPct: t >= 3 ? 0.3 : 0.4,
    forgeHealPct: t >= 3 ? 0.2 : 0.25,
    enemyProjSpeedMult: t >= 4 ? 1.12 : 1.0,
    eliteEscort: t >= 5,
    bossHpMult: t >= 6 ? 1.15 : 1.0,
    bossShieldMult: t >= 6 ? 1.25 : 1.0,
    cycleHandCost: t >= 7 ? 20 : 15,
    enemyCooldownMult: t >= 8 ? 0.88 : 1.0,
    goldMult: t >= 9 ? 0.8 : 1.0,
    forgeActions: t >= 9 ? 1 : 2,
    bossP3SpeedMult: t >= 10 ? 0.85 : 1.0,
    extraDamageMult: t >= 10 ? 1.15 : 1.0,
  };
}
