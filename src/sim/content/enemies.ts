import type { EnemyArchetypeId, EnemyDef } from "../types";

export const ENEMIES: Record<EnemyArchetypeId, EnemyDef> = {
  // ── 12 REGULAR / ELITE ARCHETYPES ─────────────────────────────────────────
  acolyte: {
    id: "acolyte",
    name: "Tick-Mite",
    isBoss: false,
    isEliteEligible: true,
    actMin: 1,
    radius: 17,
    maxHp: 46,
    speed: 105,
    contactDamage: 10,
    projectileDamage: 9,
    projectileSpeed: 290,
    attackCooldown: 2.2,
    telegraphDuration: 0.65,
    preferredRange: 260,
    telegraphType: "orb_burst",
    scoreValue: 100,
    color: "#e69c2e",
    accentColor: "#fae166",
  },
  sniper: {
    id: "sniper",
    name: "Rail-Eye",
    isBoss: false,
    isEliteEligible: true,
    actMin: 1,
    radius: 16,
    maxHp: 38,
    speed: 88,
    contactDamage: 8,
    projectileDamage: 16,
    projectileSpeed: 540,
    attackCooldown: 2.8,
    telegraphDuration: 0.9,
    preferredRange: 400,
    telegraphType: "line",
    scoreValue: 140,
    color: "#9b4dca",
    accentColor: "#ff8589",
  },
  charger: {
    id: "charger",
    name: "Boar-Bot",
    isBoss: false,
    isEliteEligible: true,
    actMin: 1,
    radius: 20,
    maxHp: 64,
    speed: 120,
    contactDamage: 15,
    projectileDamage: 12,
    projectileSpeed: 320,
    attackCooldown: 2.6,
    telegraphDuration: 0.72,
    preferredRange: 170,
    telegraphType: "charge",
    scoreValue: 130,
    color: "#d63244",
    accentColor: "#ff8589",
  },
  mortar: {
    id: "mortar",
    name: "Slag-Toad",
    isBoss: false,
    isEliteEligible: true,
    actMin: 1,
    radius: 21,
    maxHp: 72,
    speed: 62,
    contactDamage: 10,
    projectileDamage: 15,
    projectileSpeed: 240,
    attackCooldown: 3.1,
    telegraphDuration: 1.05,
    preferredRange: 340,
    telegraphType: "ring",
    scoreValue: 160,
    color: "#e05828",
    accentColor: "#fae166",
  },
  prism: {
    id: "prism",
    name: "Mirror-Jack",
    isBoss: false,
    isEliteEligible: true,
    actMin: 2,
    radius: 22,
    maxHp: 88,
    speed: 78,
    contactDamage: 12,
    projectileDamage: 11,
    projectileSpeed: 300,
    attackCooldown: 2.5,
    telegraphDuration: 0.75,
    preferredRange: 250,
    telegraphType: "cone",
    scoreValue: 190,
    color: "#4ec5d4",
    accentColor: "#a6f0f0",
  },
  stalker: {
    id: "stalker",
    name: "Razor-Hound",
    isBoss: false,
    isEliteEligible: true,
    actMin: 2,
    radius: 16,
    maxHp: 62,
    speed: 170,
    contactDamage: 14,
    projectileDamage: 10,
    projectileSpeed: 380,
    attackCooldown: 1.9,
    telegraphDuration: 0.55,
    preferredRange: 130,
    telegraphType: "charge",
    scoreValue: 185,
    color: "#d63244",
    accentColor: "#ff8589",
  },
  weaver: {
    id: "weaver",
    name: "Loom-Spider",
    isBoss: false,
    isEliteEligible: true,
    actMin: 2,
    radius: 19,
    maxHp: 78,
    speed: 95,
    contactDamage: 10,
    projectileDamage: 11,
    projectileSpeed: 280,
    attackCooldown: 2.4,
    telegraphDuration: 0.7,
    preferredRange: 300,
    telegraphType: "orb_burst",
    scoreValue: 210,
    color: "#9b4dca",
    accentColor: "#e8e0cf",
  },
  leech: {
    id: "leech",
    name: "Rust-Leech",
    isBoss: false,
    isEliteEligible: true,
    actMin: 3,
    radius: 18,
    maxHp: 94,
    speed: 145,
    contactDamage: 15,
    projectileDamage: 13,
    projectileSpeed: 330,
    attackCooldown: 2.1,
    telegraphDuration: 0.62,
    preferredRange: 180,
    telegraphType: "cone",
    scoreValue: 230,
    color: "#246b8a",
    accentColor: "#a6f0f0",
  },

  bulwark: {
    id: "bulwark",
    name: "Riot-Crab",
    isBoss: false,
    isEliteEligible: true,
    actMin: 1,
    radius: 23,
    maxHp: 105,
    speed: 82,
    contactDamage: 14,
    projectileDamage: 13,
    projectileSpeed: 240,
    attackCooldown: 2.2,
    telegraphDuration: 0.95,
    preferredRange: 175,
    telegraphType: "cone",
    scoreValue: 135,
    color: "#48a842",
    accentColor: "#9de66e",
  },
  splitter: {
    id: "splitter",
    name: "Clay-Cell",
    isBoss: false,
    isEliteEligible: true,
    actMin: 1,
    radius: 21,
    maxHp: 82,
    speed: 118,
    contactDamage: 12,
    projectileDamage: 10,
    projectileSpeed: 280,
    attackCooldown: 1.9,
    telegraphDuration: 0.8,
    preferredRange: 210,
    telegraphType: "orb_burst",
    scoreValue: 125,
    color: "#4ec5d4",
    accentColor: "#a6f0f0",
  },
  conduit: {
    id: "conduit",
    name: "Bell-Tower",
    isBoss: false,
    isEliteEligible: true,
    actMin: 2,
    radius: 21,
    maxHp: 96,
    speed: 78,
    contactDamage: 10,
    projectileDamage: 11,
    projectileSpeed: 265,
    attackCooldown: 3.1,
    telegraphDuration: 1.15,
    preferredRange: 305,
    telegraphType: "summon",
    scoreValue: 165,
    color: "#9b4dca",
    accentColor: "#e69c2e",
  },
  shardling: {
    id: "shardling",
    name: "Scrap-Imp",
    isBoss: false,
    isEliteEligible: false,
    actMin: 1,
    radius: 12,
    maxHp: 26,
    speed: 168,
    contactDamage: 9,
    projectileDamage: 8,
    projectileSpeed: 310,
    attackCooldown: 1.6,
    telegraphDuration: 0.65,
    preferredRange: 120,
    telegraphType: "charge",
    scoreValue: 35,
    color: "#4ec5d4",
    accentColor: "#fff8eb",
  },

  // ── 3 MULTI-PHASE ACT BOSSES ─────────────────────────────────────────────
  boss_archon: {
    id: "boss_archon",
    name: "The Grand Horologist",
    isBoss: true,
    isEliteEligible: false,
    actMin: 1,
    radius: 36,
    maxHp: 640,
    speed: 95,
    contactDamage: 18,
    projectileDamage: 14,
    projectileSpeed: 310,
    attackCooldown: 1.9,
    telegraphDuration: 0.75,
    preferredRange: 270,
    telegraphType: "orb_burst",
    scoreValue: 1200,
    color: "#e69c2e",
    accentColor: "#a6f0f0",
  },
  boss_colossus: {
    id: "boss_colossus",
    name: "Kiln-King Mk.IV",
    isBoss: true,
    isEliteEligible: false,
    actMin: 2,
    radius: 42,
    maxHp: 1050,
    speed: 82,
    contactDamage: 22,
    projectileDamage: 16,
    projectileSpeed: 320,
    attackCooldown: 1.75,
    telegraphDuration: 0.82,
    preferredRange: 230,
    telegraphType: "ring",
    scoreValue: 1800,
    color: "#e05828",
    accentColor: "#fae166",
  },
  boss_singularity: {
    id: "boss_singularity",
    name: "Zero-Hour Engine",
    isBoss: true,
    isEliteEligible: false,
    actMin: 3,
    radius: 44,
    maxHp: 1650,
    speed: 105,
    contactDamage: 24,
    projectileDamage: 18,
    projectileSpeed: 350,
    attackCooldown: 1.55,
    telegraphDuration: 0.7,
    preferredRange: 250,
    telegraphType: "cone",
    scoreValue: 2600,
    color: "#9b4dca",
    accentColor: "#fae166",
  },
};

