import type { AspectDef, AspectId, SanctumUpgradeDef, SanctumUpgradeId } from "../types";

export const ASPECTS: Record<AspectId, AspectDef> = {
  chronomancer: {
    id: "chronomancer",
    name: "Chronomancer",
    title: "Weaver of Fractured Seconds",
    description:
      "Balanced time-dilation specialist with piercing shard bolts, high Flux flow, and a Chrono Quartz starter relic.",
    unlockCost: 0,
    starterHp: 82,
    starterMaxFlux: 100,
    starterFluxRegen: 20,
    starterSpeed: 285,
    starterRelicId: "chrono_quartz",
    color: "#38bdf8",
    accentColor: "#67e8f9",
  },
  pyroclast: {
    id: "pyroclast",
    name: "Pyroclast",
    title: "Herald of the Molten Dial",
    description:
      "Glass-cannon burner that stacks Scorch across crowds and detonates mines with a Cinder Core starter relic.",
    unlockCost: 120,
    starterHp: 74,
    starterMaxFlux: 105,
    starterFluxRegen: 22,
    starterSpeed: 295,
    starterRelicId: "cinder_core",
    color: "#f97316",
    accentColor: "#fbbf24",
  },
  aegis: {
    id: "aegis",
    name: "Aegis Warden",
    title: "Bulwark of Still Glass",
    description:
      "High-durability brawler that fortifies thick Aegis shields and punishes foes up close with a Bastion Anvil relic.",
    unlockCost: 180,
    starterHp: 104,
    starterMaxFlux: 95,
    starterFluxRegen: 19,
    starterSpeed: 270,
    starterRelicId: "bastion_anvil",
    color: "#34d399",
    accentColor: "#a7f3d0",
  },
};

export const ASPECT_ORDER: readonly AspectId[] = ["chronomancer", "pyroclast", "aegis"];

export const SANCTUM_UPGRADES: Record<SanctumUpgradeId, SanctumUpgradeDef> = {
  vitality: {
    id: "vitality",
    name: "Glass Vitality",
    description: "Start every run with bonus Max HP.",
    maxLevel: 5,
    baseCost: 35,
    costStep: 35,
    valuePerLevel: 8,
    unit: " HP",
    icon: "♥",
  },
  flux_well: {
    id: "flux_well",
    name: "Flux Reservoir",
    description: "Increase starting Max Flux and regen.",
    maxLevel: 5,
    baseCost: 40,
    costStep: 40,
    valuePerLevel: 10,
    unit: " Flux",
    icon: "⚡",
  },
  prism_edge: {
    id: "prism_edge",
    name: "Prism Edge",
    description: "Increase all card base damage.",
    maxLevel: 5,
    baseCost: 50,
    costStep: 45,
    valuePerLevel: 6,
    unit: "% Dmg",
    icon: "◆",
  },
  swift_step: {
    id: "swift_step",
    name: "Swift Step",
    description: "Increase movement speed during active time.",
    maxLevel: 5,
    baseCost: 35,
    costStep: 35,
    valuePerLevel: 12,
    unit: " Spd",
    icon: "»",
  },
  fortune: {
    id: "fortune",
    name: "Gilded Pendulum",
    description: "Gain extra Gold from every combat and reward.",
    maxLevel: 5,
    baseCost: 40,
    costStep: 40,
    valuePerLevel: 12,
    unit: "% Gold",
    icon: "◎",
  },
  chronodust_gain: {
    id: "chronodust_gain",
    name: "Dust Collector",
    description: "Earn more Chronodust at the end of each run.",
    maxLevel: 5,
    baseCost: 60,
    costStep: 50,
    valuePerLevel: 15,
    unit: "% Dust",
    icon: "✦",
  },
};

export const SANCTUM_UPGRADE_ORDER: readonly SanctumUpgradeId[] = [
  "vitality",
  "flux_well",
  "prism_edge",
  "swift_step",
  "fortune",
  "chronodust_gain",
];

export function getAspectDef(id: AspectId): AspectDef {
  return ASPECTS[id];
}

export function getUpgradeDef(id: SanctumUpgradeId): SanctumUpgradeDef {
  return SANCTUM_UPGRADES[id];
}

export function getUpgradeCostForLevel(id: SanctumUpgradeId, currentLevel: number): number {
  const def = SANCTUM_UPGRADES[id];
  if (currentLevel >= def.maxLevel) return 0;
  return def.baseCost + currentLevel * def.costStep;
}
