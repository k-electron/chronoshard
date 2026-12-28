import { type SeededRng, pickOne, weightedPick } from "../rng";
import type { RelicAffix, RelicAffixStat, RelicDef, RelicInstance, RelicRarity } from "../types";

export const RELICS: Record<string, RelicDef> = {
  // ── +BASE GEAR (6) ───────────────────────────────────────────────────────
  chrono_quartz: {
    id: "chrono_quartz",
    name: "Pocket Watch",
    icon: "◆",
    description: "+6 base damage to all shots.",
    rarity: "common",
    trigger: "base",
    baseValue: 6,
    accentColor: "#4ec5d4",
  },
  cinder_core: {
    id: "cinder_core",
    name: "Coal Brick",
    icon: "▲",
    description: "+12 base damage to Fire attacks.",
    rarity: "common",
    trigger: "base",
    elementFilter: "pyro",
    baseValue: 12,
    accentColor: "#e05828",
  },
  glass_feather: {
    id: "glass_feather",
    name: "Brass Quill",
    icon: "◈",
    description: "+10 base damage to Shard cards.",
    rarity: "common",
    trigger: "base",
    tagFilter: "shard",
    baseValue: 10,
    accentColor: "#a6f0f0",
  },
  bastion_anvil: {
    id: "bastion_anvil",
    name: "Bench Anvil",
    icon: "⬡",
    description: "+14 base damage to Iron attacks.",
    rarity: "common",
    trigger: "base",
    elementFilter: "aegis",
    baseValue: 14,
    accentColor: "#48a842",
  },
  pendulum_weight: {
    id: "pendulum_weight",
    name: "Lead Bob",
    icon: "●",
    description: "+4 base damage per Dash stack (max 6).",
    rarity: "rare",
    trigger: "base",
    baseValue: 4,
    maxCounter: 6,
    accentColor: "#9b4dca",
  },
  obsidian_edge: {
    id: "obsidian_edge",
    name: "Cold Chisel",
    icon: "✦",
    description: "+18 base damage to Strike cards.",
    rarity: "rare",
    trigger: "base",
    tagFilter: "strike",
    baseValue: 18,
    accentColor: "#e8e0cf",
  },

  // ── +MULT GEAR (6) ───────────────────────────────────────────────────────
  fractal_lens: {
    id: "fractal_lens",
    name: "Magnifier",
    icon: "◎",
    description: "+0.35 Mult on every shot.",
    rarity: "common",
    trigger: "addMult",
    baseValue: 0.35,
    accentColor: "#4ec5d4",
  },
  ember_prism: {
    id: "ember_prism",
    name: "Red Glass",
    icon: "✧",
    description: "+0.55 Mult to Fire attacks.",
    rarity: "common",
    trigger: "addMult",
    elementFilter: "pyro",
    baseValue: 0.55,
    accentColor: "#e05828",
  },
  aegis_facet: {
    id: "aegis_facet",
    name: "Bolt Plate",
    icon: "◇",
    description: "+0.50 Mult to Iron attacks.",
    rarity: "common",
    trigger: "addMult",
    elementFilter: "aegis",
    baseValue: 0.5,
    accentColor: "#9de66e",
  },
  echo_dial: {
    id: "echo_dial",
    name: "Tachometer",
    icon: "◐",
    description: "+0.15 Mult per Combo stack (up to +1.5).",
    rarity: "rare",
    trigger: "addMult",
    baseValue: 0.15,
    accentColor: "#a6f0f0",
  },
  blast_mirror: {
    id: "blast_mirror",
    name: "Tin Mirror",
    icon: "⬢",
    description: "+0.65 Mult to AoE cards.",
    rarity: "rare",
    trigger: "addMult",
    tagFilter: "aoe",
    baseValue: 0.65,
    accentColor: "#e69c2e",
  },
  hourglass_heart: {
    id: "hourglass_heart",
    name: "Sand Glass",
    icon: "⌛",
    description: "+0.85 Mult to Clock attacks.",
    rarity: "rare",
    trigger: "addMult",
    elementFilter: "chrono",
    baseValue: 0.85,
    accentColor: "#4ec5d4",
  },

  // ── ×MULT GEAR (5) ───────────────────────────────────────────────────────
  singularity_shard: {
    id: "singularity_shard",
    name: "Cracked Cog",
    icon: "★",
    description: "×1.45 Mult on every shot.",
    rarity: "rare",
    trigger: "xMult",
    baseValue: 1.45,
    accentColor: "#9b4dca",
  },
  solar_crown: {
    id: "solar_crown",
    name: "Brass Crown",
    icon: "✹",
    description: "×1.75 Mult to Fire attacks.",
    rarity: "mythic",
    trigger: "xMult",
    elementFilter: "pyro",
    baseValue: 1.75,
    accentColor: "#fae166",
  },
  diamond_clock: {
    id: "diamond_clock",
    name: "Grand Dial",
    icon: "❖",
    description: "×1.65 Mult to Clock attacks.",
    rarity: "mythic",
    trigger: "xMult",
    elementFilter: "chrono",
    baseValue: 1.65,
    accentColor: "#a6f0f0",
  },
  sovereign_crest: {
    id: "sovereign_crest",
    name: "Warden Badge",
    icon: "♛",
    description: "×1.85 Mult while above 50% HP.",
    rarity: "mythic",
    trigger: "xMult",
    baseValue: 1.85,
    accentColor: "#fae166",
  },
  reaper_prism: {
    id: "reaper_prism",
    name: "Butcher Saw",
    icon: "⚔",
    description: "×1.35 Mult, +0.10 per Kill stack (max 5).",
    rarity: "mythic",
    trigger: "xMult",
    baseValue: 1.35,
    maxCounter: 5,
    accentColor: "#d63244",
  },

  // ── TRIGGER GEAR (5) ─────────────────────────────────────────────────────
  slipstream_ring: {
    id: "slipstream_ring",
    name: "Brass Loop",
    icon: "◌",
    description: "On Graze: +8 bonus Flux and +4 Shield.",
    rarity: "common",
    trigger: "onGraze",
    baseValue: 8,
    accentColor: "#4ec5d4",
  },
  phase_greaves: {
    id: "phase_greaves",
    name: "Spring Boots",
    icon: "»",
    description: "On Dash: +6 Shield and +6 Flux.",
    rarity: "common",
    trigger: "onDash",
    baseValue: 6,
    accentColor: "#48a842",
  },
  soul_siphon: {
    id: "soul_siphon",
    name: "Med Vial",
    icon: "♥",
    description: "On Kill: heal 2 HP and +8 Flux.",
    rarity: "rare",
    trigger: "onKill",
    baseValue: 2,
    accentColor: "#ff8589",
  },
  flux_capacitor: {
    id: "flux_capacitor",
    name: "Twin Cell",
    icon: "⚡",
    description: "On Cast: every 4th card refunds 18 Flux.",
    rarity: "rare",
    trigger: "onCast",
    baseValue: 18,
    maxCounter: 4,
    accentColor: "#4ec5d4",
  },
  aegis_loom: {
    id: "aegis_loom",
    name: "Patch Kit",
    icon: "✚",
    description: "On Cast: gain 5 Shield.",
    rarity: "common",
    trigger: "onCast",
    baseValue: 5,
    accentColor: "#48a842",
  },

  // ── COMBO GEAR (8) ───────────────────────────────────────────────────────
  reaction_lens: {
    id: "reaction_lens",
    name: "Split Lens",
    icon: "✦",
    description: "+0.65 Mult on every shot.",
    rarity: "rare",
    trigger: "addMult",
    baseValue: 0.65,
    accentColor: "#e69c2e",
  },
  resonance_core: {
    id: "resonance_core",
    name: "Flywheel",
    icon: "⚛",
    description: "On Reaction: +10 Flux and +6 Shield.",
    rarity: "rare",
    trigger: "onReaction",
    baseValue: 10,
    accentColor: "#a6f0f0",
  },
  chronometer_gear: {
    id: "chronometer_gear",
    name: "Spur Gear",
    icon: "⚙",
    description: "+12 base damage to Force attacks.",
    rarity: "common",
    trigger: "base",
    elementFilter: "kinetic",
    baseValue: 12,
    accentColor: "#e8e0cf",
  },
  glass_cannon_prism: {
    id: "glass_cannon_prism",
    name: "Hair Trigger",
    icon: "⟁",
    description: "×1.60 Mult on every shot.",
    rarity: "mythic",
    trigger: "xMult",
    baseValue: 1.6,
    accentColor: "#ff8589",
  },
  pyre_catalyst: {
    id: "pyre_catalyst",
    name: "Blowtorch",
    icon: "♨",
    description: "+0.55 Mult to Fire attacks.",
    rarity: "rare",
    trigger: "addMult",
    elementFilter: "pyro",
    baseValue: 0.55,
    accentColor: "#e05828",
  },
  glacial_diadem: {
    id: "glacial_diadem",
    name: "Frost Crown",
    icon: "❄",
    description: "+0.60 Mult to Clock attacks.",
    rarity: "rare",
    trigger: "addMult",
    elementFilter: "chrono",
    baseValue: 0.6,
    accentColor: "#a6f0f0",
  },
  tempo_metronome: {
    id: "tempo_metronome",
    name: "Metronome",
    icon: "♩",
    description: "×1.50 Mult on every 3rd cast.",
    rarity: "rare",
    trigger: "xMult",
    baseValue: 1.5,
    maxCounter: 3,
    accentColor: "#fae166",
  },
  vault_magnet: {
    id: "vault_magnet",
    name: "Shop Magnet",
    icon: "⛨",
    description: "+14 base damage while shielded.",
    rarity: "common",
    trigger: "base",
    baseValue: 14,
    accentColor: "#9de66e",
  },
};

