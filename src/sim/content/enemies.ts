import type { EnemyArchetypeId, EnemyDef } from "../types";

export const ENEMIES: Record<EnemyArchetypeId, EnemyDef> = {
  // ── 8 REGULAR / ELITE ARCHETYPES ──────────────────────────────────────────
  acolyte: {
    id: "acolyte",
    name: "Shard Acolyte",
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
    color: "#f43f5e",
    accentColor: "#fda4af",
  },
  sniper: {
    id: "sniper",
    name: "Glass Sniper",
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
    color: "#a855f7",
    accentColor: "#e9d5ff",
  },
  charger: {
    id: "charger",
    name: "Chrono Charger",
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
    color: "#ef4444",
    accentColor: "#fca5a5",
  },
  mortar: {
    id: "mortar",
    name: "Pyre Mortar",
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
    color: "#f97316",
    accentColor: "#fed7aa",
  },
  prism: {
    id: "prism",
    name: "Prism Sentinel",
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
    color: "#06b6d4",
    accentColor: "#a5f3fc",
  },
  stalker: {
    id: "stalker",
    name: "Rift Stalker",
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
    color: "#ec4899",
    accentColor: "#fbcfe8",
  },
  weaver: {
    id: "weaver",
    name: "Loom Weaver",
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
    color: "#8b5cf6",
    accentColor: "#ddd6fe",
  },
  leech: {
    id: "leech",
    name: "Entropy Leech",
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
    color: "#14b8a6",
    accentColor: "#99f6e4",
  },

  bulwark: {
    id: "bulwark",
    name: "Aegis Bulwark",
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
    color: "#10b981",
    accentColor: "#6ee7b7",
  },
  splitter: {
    id: "splitter",
    name: "Prism Splitter",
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
    color: "#06b6d4",
    accentColor: "#a5f3fc",
  },
  conduit: {
    id: "conduit",
    name: "Rift Conduit",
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
    color: "#a855f7",
    accentColor: "#e9d5ff",
  },
  shardling: {
    id: "shardling",
    name: "Prism Shardling",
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
    color: "#67e8f9",
    accentColor: "#f0f9ff",
  },

  // ── 3 MULTI-PHASE ACT BOSSES ─────────────────────────────────────────────
  boss_archon: {
    id: "boss_archon",
    name: "Glass Archon",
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
    color: "#38bdf8",
    accentColor: "#e0f2fe",
  },
  boss_colossus: {
    id: "boss_colossus",
    name: "Furnace Colossus",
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
    color: "#f97316",
    accentColor: "#fef08a",
  },
  boss_singularity: {
    id: "boss_singularity",
    name: "Singularity Prime",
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
    color: "#c084fc",
    accentColor: "#f0abfc",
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
