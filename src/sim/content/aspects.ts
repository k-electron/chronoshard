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

export const ASPECT_LOADOUTS: Record<AspectId, Record<AspectLoadoutId, AspectLoadoutDef>> = {
  chronomancer: {
    standard: {
      id: "standard",
      aspect: "chronomancer",
      name: "Timeweaver",
      subtitle: "Piercing bolts & Flux flow · Chrono Quartz",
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
      name: "Rift Sniper",
      subtitle: "Stasis → Shatter combos · Reaction Lens",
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
      name: "Embercaster",
      subtitle: "Scorch volleys & sustain · Cinder Core",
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
      subtitle: "Pyre Mines & Meltdown traps · Blast Mirror",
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
      name: "Bastion",
      subtitle: "Heavy shield walls & slams · Bastion Anvil",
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
      name: "Kinetic Striker",
      subtitle: "Dash-charge & multi-hit · Phase Greaves",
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