export const ALL_RELIC_IDS: readonly string[] = Object.keys(RELICS);

export function getRelicDef(defId: string): RelicDef {
  const def = RELICS[defId];
  if (!def) {
    throw new Error(`Unknown relic defId: ${defId}`);
  }
  return def;
}

interface AffixTemplate {
  id: string;
  stat: RelicAffixStat;
  labelFormat: (v: number) => string;
  commonRange: [number, number];
  rareRange: [number, number];
  mythicRange: [number, number];
  isInt: boolean;
}

const AFFIX_POOL: readonly AffixTemplate[] = [
  {
    id: "aff_hp",
    stat: "maxHp",
    labelFormat: (v) => `+${v} Max HP`,
    commonRange: [6, 10],
    rareRange: [12, 18],
    mythicRange: [20, 30],
    isInt: true,
  },
  {
    id: "aff_flux_regen",
    stat: "fluxRegen",
    labelFormat: (v) => `+${v.toFixed(1)} Flux/s`,
    commonRange: [1.5, 2.8],
    rareRange: [3.0, 4.8],
    mythicRange: [5.0, 7.5],
    isInt: false,
  },
  {
    id: "aff_max_flux",
    stat: "maxFlux",
    labelFormat: (v) => `+${v} Max Flux`,
    commonRange: [8, 12],
    rareRange: [14, 22],
    mythicRange: [24, 34],
    isInt: true,
  },
  {
    id: "aff_speed",
    stat: "speed",
    labelFormat: (v) => `+${v} Move Speed`,
    commonRange: [12, 20],
    rareRange: [22, 34],
    mythicRange: [36, 52],
    isInt: true,
  },
  {
    id: "aff_crit_chance",
    stat: "critChance",
    labelFormat: (v) => `+${Math.round(v * 100)}% Crit Chance`,
    commonRange: [0.04, 0.07],
    rareRange: [0.08, 0.13],
    mythicRange: [0.14, 0.22],
    isInt: false,
  },
  {
    id: "aff_crit_dmg",
    stat: "critDamage",
    labelFormat: (v) => `+${Math.round(v * 100)}% Crit Dmg`,
    commonRange: [0.12, 0.2],
    rareRange: [0.22, 0.36],
    mythicRange: [0.4, 0.6],
    isInt: false,
  },
  {
    id: "aff_aegis_cast",
    stat: "aegisOnCast",
    labelFormat: (v) => `+${v} Aegis on Cast`,
    commonRange: [2, 3],
    rareRange: [4, 6],
    mythicRange: [7, 10],
    isInt: true,
  },
  {
    id: "aff_flat_dmg",
    stat: "flatDamage",
    labelFormat: (v) => `+${v} Base Dmg`,
    commonRange: [2, 4],
    rareRange: [5, 8],
    mythicRange: [9, 14],
    isInt: true,
  },
  {
    id: "aff_mult",
    stat: "multBonus",
    labelFormat: (v) => `+${v.toFixed(2)} Mult`,
    commonRange: [0.08, 0.14],
    rareRange: [0.16, 0.26],
    mythicRange: [0.28, 0.45],
    isInt: false,
  },
  {
    id: "aff_graze_flux",
    stat: "grazeFlux",
    labelFormat: (v) => `+${v} Graze Flux`,
    commonRange: [2, 4],
    rareRange: [5, 8],
    mythicRange: [9, 14],
    isInt: true,
  },
  {
    id: "aff_dash_cd",
    stat: "dashCooldownReduction",
    labelFormat: (v) => `-${Math.round(v * 100)}% Dash CD`,
    commonRange: [0.05, 0.08],
    rareRange: [0.09, 0.15],
    mythicRange: [0.16, 0.24],
    isInt: false,
  },
  {
    id: "aff_gold",
    stat: "goldBonus",
    labelFormat: (v) => `+${Math.round(v * 100)}% Gold`,
    commonRange: [0.08, 0.15],
    rareRange: [0.16, 0.28],
    mythicRange: [0.3, 0.45],
    isInt: false,
  },
];

