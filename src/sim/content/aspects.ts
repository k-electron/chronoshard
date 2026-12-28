import type {
  AspectDef,
  AspectId,
  AspectLoadoutDef,
  AspectLoadoutId,
  SanctumUpgradeDef,
  SanctumUpgradeId,
} from "../types";

export const ASPECTS: Record<AspectId, AspectDef> = {
  chronomancer: {
    id: "chronomancer",
    name: "Watchmaker",
    title: "Stop-time sidearm",
    description: "Sharp bolts, quick reloads, steady charge. Starts with a Pocket Watch.",
    unlockCost: 0,
    starterHp: 82,
    starterMaxFlux: 100,
    starterFluxRegen: 20,
    starterSpeed: 285,
    starterRelicId: "chrono_quartz",
    color: "#4ec5d4",
    accentColor: "#a6f0f0",
  },
  pyroclast: {
    id: "pyroclast",
    name: "Stoker",
    title: "Furnace & coal traps",
    description: "Runs hot, dies quick. Stacks Burn and blows rooms up with a Coal Brick.",
    unlockCost: 120,
    starterHp: 74,
    starterMaxFlux: 105,
    starterFluxRegen: 22,
    starterSpeed: 295,
    starterRelicId: "cinder_core",
    color: "#e05828",
    accentColor: "#fae166",
  },
  aegis: {
    id: "aegis",
    name: "Ironclad",
    title: "Riot plate & shield bash",
    description: "Thick armor, heavy shoves, close-range brawls. Starts with a Bench Anvil.",
    unlockCost: 180,
    starterHp: 104,
    starterMaxFlux: 95,
    starterFluxRegen: 19,
    starterSpeed: 270,
    starterRelicId: "bastion_anvil",
    color: "#48a842",
    accentColor: "#9de66e",
  },
};

export const ASPECT_ORDER: readonly AspectId[] = ["chronomancer", "pyroclast", "aegis"];

export const ASPECT_LOADOUTS: Record<AspectId, Record<AspectLoadoutId, AspectLoadoutDef>> = {
  chronomancer: {
    standard: {
      id: "standard",
      aspect: "chronomancer",
      name: "Tick-Gunner",
      subtitle: "Piercing bolts & quick cells · Pocket Watch",
      unlockCost: 0,
      starterDeckIds: [
        "shard_bolt",
        "shard_bolt",
        "shard_bolt",
        "time_splinter",
        "prism_lance",
        "ricochet_prism",
        "bastion_pulse",
        "temporal_surge",
      ],
      starterRelicId: "chrono_quartz",
    },
    alternate: {
      id: "alternate",
      aspect: "chronomancer",
      name: "Cold Sniper",
      subtitle: "Freeze then shatter · Split Lens",
      unlockCost: 80,
      starterDeckIds: [
        "shard_bolt",
        "shard_bolt",
        "stasis_snare",
        "shatter_lance",
        "prism_lance",
        "ricochet_prism",
        "chrono_step",
        "bastion_pulse",
      ],
      starterRelicId: "reaction_lens",
    },
  },
  pyroclast: {
    standard: {
      id: "standard",
      aspect: "pyroclast",
      name: "Ash-Slinger",
      subtitle: "Hot shot & coal vents · Coal Brick",
      unlockCost: 0,
      starterDeckIds: [
        "cinder_shot",
        "cinder_shot",
        "cinder_shot",
        "flame_sweep",
        "ember_volley",
        "pyre_mine",
        "bastion_pulse",
        "blood_furnace",
      ],
      starterRelicId: "cinder_core",
    },
    alternate: {
      id: "alternate",
      aspect: "pyroclast",
      name: "Slag Trapper",
      subtitle: "Coal mines & blast traps · Tin Mirror",
      unlockCost: 90,
      starterDeckIds: [
        "cinder_shot",
        "cinder_shot",
        "pyre_mine",
        "pyre_mine",
        "fracture_wave",
        "cinder_catalyst",
        "flame_sweep",
        "bastion_pulse",
      ],
      starterRelicId: "blast_mirror",
    },
  },
  aegis: {
    standard: {
      id: "standard",
      aspect: "aegis",
      name: "Riot Plate",
      subtitle: "Shield walls & bashes · Bench Anvil",
      unlockCost: 0,
      starterDeckIds: [
        "shield_slam",
        "shield_slam",
        "aegis_dart",
        "aegis_dart",
        "bastion_pulse",
        "bastion_pulse",
        "ward_nova",
        "shard_bolt",
      ],
      starterRelicId: "bastion_anvil",
    },
    alternate: {
      id: "alternate",
      aspect: "aegis",
      name: "Rammer",
      subtitle: "Dash-charge & fast darts · Spring Boots",
      unlockCost: 90,
      starterDeckIds: [
        "aegis_dart",
        "aegis_dart",
        "bulwark_charge",
        "shield_slam",
        "aegis_reflector",
        "kinetic_flurry",
        "bastion_pulse",
        "ward_nova",
      ],
      starterRelicId: "phase_greaves",
    },
  },
};

