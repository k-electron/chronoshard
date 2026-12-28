import { type SeededRng, pickOne } from "../rng";
import type { EventDef } from "../types";

export const EVENTS: readonly EventDef[] = [
  {
    id: "fractured_altar",
    title: "Rust Shrine",
    flavor:
      "A squat brass basin collects oil one slow drop at a time. A plate nailed to it reads: PAY FIRST.",
    accentColor: "#9b4dca",
    choices: [
      {
        id: "blood_prism",
        label: "Pay the Blood Toll",
        description: "Lose 18 HP. Grab a Mythic Gear piece.",
        costLabel: "-18 HP",
        requiresMinHp: 19,
        effect: { hpDelta: -18, addRelicRarity: "mythic" },
      },
      {
        id: "mend_basin",
        label: "Patch Up",
        description: "Restore 35% of your Max HP.",
        effect: { healPercent: 0.35 },
      },
      {
        id: "shatter_altar",
        label: "Pry Off the Brass",
        description: "Take 65 Gold and bolt.",
        effect: { goldDelta: 65 },
      },
    ],
  },
  {
    id: "time_broker",
    title: "Back-Alley Peddler",
    flavor: "A hunched wrench-dealer pops open a trench coat lined with ticking parts. No refunds.",
    accentColor: "#e69c2e",
    choices: [
      {
        id: "buy_rare_relic",
        label: "Buy Rare Gear",
        description: "Spend 70 Gold for a Rare Gear piece.",
        costLabel: "-70 Gold",
        requiresGold: 70,
        effect: { goldDelta: -70, addRelicRarity: "rare" },
      },
      {
        id: "trim_deck",
        label: "Scrap a Spare Card",
        description: "Trash a random un-upgraded card and pocket 30 Gold.",
        effect: { purgeRandomCard: true, goldDelta: 30 },
      },
      {
        id: "walk_away",
        label: "Pocket a Battery",
        description: "Gain +10 Max Flux.",
        effect: { maxFluxDelta: 10 },
      },
    ],
  },
  {
    id: "mirror_duel",
    title: "Cracked Mirror",
    flavor:
      "Your reflection blinks a half-second late and hands you a cleaner version of your gun.",
    accentColor: "#4ec5d4",
    choices: [
      {
        id: "sync_reflection",
        label: "Swap Parts",
        description: "Upgrade a random card in your deck.",
        effect: { upgradeRandomCard: true },
      },
      {
        id: "absorb_shard",
        label: "Reach Through Glass",
        description: "Add a random Rare card. Lose 8 HP.",
        costLabel: "-8 HP",
        requiresMinHp: 9,
        effect: { hpDelta: -8, addCardRarity: "rare" },
      },
    ],
  },
  {
    id: "gilded_roulette",
    title: "The Coin Drop",
    flavor: "Two steel cups sit under a stopped pendulum. Rigged? Probably. Still beats begging.",
    accentColor: "#fae166",
    choices: [
      {
        id: "take_wager",
        label: "Call the Drop (60%)",
        description: "Win 110 Gold + Rare Gear, or lose 16 HP.",
        effect: {
          gambleWinChance: 0.6,
          gambleWinGold: 110,
          gambleWinRelic: "rare",
          gambleLoseHp: 16,
        },
      },
      {
        id: "take_ante",
        label: "Sweep the Ante",
        description: "Take 45 Gold and walk.",
        effect: { goldDelta: 45 },
      },
    ],
  },
  {
    id: "furnace_shrine",
    title: "Hot Boiler",
    flavor:
      "The pressure gauge sits deep in the red. Good place to temper steel — if you keep your fingers.",
    accentColor: "#e05828",
    choices: [
      {
        id: "temper_card",
        label: "Shove One In",
        description: "Upgrade a random card. Lose 6 HP.",
        costLabel: "-6 HP",
        requiresMinHp: 7,
        effect: { hpDelta: -6, upgradeRandomCard: true },
      },
      {
        id: "kindle_vitality",
        label: "Weld Extra Plate",
        description: "Gain +14 Max HP and heal 14 HP.",
        effect: { maxHpDelta: 14, hpDelta: 14 },
      },
      {
        id: "take_pyro_rare",
        label: "Raid the Toolbox",
        description: "Take a random Common Gear piece.",
        effect: { addRelicRarity: "common" },
      },
    ],
  },
  {
    id: "silent_vault_door",
    title: "Jammed Hatch",
    flavor:
      "The lock sheared clean off years ago. Inside, brass crates float half an inch off the floor.",
    accentColor: "#4ec5d4",
    choices: [
      {
        id: "pry_open",
        label: "Crowbar It Wide",
        description: "Lose 12 HP for Rare Gear & 40 Gold.",
        costLabel: "-12 HP",
        requiresMinHp: 13,
        effect: { hpDelta: -12, addRelicRarity: "rare", goldDelta: 40 },
      },
      {
        id: "salvage_outer",
        label: "Grab What's Loose",
        description: "Gain 55 Gold and heal 10 HP.",
        effect: { goldDelta: 55, hpDelta: 10 },
      },
    ],
  },
  {
    id: "library_of_ticks",
    title: "Foreman's Ledger",
    flavor:
      "Torn blueprints cover every desk. Half the notes are crossed out; the other half say RUN.",
    accentColor: "#e8e0cf",
    choices: [
      {
        id: "study_mythic",
        label: "Copy the Red Page",
        description: "Add a Mythic card, lose 12 Max HP.",
        costLabel: "-12 Max HP",
        requiresMinHp: 13,
        effect: { maxHpDelta: -12, addCardRarity: "mythic" },
      },
      {
        id: "read_tactics",
        label: "Check the Spec Sheet",
        description: "Upgrade a random card and heal 15% HP.",
        effect: { upgradeRandomCard: true, healPercent: 0.15 },
      },
      {
        id: "discard_page",
        label: "Toss Dead Weight",
        description: "Purge a random card from your deck.",
        effect: { purgeRandomCard: true },
      },
    ],
  },
  {
    id: "emerald_spring",
    title: "Coolant Cistern",
    flavor: "Bright green runoff bubbles through a cracked pipe. Smells awful, fixes dents fast.",
    accentColor: "#48a842",
    choices: [
      {
        id: "bathe",
        label: "Drink & Rinse",
        description: "Heal 45% Max HP.",
        effect: { healPercent: 0.45 },
      },
      {
        id: "bottled_echo",
        label: "Fill a Spare Flask",
        description: "Gain +18 Max Flux and +10 Max HP.",
        effect: { maxFluxDelta: 18, maxHpDelta: 10, hpDelta: 10 },
      },
    ],
  },
  {
    id: "prism_peddler",
    title: "Scrap Cart",
    flavor:
      "A mule-bot sleeps next to a wagon piled high with copper wire, glass lenses, and stolen tags.",
    accentColor: "#e69c2e",
    choices: [
      {
        id: "buy_relic",
        label: "Buy Rare Gear",
        description: "Trade 55 Gold for a Rare Gear piece.",
        costLabel: "−55 Gold",
        requiresGold: 55,
        effect: { goldDelta: -55, addRelicRarity: "rare" },
      },
      {
        id: "buy_card",
        label: "Buy Mythic Blueprint",
        description: "Trade 45 Gold for a random Mythic card.",
        costLabel: "−45 Gold",
        requiresGold: 45,
        effect: { goldDelta: -45, addCardRarity: "mythic" },
      },
      {
        id: "decline",
        label: "Kick the Loose Change",
        description: "Pocket 15 stray Gold.",
        effect: { goldDelta: 15 },
      },
    ],
  },
  {
    id: "shattered_chronometer",
    title: "Busted Clocktower",
    flavor: "A forty-foot bronze gear leans against the wall. One spring is still wound tight.",
    accentColor: "#4ec5d4",
    choices: [
      {
        id: "wind_spring",
        label: "Crank the Spring",
        description: "Upgrade a random card and +12 Max Flux.",
        effect: { upgradeRandomCard: true, maxFluxDelta: 12 },
      },
      {
        id: "salvage_gears",
        label: "Yank the Brass Out",
        description: "Gain +45 Gold, lose 10 HP.",
        costLabel: "−10 HP",
        requiresMinHp: 15,
        effect: { goldDelta: 45, hpDelta: -10 },
      },
    ],
  },
  {
    id: "crucible_of_cinders",
    title: "Smelting Pit",
    flavor:
      "Slag pops lazily in the trough below. Throw something dull in and something mean comes out.",
    accentColor: "#e05828",
    choices: [
      {
        id: "temper_deck",
        label: "Melt One, Forge One",
        description: "Purge 1 random card and upgrade 1 random card (−12 HP).",
        costLabel: "−12 HP",
        requiresMinHp: 18,
        effect: { purgeRandomCard: true, upgradeRandomCard: true, hpDelta: -12 },
      },
      {
        id: "warm_hands",
        label: "Rest by the Coal",
        description: "Restore 30% Max HP.",
        effect: { healPercent: 0.3 },
      },
    ],
  },
  {
    id: "aegis_monolith",
    title: "Riot Locker",
    flavor: "Six green steel lockers bolted to concrete. Five are welded shut. One rattles.",
    accentColor: "#48a842",
    choices: [
      {
        id: "bind_monolith",
        label: "Bolt On Extra Plate",
        description: "Gain +18 Max HP and heal 20 HP.",
        effect: { maxHpDelta: 18, hpDelta: 20 },
      },
      {
        id: "claim_shard",
        label: "Pop the Rattling Door",
        description: "55% chance at Mythic Gear; else lose 16 HP.",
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
