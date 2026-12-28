import type { AscensionMutatorDef } from "../types";

export const ASCENSION_MUTATORS: readonly AscensionMutatorDef[] = [
  {
    tier: 1,
    id: "keen_reflexes",
    name: "Short Fuse",
    description: "Enemy warnings fill 10% faster.",
    shortTag: "−10% Warn",
  },
  {
    tier: 2,
    id: "reinforced_shells",
    name: "Tin-Plated",
    description: "Elites drop in with +20% Max HP as Shield.",
    shortTag: "+20% Elite Shld",
  },
  {
    tier: 3,
    id: "scarcity_protocol",
    name: "Dry Rations",
    description: "Less healing: Room 6→3 HP, Boss 40%→30%, Bench 25%→20%.",
    shortTag: "Less Heal",
  },
  {
    tier: 4,
    id: "hyper_velocity",
    name: "Hot Powder",
    description: "Enemy shots fly 12% faster.",
    shortTag: "+12% Shot Spd",
  },
  {
    tier: 5,
    id: "vanguard_surge",
    name: "Extra Company",
    description: "Elite rooms bring 1 extra flanker.",
    shortTag: "+1 Escort",
  },
  {
    tier: 6,
    id: "tempered_bosses",
    name: "Heavy Iron",
    description: "Bosses get +15% Max HP and +25% phase shields.",
    shortTag: "Meaner Boss",
  },
  {
    tier: 7,
    id: "flux_tax",
    name: "Jamming Toll",
    description: "Cycling your hand costs 20 Flux instead of 15.",
    shortTag: "20 FLX Cycle",
  },
  {
    tier: 8,
    id: "relentless_cadence",
    name: "Double-Time",
    description: "Enemies fire 12% sooner.",
    shortTag: "−12% CD",
  },
  {
    tier: 9,
    id: "cursed_economy",
    name: "Bad Payday",
    description: "Gold −20% and Workbench gives 1 action instead of 2.",
    shortTag: "−20% Gold / 1 Work",
  },
  {
    tier: 10,
    id: "singularity_overdrive",
    name: "Redline",
    description: "Boss Phase 3 shoots 15% faster. All foes hit +15% harder.",
    shortTag: "All +15% DMG",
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