export const LOADOUT_ORDER: readonly AspectLoadoutId[] = ["standard", "alternate"];

export const SANCTUM_UPGRADES: Record<SanctumUpgradeId, SanctumUpgradeDef> = {
  vitality: {
    id: "vitality",
    name: "Plate Armor",
    description: "Start every run with extra Max HP.",
    maxLevel: 5,
    baseCost: 35,
    costStep: 35,
    valuePerLevel: 8,
    unit: " HP",
    icon: "♥",
  },
  flux_well: {
    id: "flux_well",
    name: "Cell Capacity",
    description: "Higher Max Flux and faster recharge.",
    maxLevel: 5,
    baseCost: 40,
    costStep: 40,
    valuePerLevel: 10,
    unit: " Flux",
    icon: "⚡",
  },
  prism_edge: {
    id: "prism_edge",
    name: "Heavy Barrels",
    description: "More base punch on every card.",
    maxLevel: 5,
    baseCost: 50,
    costStep: 45,
    valuePerLevel: 6,
    unit: "% Dmg",
    icon: "◆",
  },
  swift_step: {
    id: "swift_step",
    name: "Spring Boots",
    description: "Move faster while the clock ticks.",
    maxLevel: 5,
    baseCost: 35,
    costStep: 35,
    valuePerLevel: 12,
    unit: " Spd",
    icon: "»",
  },
  fortune: {
    id: "fortune",
    name: "Brass Magnet",
    description: "Scavenge extra Gold after each room.",
    maxLevel: 5,
    baseCost: 40,
    costStep: 40,
    valuePerLevel: 12,
    unit: "% Gold",
    icon: "◎",
  },
  chronodust_gain: {
    id: "chronodust_gain",
    name: "Cog Salvage",
    description: "Haul more Cogs at run end.",
    maxLevel: 5,
    baseCost: 60,
    costStep: 50,
    valuePerLevel: 15,
    unit: "% Cogs",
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

export function getAspectLoadoutDef(aspect: AspectId, loadout: AspectLoadoutId): AspectLoadoutDef {
  return ASPECT_LOADOUTS[aspect][loadout];
}

export function getAspectLoadouts(aspect: AspectId): AspectLoadoutDef[] {
  return [ASPECT_LOADOUTS[aspect].standard, ASPECT_LOADOUTS[aspect].alternate];
}

export function getLoadoutKey(aspect: AspectId, loadout: AspectLoadoutId): string {
  return `${aspect}:${loadout}`;
}

export function getUpgradeDef(id: SanctumUpgradeId): SanctumUpgradeDef {
  return SANCTUM_UPGRADES[id];
}

export function getUpgradeCostForLevel(id: SanctumUpgradeId, currentLevel: number): number {
  const def = SANCTUM_UPGRADES[id];
  if (currentLevel >= def.maxLevel) return 0;
  return def.baseCost + currentLevel * def.costStep;
}
