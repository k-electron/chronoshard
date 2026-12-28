import { createArena, stepArena } from "./arena";
import { getEnemyDef } from "./content/enemies";
import { createRelicInstance } from "./content/relics";
import { generateAllActMaps } from "./mapGen";
import { createRng, deriveSeed, hashSeed } from "./rng";
import type {
  CardInstance,
  EnemyArchetypeId,
  EnemyEntity,
  InputState,
  RunState,
  SanctumSave,
  TutorialObjective,
  TutorialStageId,
  TutorialState,
} from "./types";
import { ARENA_HEIGHT, ARENA_WIDTH, PLAYER_RADIUS, TIME_SCALE_SLOW } from "./types";

export const TUTORIAL_STAGE_COUNT = 7;

interface StageMeta {
  readonly id: TutorialStageId;
  readonly title: string;
  readonly subtitle: string;
  readonly mechanicTip: string;
  readonly objectives: readonly { id: string; label: string }[];
}

const STAGE_META: readonly StageMeta[] = [
  {
    id: "time_dilation",
    title: "Kinetic Time Dilation",
    subtitle: "Stand still to slow time to 5%. Move with WASD to flow time and reach the Beacon.",
    mechanicTip:
      "Time moves ONLY when you do — pause in 5% slow-mo to read bullets and plan casts.",
    objectives: [
      { id: "aim_slow", label: "Observe 5% slow-mo" },
      { id: "reach_beacon", label: "Move (WASD) into the Chrono Beacon" },
    ],
  },
  {
    id: "flux_casting",
    title: "Flux & Casting Cards",
    subtitle: "Press 1–4 or Click a card tile to spend Flux energy and shatter the constructs.",
    mechanicTip:
      "Flux regenerates even in slow-mo. Casts briefly accelerate time for kinetic punch.",
    objectives: [
      { id: "cast_2", label: "Cast 2 cards (1–4 or Click)" },
      { id: "clear_dummies", label: "Defeat both Training Constructs" },
    ],
  },
  {
    id: "dash_graze",
    title: "Phase Dash & Graze",
    subtitle: "Press SPACE to Phase Dash (i-frames). Skim past enemy orbs to Graze for +Flux!",
    mechanicTip: "Near-misses inside your cyan aura ring trigger GRAZE: +10 Flux and +1 Combo.",
    objectives: [
      { id: "dash_once", label: "Phase Dash (SPACE / Shift)" },
      { id: "graze_once", label: "Graze an enemy projectile" },
    ],
  },
  {
    id: "aegis_telegraphs",
    title: "Telegraphs & Aegis Shield",
    subtitle: "Watch red fill rings before impacts. Cast an Aegis card to raise Shield!",
    mechanicTip:
      "Absorbing a full hit with Aegis triggers REPRISAL — an emerald counter-shockwave.",
    objectives: [
      { id: "gain_aegis", label: "Cast an Aegis card for Shield" },
      { id: "block_or_clear", label: "Block a hit with Aegis or defeat a foe" },
    ],
  },
  {
    id: "reactions",
    title: "Statuses & Elemental Reactions",
    subtitle: "Combine Stasis + Chrono/Kinetic (Shatter) or Fracture + Pyro (Meltdown)!",
    mechanicTip: "Scorch + Chrono triggers Thermal Shock, dealing burst damage and refunding Flux.",
    objectives: [
      { id: "trigger_reaction", label: "Trigger an Elemental Reaction" },
      { id: "kill_one", label: "Defeat a Construct" },
    ],
  },
  {
    id: "relic_cascade",
    title: "Prism Relic Cascade (Order!)",
    subtitle:
      "Move Hourglass Heart (+Mult) LEFT of Diamond Clock (×Mult), then cast a Chrono card!",
    mechanicTip: "Relics fire strictly left → right: +0.85 THEN ×1.65 beats ×1.65 THEN +0.85!",
    objectives: [
      { id: "reorder_relics", label: "Move Hourglass Heart left of Diamond Clock" },
      { id: "cast_boosted", label: "Cast a Chrono card to unleash cascade" },
    ],
  },
  {
    id: "graduation",
    title: "Crucible Graduation",
    subtitle: "Put it all together! Press R anytime to Cycle Hand (15 Flux) for fresh cards.",
    mechanicTip:
      "Chain slow-mo, grazing, reactions, and your ordered Relic Rack to clear the squad.",
    objectives: [{ id: "clear_squad", label: "Defeat all 3 Crucible foes" }],
  },
];

// Track brief celebration pause between stages cleanly via WeakMap so TutorialState stays flat JSON
const stageAdvanceTimers = new WeakMap<RunState, number>();