export function rollAffixesForRarity(rarity: RelicRarity, rng: SeededRng): RelicAffix[] {
  let count: number;
  if (rarity === "common") {
    count = rng.int(0, 1);
  } else if (rarity === "rare") {
    count = rng.int(1, 2);
  } else {
    count = rng.int(2, 3);
  }

  const chosen: RelicAffix[] = [];
  const usedIds = new Set<string>();

  for (let i = 0; i < count; i += 1) {
    const candidates = AFFIX_POOL.filter((a) => !usedIds.has(a.id));
    if (candidates.length === 0) break;
    const tpl = pickOne(candidates, rng);
    usedIds.add(tpl.id);
    const [lo, hi] =
      rarity === "common" ? tpl.commonRange : rarity === "rare" ? tpl.rareRange : tpl.mythicRange;
    const raw = rng.range(lo, hi);
    const value = tpl.isInt ? Math.round(raw) : Math.round(raw * 100) / 100;
    chosen.push({
      id: `${tpl.id}_${i}`,
      label: tpl.labelFormat(value),
      stat: tpl.stat,
      value,
    });
  }
  return chosen;
}

export function createRelicInstance(
  uid: string,
  defId: string,
  rng: SeededRng,
  overrideRarity?: RelicRarity,
): RelicInstance {
  const def = getRelicDef(defId);
  const rarity = overrideRarity ?? def.rarity;
  return {
    uid,
    defId,
    rarity,
    affixes: rollAffixesForRarity(rarity, rng),
    counter: 0,
  };
}

export function rollRelicRarity(rng: SeededRng, act: number, isBossOrVault = false): RelicRarity {
  const weights: { item: RelicRarity; weight: number }[] = isBossOrVault
    ? [
        { item: "common", weight: 15 },
        { item: "rare", weight: 52 },
        { item: "mythic", weight: 28 + act * 5 },
      ]
    : [
        { item: "common", weight: Math.max(30, 62 - act * 10) },
        { item: "rare", weight: 30 + act * 6 },
        { item: "mythic", weight: 8 + act * 4 },
      ];
  return weightedPick(weights, rng);
}

export function rollRelicDefId(
  rng: SeededRng,
  rarity: RelicRarity,
  excludeDefIds: readonly string[],
): string {
  const pool = Object.values(RELICS).filter(
    (r) => r.rarity === rarity && !excludeDefIds.includes(r.id),
  );
  if (pool.length > 0) return pickOne(pool, rng).id;
  const fallback = Object.values(RELICS).filter((r) => !excludeDefIds.includes(r.id));
  if (fallback.length > 0) return pickOne(fallback, rng).id;
  return pickOne(Object.values(RELICS), rng).id;
}
