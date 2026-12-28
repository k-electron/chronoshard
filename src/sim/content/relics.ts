import { type SeededRng, pickOne, weightedPick } from "../rng";
import type { RelicAffix, RelicAffixStat, RelicDef, RelicInstance, RelicRarity } from "../types";

export const RELICS: Record<string, RelicDef> = {
  // ── +BASE RELICS (6) ─────────────────────────────────────────────────────
  chrono_quartz: {
    id: "chrono_quartz",
    name: "Chrono Quartz",
    icon: "◆",
    description: "+6 base damage to all attacks.",
    rarity: "common",
    trigger: "base",
    baseValue: 6,
    accentColor: "#38bdf8",
  },
  cinder_core: {
    id: "cinder_core",
    name: "Cinder Core",
    icon: "▲",
    description: "+12 base damage to Pyro attacks.",
    rarity: "common",
    trigger: "base",
    elementFilter: "pyro",
    baseValue: 12,
    accentColor: "#f97316",
  },
  glass_feather: {
    id: "glass_feather",
    name: "Glass Feather",
    icon: "◈",
    description: "+10 base damage to Shard cards.",
    rarity: "common",
    trigger: "base",
    tagFilter: "shard",
    baseValue: 10,
    accentColor: "#67e8f9",
  },
  bastion_anvil: {
    id: "bastion_anvil",
    name: "Bastion Anvil",
    icon: "⬡",
    description: "+14 base damage to Aegis attacks.",
    rarity: "common",
    trigger: "base",
    elementFilter: "aegis",
    baseValue: 14,
    accentColor: "#34d399",
  },
  pendulum_weight: {
    id: "pendulum_weight",
    name: "Pendulum Weight",
    icon: "●",
    description: "+4 base damage per stack (builds on Dash, max 6).",
    rarity: "rare",
    trigger: "base",
    baseValue: 4,
    maxCounter: 6,
    accentColor: "#818cf8",
  },
  obsidian_edge: {
    id: "obsidian_edge",
    name: "Obsidian Edge",
    icon: "✦",
    description: "+18 base damage to Strike cards.",
    rarity: "rare",
    trigger: "base",
    tagFilter: "strike",
    baseValue: 18,
    accentColor: "#a78bfa",
  },

  // ── +MULT RELICS (6) ─────────────────────────────────────────────────────
  fractal_lens: {
    id: "fractal_lens",
    name: "Fractal Lens",
    icon: "◎",
    description: "+0.35 Mult to all attacks.",
    rarity: "common",
    trigger: "addMult",
    baseValue: 0.35,
    accentColor: "#22d3ee",
  },
  ember_prism: {
    id: "ember_prism",
    name: "Ember Prism",
    icon: "✧",
    description: "+0.55 Mult to Pyro attacks.",
    rarity: "common",
    trigger: "addMult",
    elementFilter: "pyro",
    baseValue: 0.55,
    accentColor: "#fb923c",
  },
  aegis_facet: {
    id: "aegis_facet",
    name: "Aegis Facet",
    icon: "◇",
    description: "+0.50 Mult to Aegis attacks.",
    rarity: "common",
    trigger: "addMult",
    elementFilter: "aegis",
    baseValue: 0.5,
    accentColor: "#6ee7b7",
  },
  echo_dial: {
    id: "echo_dial",
    name: "Echo Dial",
    icon: "◐",
    description: "+0.15 Mult per active Combo count (up to +1.5).",
    rarity: "rare",
    trigger: "addMult",
    baseValue: 0.15,
    accentColor: "#60a5fa",
  },
  blast_mirror: {
    id: "blast_mirror",
    name: "Blast Mirror",
    icon: "⬢",
    description: "+0.65 Mult to AoE cards.",
    rarity: "rare",
    trigger: "addMult",
    tagFilter: "aoe",
    baseValue: 0.65,
    accentColor: "#f59e0b",
  },
  hourglass_heart: {
    id: "hourglass_heart",
    name: "Hourglass Heart",
    icon: "⌛",
    description: "+0.85 Mult to Chrono attacks.",
    rarity: "rare",
    trigger: "addMult",
    elementFilter: "chrono",
    baseValue: 0.85,
    accentColor: "#38bdf8",
  },

  // ── ×MULT RELICS (5) ─────────────────────────────────────────────────────
  singularity_shard: {
    id: "singularity_shard",
    name: "Singularity Shard",
    icon: "★",
    description: "×1.45 Mult to all attacks.",
    rarity: "rare",
    trigger: "xMult",
    baseValue: 1.45,
    accentColor: "#c084fc",
  },
  solar_crown: {
    id: "solar_crown",
    name: "Solar Crown",
    icon: "✹",
    description: "×1.75 Mult to Pyro attacks.",
    rarity: "mythic",
    trigger: "xMult",
    elementFilter: "pyro",
    baseValue: 1.75,
    accentColor: "#fde047",
  },
  diamond_clock: {
    id: "diamond_clock",
    name: "Diamond Clock",
    icon: "❖",
    description: "×1.65 Mult to Chrono attacks.",
    rarity: "mythic",
    trigger: "xMult",
    elementFilter: "chrono",
    baseValue: 1.65,
    accentColor: "#7dd3fc",
  },
  sovereign_crest: {
    id: "sovereign_crest",
    name: "Sovereign Crest",
    icon: "♛",
    description: "×1.85 Mult to attacks when above 50% HP.",
    rarity: "mythic",
    trigger: "xMult",
    baseValue: 1.85,
    accentColor: "#facc15",
  },
  reaper_prism: {
    id: "reaper_prism",
    name: "Reaper Prism",
    icon: "⚔",
    description: "×1.35 Mult, rising +0.10 per Kill stack (max 5).",
    rarity: "mythic",
    trigger: "xMult",
    baseValue: 1.35,
    maxCounter: 5,
    accentColor: "#f43f5e",
  },

  // ── TRIGGER RELICS: GRAZE / DASH / KILL / CAST (5) ───────────────────────
  slipstream_ring: {
    id: "slipstream_ring",
    name: "Slipstream Ring",
    icon: "◌",
    description: "On Graze: restore +8 bonus Flux and gain 4 Aegis.",
    rarity: "common",
    trigger: "onGraze",
    baseValue: 8,
    accentColor: "#22d3ee",
  },
  phase_greaves: {
    id: "phase_greaves",
    name: "Phase Greaves",
    icon: "»",
    description: "On Dash: gain 6 Aegis and restore 6 Flux.",
    rarity: "common",
    trigger: "onDash",
    baseValue: 6,
    accentColor: "#34d399",
  },
  soul_siphon: {
    id: "soul_siphon",
    name: "Soul Siphon",
    icon: "♥",
    description: "On Kill: heal 2 HP and restore 8 Flux.",
    rarity: "rare",
    trigger: "onKill",
    baseValue: 2,
    accentColor: "#fb7185",
  },
  flux_capacitor: {
    id: "flux_capacitor",
    name: "Flux Capacitor",
    icon: "⚡",
    description: "On Cast: every 4th card refunds 18 Flux.",
    rarity: "rare",
    trigger: "onCast",
    baseValue: 18,
    maxCounter: 4,
    accentColor: "#38bdf8",
  },
  aegis_loom: {
    id: "aegis_loom",
    name: "Aegis Loom",
    icon: "✚",
    description: "On Cast: gain 5 Aegis immediately.",
    rarity: "common",
    trigger: "onCast",
    baseValue: 5,
    accentColor: "#10b981",
  },

  // ── SPRINT EXPANSION: 8 REACTION & BUILD-AROUND RELICS (30 TOTAL) ────────
  reaction_lens: {
    id: "reaction_lens",
    name: "Reaction Lens",
    icon: "✦",
    description: "+0.65 Mult to all attacks (synergizes with Elemental Reactions).",
    rarity: "rare",
    trigger: "addMult",
    baseValue: 0.65,
    accentColor: "#f472b6",
  },
  resonance_core: {
    id: "resonance_core",
    name: "Resonance Core",
    icon: "⚛",
    description: "On Reaction: restore +10 Flux and gain +6 Aegis Shield.",
    rarity: "rare",
    trigger: "onReaction",
    baseValue: 10,
    accentColor: "#67e8f9",
  },
  chronometer_gear: {
    id: "chronometer_gear",
    name: "Chronometer Gear",
    icon: "⚙",
    description: "+12 base damage to Kinetic attacks.",
    rarity: "common",
    trigger: "base",
    elementFilter: "kinetic",
    baseValue: 12,
    accentColor: "#cbd5e1",
  },
  glass_cannon_prism: {
    id: "glass_cannon_prism",
    name: "Glass Cannon Prism",
    icon: "⟁",
    description: "×1.60 Mult to all attacks.",
    rarity: "mythic",
    trigger: "xMult",
    baseValue: 1.6,
    accentColor: "#fb7185",
  },
  pyre_catalyst: {
    id: "pyre_catalyst",
    name: "Pyre Catalyst",
    icon: "♨",
    description: "+0.55 Mult to Pyro attacks.",
    rarity: "rare",
    trigger: "addMult",
    elementFilter: "pyro",
    baseValue: 0.55,
    accentColor: "#fb923c",
  },
  glacial_diadem: {
    id: "glacial_diadem",
    name: "Glacial Diadem",
    icon: "❄",
    description: "+0.60 Mult to Chrono attacks.",
    rarity: "rare",
    trigger: "addMult",
    elementFilter: "chrono",
    baseValue: 0.6,
    accentColor: "#7dd3fc",
  },
  tempo_metronome: {
    id: "tempo_metronome",
    name: "Tempo Metronome",
    icon: "♩",
    description: "×1.50 Mult on every 3rd cast.",
    rarity: "rare",
    trigger: "xMult",
    baseValue: 1.5,
    maxCounter: 3,
    accentColor: "#facc15",
  },
  vault_magnet: {
    id: "vault_magnet",
    name: "Vault Magnet",
    icon: "⛨",
    description: "+14 base damage while you hold Aegis Shield.",
    rarity: "common",
    trigger: "base",
    baseValue: 14,
    accentColor: "#34d399",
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