function makeTutorialCard(run: RunState, defId: string, upgraded = false): CardInstance {
  run.nextCardUid += 1;
  return { uid: `tc_${run.nextCardUid}`, defId, upgraded };
}

function makeTutorialEnemy(
  id: string,
  archetypeId: EnemyArchetypeId,
  x: number,
  y: number,
  hpOverride: number,
  attackCooldown: number,
  projectileSpeedOverride?: number,
  projectileDamageOverride?: number,
): EnemyEntity {
  const def = getEnemyDef(archetypeId);
  return {
    id,
    archetypeId,
    name: def.name,
    isBoss: false,
    isElite: false,
    x,
    y,
    vx: 0,
    vy: 0,
    radius: def.radius,
    hp: hpOverride,
    maxHp: hpOverride,
    shield: 0,
    speed: def.speed * 0.55,
    contactDamage: Math.min(8, def.contactDamage),
    projectileDamage: projectileDamageOverride ?? Math.min(9, def.projectileDamage),
    projectileSpeed: projectileSpeedOverride ?? def.projectileSpeed,
    aiState: "move",
    stateTimer: 0.6,
    attackCooldown,
    telegraphTimer: 0,
    telegraphDuration: def.telegraphDuration,
    telegraphType: def.telegraphType,
    telegraphAngle: Math.PI,
    telegraphX: x,
    telegraphY: y,
    telegraphRadius: 76,
    phase: 1,
    facingAngle: Math.PI,
    hitFlash: 0,
    scorchTickTimer: 0,
    reactionCooldown: 0,
    statuses: { fracture: 0, scorch: 0, scorchStacks: 0, stasis: 0 },
    moveSeed: 0.4,
    orbitDir: 1,
  };
}

function buildObjectives(meta: StageMeta): TutorialObjective[] {
  return meta.objectives.map((o) => ({ id: o.id, label: o.label, done: false }));
}

export function createTutorialRun(save?: SanctumSave): RunState {
  const seed = hashSeed("CHRONO_CRUCIBLE_TUTORIAL");
  const mapsByAct = generateAllActMaps(seed, null);
  const outerRng = createRng(deriveSeed(seed, "tutorial_outer"));

  const meta0 = STAGE_META[0] as StageMeta;
  const tutorial: TutorialState = {
    stageIndex: 0,
    stageId: meta0.id,
    totalStages: TUTORIAL_STAGE_COUNT,
    title: meta0.title,
    subtitle: meta0.subtitle,
    mechanicTip: meta0.mechanicTip,
    objectives: buildObjectives(meta0),
    completed: false,
    rewardGranted: save?.tutorialCompleted === true,
    reorderedInStage6: false,
    castAfterReorderInStage6: false,
    stageElapsed: 0,
  };

  const run: RunState = {
    seed,
    mode: "tutorial",
    dailyDate: null,
    dailyModifier: null,
    aspect: "chronomancer",
    ascension: 0,
    act: 1,
    floor: 1,
    maxActs: 1,
    screen: "combat",
    map: mapsByAct[0] as NonNullable<(typeof mapsByAct)[number]>,
    mapsByAct,
    visitedNodeIds: [],
    currentNodeId: null,
    hp: 100,
    maxHp: 100,
    maxFlux: 120,
    fluxRegen: 22,
    speed: 270,
    gold: 0,
    deck: [],
    relics: [],
    arena: null,
    reward: null,
    currentEvent: null,
    vaultRelics: [],
    forgeActionsLeft: 0,
    score: 0,
    startTimeMs: 0,
    durationMs: 0,
    won: false,
    enemiesSlain: 0,
    elitesSlain: 0,
    bossesSlain: 0,
    maxCombo: 0,
    maxHit: 0,
    reactionsTriggered: 0,
    pendingEvents: [],
    lastEventResult: null,
    causeOfEnd: "",
    rngState: outerRng.getState(),
    nextCardUid: 0,
    nextRelicUid: 0,
    metaDamageBonusPct: 0,
    metaGoldBonusPct: 0,
    metaDustBonusPct: 0,
    summary: null,
    tutorial,
  };

  setupTutorialStage(run, 0);
  return run;
}

