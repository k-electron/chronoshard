import { type SeededRng, pickOne } from "../rng";
import type { EventDef } from "../types";

export const EVENTS: readonly EventDef[] = [
  {
    id: "fractured_altar",
    title: "The Fractured Altar",
    flavor:
      "A floating prism hums beside a basin of liquid seconds. It offers power to anyone willing to bleed time.",
    accentColor: "#c084fc",
    choices: [
      {
        id: "blood_prism",
        label: "Offer Vitality",
        description: "Lose 18 HP. Claim a Mythic Prism Relic.",
        costLabel: "-18 HP",
        requiresMinHp: 19,
        effect: { hpDelta: -18, addRelicRarity: "mythic" },
      },
      {
        id: "mend_basin",
        label: "Drink the Stillness",
        description: "Restore 35% of your Max HP.",
        effect: { healPercent: 0.35 },
      },
      {
        id: "shatter_altar",
        label: "Harvest Shards",
        description: "Gain 65 Gold and leave.",
        effect: { goldDelta: 65 },
      },
    ],
  },
  {
    id: "time_broker",
    title: "The Clockwork Broker",
    flavor:
      "A masked courier pauses between ticks, spreading three crystalline vouchers across an obsidian tray.",
    accentColor: "#f59e0b",
    choices: [
      {
        id: "buy_rare_relic",
        label: "Acquire Rare Relic",
        description: "Spend 70 Gold for a Rare Prism Relic.",
        costLabel: "-70 Gold",
        requiresGold: 70,
        effect: { goldDelta: -70, addRelicRarity: "rare" },
      },
      {
        id: "trim_deck",
        label: "Burn Excess Memory",
        description: "Purge a random un-upgraded card and gain 30 Gold.",
        effect: { purgeRandomCard: true, goldDelta: 30 },
      },
      {
        id: "walk_away",
        label: "Decline Politely",
        description: "Gain +10 Max Flux from conserving tempo.",
        effect: { maxFluxDelta: 10 },
      },
    ],
  },
  {
    id: "mirror_duel",
    title: "Echo in the Glass",
    flavor:
      "Your reflection steps out of a tall mirror, holding a brighter version of your own deck.",
    accentColor: "#38bdf8",
    choices: [
      {
        id: "sync_reflection",
        label: "Synchronize",
        description: "Upgrade a random card in your deck.",
        effect: { upgradeRandomCard: true },
      },
      {
        id: "absorb_shard",
        label: "Absorb Rare Aspect",
        description: "Add a random Rare card and lose 8 HP.",
        costLabel: "-8 HP",
        requiresMinHp: 9,
        effect: { hpDelta: -8, addCardRarity: "rare" },
      },
    ],
  },
  {
    id: "gilded_roulette",
    title: "The Pendulum Wager",
    flavor:
      "A brass pendulum hangs over two plates: gold or fracture. The house lets you nudge the swing once.",
    accentColor: "#facc15",
    choices: [
      {
        id: "take_wager",
        label: "Wager Time (60% Win)",
        description: "Win 110 Gold + Rare Relic, or lose 16 HP.",
        effect: {
          gambleWinChance: 0.6,
          gambleWinGold: 110,
          gambleWinRelic: "rare",
          gambleLoseHp: 16,
        },
      },
      {
        id: "take_ante",
        label: "Pocket the Ante",
        description: "Safely claim 45 Gold.",
        effect: { goldDelta: 45 },
      },
    ],
  },
  {
    id: "furnace_shrine",
    title: "Ash & Amber Shrine",
    flavor:
      "Heat ripples slowly upward like honey. Forged weapons left here hum with residual momentum.",
    accentColor: "#f97316",
    choices: [
      {
        id: "temper_card",
        label: "Temper Arsenal",
        description: "Upgrade a random card and lose 6 HP.",
        costLabel: "-6 HP",
        requiresMinHp: 7,
        effect: { hpDelta: -6, upgradeRandomCard: true },
      },
      {
        id: "kindle_vitality",
        label: "Kindle Core",
        description: "Gain +14 Max HP and heal 14 HP.",
        effect: { maxHpDelta: 14, hpDelta: 14 },
      },
      {
        id: "take_pyro_rare",
        label: "Claim Cinder Scroll",
        description: "Add a random Common relic.",
        effect: { addRelicRarity: "common" },
      },
    ],
  },
  {
    id: "silent_vault_door",
    title: "The Unwound Vault",
    flavor: "A sealed door stands ajar by a millimeter. Inside, shards drift without gravity.",
    accentColor: "#22d3ee",
    choices: [
      {
        id: "pry_open",
        label: "Force the Seal",
        description: "Lose 12 HP to claim a Rare Relic & 40 Gold.",
        costLabel: "-12 HP",
        requiresMinHp: 13,
        effect: { hpDelta: -12, addRelicRarity: "rare", goldDelta: 40 },
      },
      {
        id: "salvage_outer",
        label: "Collect Outer Dust",
        description: "Gain 55 Gold and heal 10 HP.",
        effect: { goldDelta: 55, hpDelta: 10 },
      },
    ],
  },
  {
    id: "library_of_ticks",
    title: "Library of Missed Seconds",
    flavor:
      "Shelves stretch sideways into frozen fog. Each book holds a single decision you haven't made yet.",
    accentColor: "#818cf8",
    choices: [
      {
        id: "study_mythic",
        label: "Read the Forbidden Folio",
        description: "Add a Mythic card, lose 12 Max HP.",
        costLabel: "-12 Max HP",
        requiresMinHp: 13,
        effect: { maxHpDelta: -12, addCardRarity: "mythic" },
      },
      {
        id: "read_tactics",
        label: "Study Timing",
        description: "Upgrade a random card and restore 15% HP.",
        effect: { upgradeRandomCard: true, healPercent: 0.15 },
      },
      {
        id: "discard_page",
        label: "Tear Out Noise",
        description: "Purge a random card from your deck.",
        effect: { purgeRandomCard: true },
      },
    ],
  },
  {
    id: "emerald_spring",
    title: "The Warden's Spring",
    flavor:
      "Clear emerald water ticks upward in reverse droplets, knitting cracked glass back together.",
    accentColor: "#34d399",
    choices: [
      {
        id: "bathe",
        label: "Restore Vessel",
        description: "Heal 45% Max HP.",
        effect: { healPercent: 0.45 },
      },
      {
        id: "bottled_echo",
        label: "Bottle the Flux",
        description: "Gain +18 Max Flux and +10 Max HP.",
        effect: { maxFluxDelta: 18, maxHpDelta: 10, hpDelta: 10 },
      },
    ],
  },
  {
    id: "prism_peddler",
    title: "The Prism Peddler",
    flavor:
      "A hooded clock-merchant unfurls a velvet rack of humming shards that bend your reflection.",
    accentColor: "#fbbf24",
    choices: [
      {
        id: "buy_relic",
        label: "Acquire Rare Relic",
        description: "Trade 55 Gold for a guaranteed Rare Prism Relic.",
        costLabel: "−55 Gold",
        requiresGold: 55,
        effect: { goldDelta: -55, addRelicRarity: "rare" },
      },
      {
        id: "buy_card",
        label: "Purchase Mythic Schematic",
        description: "Trade 45 Gold for a random Mythic card.",
        costLabel: "−45 Gold",
        requiresGold: 45,
        effect: { goldDelta: -45, addCardRarity: "mythic" },
      },
      {
        id: "decline",
        label: "Walk Past",
        description: "Pocket 15 stray Gold coins dropped beside the cart.",
        effect: { goldDelta: 15 },
      },
    ],
  },
  {
    id: "shattered_chronometer",
    title: "Shattered Chronometer",
    flavor:
      "A colossal brass pendulum hangs frozen mid-swing. Dust drifts upward toward its cracked face.",
    accentColor: "#38bdf8",
    choices: [
      {
        id: "wind_spring",
        label: "Wind the Mainspring",
        description: "Upgrade a random card and gain +12 Max Flux.",
        effect: { upgradeRandomCard: true, maxFluxDelta: 12 },
      },
      {
        id: "salvage_gears",
        label: "Salvage Brass Gears",
        description: "Gain +45 Gold at the cost of 10 HP.",
        costLabel: "−10 HP",
        requiresMinHp: 15,
        effect: { goldDelta: 45, hpDelta: -10 },
      },
    ],
  },
  {
    id: "crucible_of_cinders",
    title: "Crucible of Cinders",
    flavor:
      "White-hot embers swirl inside a carved basalt chalice, whispering promises of volatile power.",
    accentColor: "#f97316",
    choices: [
      {
        id: "temper_deck",
        label: "Temper in Flame",
        description: "Purge 1 random card and upgrade 1 random card (costs 12 HP).",
        costLabel: "−12 HP",
        requiresMinHp: 18,
        effect: { purgeRandomCard: true, upgradeRandomCard: true, hpDelta: -12 },
      },
      {
        id: "warm_hands",
        label: "Rest by the Basin",
        description: "Restore 30% Max HP.",
        effect: { healPercent: 0.3 },
      },
    ],
  },
  {
    id: "aegis_monolith",
    title: "The Aegis Monolith",
    flavor:
      "Six emerald hexagons hover around an obsidian pillar, waiting to bind with a Warden's pulse.",
    accentColor: "#10b981",
    choices: [
      {
        id: "bind_monolith",
        label: "Bind the Barrier",
        description: "Gain +18 Max HP and heal 20 HP.",
        effect: { maxHpDelta: 18, hpDelta: 20 },
      },
      {
        id: "claim_shard",
        label: "Shatter for Fortune",
        description: "55% chance to win a Mythic Relic; else lose 16 HP.",
        costLabel: "55% Gamble",
        requiresMinHp: 20,
        effect: { gambleWinChance: 0.55, gambleWinRelic: "mythic", gambleLoseHp: 16 },
      },
    ],
  },
];

export function pickRandomEvent(rng: SeededRng, excludeIds: readonly string[] = []): EventDef {
  const pool = EVENTS.filter((e) => !excludeIds.includes(e.id));
  if (pool.length === 0) return pickOne(EVENTS, rng);
  return pickOne(pool, rng);
}