export function getEnemyDef(archetypeId: EnemyArchetypeId): EnemyDef {
  return ENEMIES[archetypeId];
}

export function getBossForAct(act: number): EnemyArchetypeId {
  if (act <= 1) return "boss_archon";
  if (act === 2) return "boss_colossus";
  return "boss_singularity";
}

export interface WaveEntry {
  archetypeId: EnemyArchetypeId;
  elite?: boolean;
}

export function getEncounterWaves(
  act: number,
  nodeType: "combat" | "elite" | "boss",
  floorInAct: number,
): WaveEntry[][] {
  if (nodeType === "boss") {
    const bossId = getBossForAct(act);
    return [[{ archetypeId: bossId }]];
  }

  if (nodeType === "elite") {
    if (act <= 1) {
      return [
        [
          { archetypeId: "bulwark", elite: true },
          { archetypeId: "acolyte" },
          { archetypeId: "sniper" },
        ],
        [{ archetypeId: "mortar", elite: true }, { archetypeId: "splitter" }],
      ];
    }
    if (act === 2) {
      return [
        [
          { archetypeId: "conduit", elite: true },
          { archetypeId: "bulwark" },
          { archetypeId: "sniper" },
        ],
        [
          { archetypeId: "weaver", elite: true },
          { archetypeId: "splitter" },
          { archetypeId: "mortar" },
        ],
      ];
    }
    return [
      [
        { archetypeId: "leech", elite: true },
        { archetypeId: "conduit" },
        { archetypeId: "bulwark" },
      ],
      [
        { archetypeId: "stalker", elite: true },
        { archetypeId: "mortar", elite: true },
        { archetypeId: "splitter" },
      ],
    ];
  }

  // Regular combat encounters scaled by Act and row
  if (act <= 1) {
    if (floorInAct <= 0) {
      // Friendly Act 1 Floor 1 opener: crisp win with dodging & combos
      return [
        [{ archetypeId: "acolyte" }, { archetypeId: "acolyte" }],
        [{ archetypeId: "acolyte" }, { archetypeId: "charger" }, { archetypeId: "sniper" }],
      ];
    }
    if (floorInAct % 2 === 1) {
      return [
        [{ archetypeId: "bulwark" }, { archetypeId: "acolyte" }],
        [{ archetypeId: "splitter" }, { archetypeId: "sniper" }],
      ];
    }
    return [
      [{ archetypeId: "acolyte" }, { archetypeId: "charger" }, { archetypeId: "splitter" }],
      [{ archetypeId: "sniper" }, { archetypeId: "mortar" }, { archetypeId: "bulwark" }],
    ];
  }
  if (act === 2) {
    return [
      [{ archetypeId: "bulwark" }, { archetypeId: "conduit" }, { archetypeId: "acolyte" }],
      [{ archetypeId: "splitter" }, { archetypeId: "mortar" }, { archetypeId: "stalker" }],
    ];
  }
  return [
    [{ archetypeId: "leech" }, { archetypeId: "bulwark" }, { archetypeId: "conduit" }],
    [{ archetypeId: "splitter" }, { archetypeId: "weaver" }, { archetypeId: "mortar" }],
  ];
}