export function setupTutorialStage(run: RunState, stageIndex: number): void {
  const clampedIdx = Math.max(0, Math.min(TUTORIAL_STAGE_COUNT - 1, stageIndex));
  const meta = STAGE_META[clampedIdx] as StageMeta;
  const rng = createRng(deriveSeed(run.seed, `stage_${clampedIdx}`));

  run.floor = clampedIdx + 1;
  run.hp = run.maxHp;
  stageAdvanceTimers.delete(run);

  if (run.tutorial) {
    run.tutorial.stageIndex = clampedIdx;
    run.tutorial.stageId = meta.id;
    run.tutorial.title = meta.title;
    run.tutorial.subtitle = meta.subtitle;
    run.tutorial.mechanicTip = meta.mechanicTip;
    run.tutorial.objectives = buildObjectives(meta);
    run.tutorial.reorderedInStage6 = false;
    run.tutorial.castAfterReorderInStage6 = false;
    run.tutorial.stageElapsed = 0;
  }

  // Curated deck & relic rack per stage
  let handDefs: string[] = ["shard_bolt", "time_splinter", "prism_lance", "cinder_shot"];
  let reserveDefs: string[] = ["shard_bolt", "bastion_pulse", "cryo_prism", "flame_sweep"];

  if (clampedIdx === 3) {
    handDefs = ["bastion_pulse", "ward_nova", "aegis_dart", "shard_bolt"];
    reserveDefs = ["aegis_reflector", "bastion_pulse", "shield_slam", "shard_bolt"];
  } else if (clampedIdx === 4) {
    handDefs = ["stasis_snare", "fracture_wave", "cinder_shot", "shard_bolt"];
    reserveDefs = ["cryo_prism", "cinder_catalyst", "thermal_arc", "shatter_lance"];
  } else if (clampedIdx === 5) {
    handDefs = ["shard_bolt", "prism_lance", "time_splinter", "chronoshard_nova"];
    reserveDefs = ["cryo_prism", "shard_bolt", "prism_lance", "temporal_surge"];
  } else if (clampedIdx === 6) {
    handDefs = ["cryo_prism", "cinder_catalyst", "bastion_pulse", "prism_lance"];
    reserveDefs = ["fracture_wave", "thermal_arc", "shatter_lance", "flux_siphon"];
  }

  run.deck = [...handDefs, ...reserveDefs].map((id) => makeTutorialCard(run, id));

  if (clampedIdx === 5) {
    // Deliberately suboptimal order: ×1.65 BEFORE +0.85 so player feels the L->R reorder difference!
    run.nextRelicUid += 1;
    const diamond = createRelicInstance(`tr_${run.nextRelicUid}`, "diamond_clock", rng, "mythic");
    run.nextRelicUid += 1;
    const hourglass = createRelicInstance(`tr_${run.nextRelicUid}`, "hourglass_heart", rng, "rare");
    run.relics = [diamond, hourglass];
  } else if (clampedIdx === 6) {
    // Optimal order for graduation battle + resonance_core to reward reactions
    run.nextRelicUid += 1;
    const hourglass = createRelicInstance(`tr_${run.nextRelicUid}`, "hourglass_heart", rng, "rare");
    run.nextRelicUid += 1;
    const diamond = createRelicInstance(`tr_${run.nextRelicUid}`, "diamond_clock", rng, "mythic");
    run.nextRelicUid += 1;
    const resonance = createRelicInstance(`tr_${run.nextRelicUid}`, "resonance_core", rng, "rare");
    run.relics = [hourglass, diamond, resonance];
  } else {
    run.nextRelicUid += 1;
    run.relics = [createRelicInstance(`tr_${run.nextRelicUid}`, "chrono_quartz", rng, "common")];
  }

  const arena = createArena({
    runSeed: run.seed + clampedIdx * 97,
    act: 1,
    floorInAct: 0,
    nodeType: "combat",
    ascension: 0,
    hp: run.maxHp,
    maxHp: run.maxHp,
    maxFlux: run.maxFlux,
    fluxRegen: run.fluxRegen,
    speed: run.speed,
    deck: run.deck,
    relics: run.relics,
    dailyModifierId: null,
    metaDamageBonusPct: 0,
  });

  // Override arena cleanly for curated guided tutorial setup
  arena.isTutorial = true;
  arena.wave = 0;
  arena.maxWaves = 1;
  arena.hand = run.deck.slice(0, 4).map((c) => ({ ...c }));
  arena.drawPile = run.deck.slice(4).map((c) => ({ ...c }));
  arena.discardPile = [];
  arena.exhaustPile = [];
  arena.projectiles = [];
  arena.hazards = [];
  arena.pickups = [];
  arena.tutorialBeacon = null;
  arena.timeScale = TIME_SCALE_SLOW;
  arena.targetTimeScale = TIME_SCALE_SLOW;
  arena.player.x = clampedIdx === 0 ? 310 : 280;
  arena.player.y = ARENA_HEIGHT * 0.5;
  arena.player.radius = PLAYER_RADIUS;
  arena.player.flux = run.maxFlux;
  arena.player.aegis = 0;
  arena.player.invulnTimer = 0.6;
  arena.pillars =
    clampedIdx === 6
      ? [
          { id: "tp_1", x: 560, y: 200, radius: 28, height: 56 },
          { id: "tp_2", x: 560, y: 480, radius: 28, height: 56 },
        ]
      : [];

  switch (clampedIdx) {
    case 0: {
      // Time Dilation Beacon stage
      arena.tutorialBeacon = {
        x: 780,
        y: ARENA_HEIGHT * 0.5,
        radius: 54,
        label: "CHRONO BEACON",
      };
      // One calm orbiting enemy so player can watch bullets crawl at 5% speed!
      const orbiter = makeTutorialEnemy("tut_orb", "acolyte", 780, 180, 999, 1.8, 170, 5);
      orbiter.speed = 35;
      arena.enemies = [orbiter];
      break;
    }
    case 1: {
      // Flux & Casting Cards
      const c1 = makeTutorialEnemy("tut_c1", "acolyte", 760, 250, 38, 99, 180, 4);
      const c2 = makeTutorialEnemy("tut_c2", "acolyte", 760, 430, 38, 99, 180, 4);
      c1.speed = 0;
      c2.speed = 0;
      arena.enemies = [c1, c2];
      break;
    }
    case 2: {
      // Dash & Graze
      const shooter = makeTutorialEnemy(
        "tut_g1",
        "acolyte",
        820,
        ARENA_HEIGHT * 0.5,
        160,
        0.7,
        195,
        6,
      );
      shooter.speed = 18;
      arena.enemies = [shooter];
      break;
    }
    case 3: {
      // Aegis & Telegraphs
      const mortar = makeTutorialEnemy("tut_a1", "mortar", 800, 250, 75, 0.9, 200, 10);
      const acolyte = makeTutorialEnemy("tut_a2", "acolyte", 820, 440, 55, 1.4, 210, 8);
      arena.enemies = [mortar, acolyte];
      break;
    }
    case 4: {
      // Statuses & Elemental Reactions
      const r1 = makeTutorialEnemy("tut_r1", "acolyte", 720, 270, 95, 3.6, 180, 6);
      const r2 = makeTutorialEnemy("tut_r2", "acolyte", 720, 410, 95, 4.2, 180, 6);
      r1.speed = 24;
      r2.speed = 24;
      arena.enemies = [r1, r2];
      break;
    }
    case 5: {
      // Prism Relic Cascade (L -> R Order)
      const prism = makeTutorialEnemy("tut_p1", "prism", 760, ARENA_HEIGHT * 0.5, 150, 99, 180, 4);
      prism.speed = 0;
      arena.enemies = [prism];
      break;
    }
    case 6: {
      // Graduation Squad
      arena.enemies = [
        makeTutorialEnemy("tut_f1", "acolyte", 820, 200, 48, 2.0, 240, 8),
        makeTutorialEnemy("tut_f2", "charger", 840, ARENA_HEIGHT * 0.5, 60, 2.2, 260, 10),
        makeTutorialEnemy("tut_f3", "sniper", 860, 490, 42, 2.4, 380, 11),
      ];
      break;
    }
  }

  // Clamp center reference just in case
  if (arena.player.x > ARENA_WIDTH - 60) arena.player.x = ARENA_WIDTH - 60;
  run.arena = arena;
}

function markObjective(tut: TutorialState, id: string): void {
  const obj = tut.objectives.find((o) => o.id === id);
  if (obj && !obj.done) obj.done = true;
}

export function notifyTutorialRelicReorder(run: RunState): void {
  if (run.mode !== "tutorial" || !run.tutorial || run.tutorial.stageIndex !== 5) return;
  const heartIdx = run.relics.findIndex((r) => r.defId === "hourglass_heart");
  const clockIdx = run.relics.findIndex((r) => r.defId === "diamond_clock");
  if (heartIdx >= 0 && clockIdx >= 0 && heartIdx < clockIdx) {
    run.tutorial.reorderedInStage6 = true;
    markObjective(run.tutorial, "reorder_relics");
  }
}

export function advanceTutorialStage(run: RunState): void {
  if (run.mode !== "tutorial" || !run.tutorial) return;
  const tut = run.tutorial;
  if (tut.stageIndex + 1 >= TUTORIAL_STAGE_COUNT) {
    tut.completed = true;
    for (const o of tut.objectives) o.done = true;
    stageAdvanceTimers.delete(run);
    run.won = true;
    return;
  }
  setupTutorialStage(run, tut.stageIndex + 1);
  if (run.arena) {
    run.arena.events.push({
      type: "tutorialStep",
      stageIndex: tut.stageIndex,
      title: tut.title,
      completed: false,
    });
  }
}

export function stepTutorialRun(run: RunState, input: InputState, realDt: number): void {
  const tut = run.tutorial;
  const arena = run.arena;
  if (!tut || !arena || tut.completed) return;

  const clampedDt = Math.max(0, Math.min(0.05, realDt));
  tut.stageElapsed += clampedDt;
  run.durationMs += Math.round(clampedDt * 1000);

  const prevCastCount = arena.cardsCastCount;
  const prevAegis = arena.player.aegis;

  stepArena(arena, input, realDt, run.relics);

  // Never let tutorial end in defeat or prematurely auto-clear Stage 0
  if (arena.failed) {
    arena.failed = false;
    arena.player.hp = 25;
    arena.player.aegis = 20;
  }
  run.hp = arena.player.hp;
  run.reactionsTriggered = Math.max(run.reactionsTriggered, arena.reactionsTriggered);
  if (arena.maxHitInArena > run.maxHit) run.maxHit = arena.maxHitInArena;

  // Evaluate objectives per stage
  switch (tut.stageIndex) {
    case 0: {
      if (tut.stageElapsed >= 0.35 && arena.timeScale < 0.45) {
        markObjective(tut, "aim_slow");
      }
      if (arena.tutorialBeacon) {
        const d = Math.hypot(
          arena.player.x - arena.tutorialBeacon.x,
          arena.player.y - arena.tutorialBeacon.y,
        );
        if (d <= arena.tutorialBeacon.radius + arena.player.radius * 0.6) {
          markObjective(tut, "aim_slow");
          markObjective(tut, "reach_beacon");
        }
      }
      break;
    }
    case 1: {
      if (arena.cardsCastCount >= 2) markObjective(tut, "cast_2");
      if (arena.enemies.length === 0) markObjective(tut, "clear_dummies");
      break;
    }
    case 2: {
      if (arena.player.dashCount >= 1) markObjective(tut, "dash_once");
      if (arena.player.grazedCount >= 1) markObjective(tut, "graze_once");
      break;
    }
    case 3: {
      if (
        arena.player.aegis > prevAegis ||
        arena.events.some((e) => e.type === "cardCast" && e.element === "aegis")
      ) {
        markObjective(tut, "gain_aegis");
      }
      if (
        arena.events.some((e) => e.type === "playerHurt" && e.blocked > 0) ||
        arena.killsInArena >= 1
      ) {
        markObjective(tut, "block_or_clear");
      }
      break;
    }
    case 4: {
      if (arena.reactionsTriggered >= 1) markObjective(tut, "trigger_reaction");
      if (arena.killsInArena >= 1) markObjective(tut, "kill_one");
      break;
    }
    case 5: {
      notifyTutorialRelicReorder(run);
      if (
        tut.reorderedInStage6 &&
        arena.cardsCastCount > prevCastCount &&
        arena.events.some((e) => e.type === "cardCast" && e.element === "chrono")
      ) {
        tut.castAfterReorderInStage6 = true;
        markObjective(tut, "cast_boosted");
      }
      break;
    }
    case 6: {
      if (arena.enemies.length === 0) markObjective(tut, "clear_squad");
      break;
    }
  }

  // Keep player topped up with Flux inside tutorial stages so nobody gets stuck waiting
  if (arena.player.flux < 25) {
    arena.player.flux = Math.min(arena.player.maxFlux, arena.player.flux + clampedDt * 20);
  }

  // Respawn target dummy in Stage 5 if killed before player finishes reordering
  if (tut.stageIndex === 5 && arena.enemies.length === 0 && !tut.objectives.every((o) => o.done)) {
    const respawned = makeTutorialEnemy(
      "tut_p1_re",
      "prism",
      760,
      ARENA_HEIGHT * 0.5,
      150,
      99,
      180,
      4,
    );
    respawned.speed = 0;
    arena.cleared = false;
    arena.enemies.push(respawned);
  }

  // Advance after brief celebration pause once all objectives complete
  const allDone = tut.objectives.every((o) => o.done);
  if (allDone) {
    const existing = stageAdvanceTimers.get(run);
    if (existing === undefined) {
      stageAdvanceTimers.set(run, 0.75);
      arena.events.push({
        type: "tutorialStep",
        stageIndex: tut.stageIndex,
        title: tut.title,
        completed: true,
      });
    } else {
      const next = existing - clampedDt;
      if (next <= 0) {
        stageAdvanceTimers.delete(run);
        advanceTutorialStage(run);
      } else {
        stageAdvanceTimers.set(run, next);
      }
    }
  }
}
