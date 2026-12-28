import {
  chooseEnemyTelegraph,
  computeSteeredVelocity,
  raycastToPillars,
  updateStuckDetector,
} from "./ai";
import { getAscensionModifiers } from "./content/ascension";
import { getCardDef, getCardStats } from "./content/cards";
import { type WaveEntry, getEncounterWaves, getEnemyDef } from "./content/enemies";
import { computeRelicAffixTotals, evaluateDamageCascade, triggerRelicEvent } from "./relicEngine";
import { type SeededRng, createRng, deriveSeed, shuffleInPlace } from "./rng";
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  type ArenaState,
  type CardInstance,
  type DamageBreakdown,
  type ElementType,
  type EnemyEntity,
  GRAZE_MARGIN,
  HAND_SIZE,
  type InputState,
  type MapNodeType,
  PLAYER_RADIUS,
  type Pillar,
  type PillarKind,
  type RelicInstance,
  type StatusType,
  TIME_SCALE_ACTIVE,
  TIME_SCALE_SLOW,
} from "./types";

export interface CreateArenaParams {
  runSeed: number;
  act: number;
  floorInAct: number;
  nodeType: MapNodeType;
  ascension: number;
  hp: number;
  maxHp: number;
  maxFlux: number;
  fluxRegen: number;
  speed: number;
  deck: readonly CardInstance[];
  relics: readonly RelicInstance[];
  dailyModifierId: string | null;
  metaDamageBonusPct?: number;
}

const DASH_DURATION = 0.19;
const DASH_BASE_COOLDOWN = 1.05;
const DASH_SPEED = 780;
const CAST_TIME_TAIL = 0.42;
const CAST_INPUT_COOLDOWN = 0.18;
const CARD_REFILL_INTERVAL = 0.22;
const MAX_ARENA_ENEMIES = 10;
const MAX_MINIONS_PER_CONDUIT = 2;

function nextUid(arena: ArenaState, prefix: string): string {
  arena.nextEntityUid += 1;
  return `${prefix}_${arena.nextEntityUid}`;
}

function makePillar(
  id: string,
  x: number,
  y: number,
  radius: number,
  height: number,
  kind: PillarKind = "obsidian",
  hp?: number,
): Pillar {
  if (kind === "obsidian") {
    return { id, x, y, radius, height, kind: "obsidian", destructible: false };
  }
  const maxHp = hp ?? (kind === "heat_vent" ? 75 : 45);
  return {
    id,
    x,
    y,
    radius,
    height,
    kind,
    destructible: true,
    hp: maxHp,
    maxHp,
    hitFlash: 0,
  };
}

function buildArenaPillars(
  act: number,
  nodeType: MapNodeType,
  floorInAct: number,
  runSeed: number,
): { templateId: string; pillars: Pillar[] } {
  const cx = ARENA_WIDTH / 2;
  const cy = ARENA_HEIGHT / 2;

  if (nodeType === "boss") {
    if (act <= 1) {
      return {
        templateId: "archon_sanctum",
        pillars: [
          makePillar("p_nw", cx - 290, cy - 165, 34, 72, "obsidian"),
          makePillar("p_ne", cx + 290, cy - 165, 34, 72, "obsidian"),
          makePillar("p_sw", cx - 290, cy + 165, 34, 72, "obsidian"),
          makePillar("p_se", cx + 290, cy + 165, 34, 72, "obsidian"),
          makePillar("c_w", cx - 155, cy, 24, 52, "crystal", 45),
          makePillar("c_e", cx + 155, cy, 24, 52, "crystal", 45),
        ],
      };
    }
    if (act === 2) {
      return {
        templateId: "colossus_foundry",
        pillars: [
          makePillar("p_nw", cx - 280, cy - 170, 32, 70, "obsidian"),
          makePillar("p_se", cx + 280, cy + 170, 32, 70, "obsidian"),
          makePillar("vent_w", cx - 265, cy + 10, 30, 62, "heat_vent", 75),
          makePillar("vent_e", cx + 265, cy - 10, 30, 62, "heat_vent", 75),
        ],
      };
    }
    return {
      templateId: "singularity_core",
      pillars: [
        makePillar("c_nw", cx - 235, cy - 155, 28, 60, "crystal", 55),
        makePillar("c_ne", cx + 235, cy - 155, 28, 60, "crystal", 55),
        makePillar("c_sw", cx - 235, cy + 155, 28, 60, "crystal", 55),
        makePillar("c_se", cx + 235, cy + 155, 28, 60, "crystal", 55),
      ],
    };
  }

  const variant = Math.abs(runSeed + act * 7 + floorInAct * 3) % 3;
  if (variant === 0) {
    return {
      templateId: "bastion_cross",
      pillars: [
        makePillar("p_1", cx - 230, cy - 140, 32, 64, "obsidian"),
        makePillar("p_2", cx + 230, cy - 140, 32, 64, "obsidian"),
        makePillar("c_3", cx - 230, cy + 140, 26, 54, "crystal", 42),
        makePillar("c_4", cx + 230, cy + 140, 26, 54, "crystal", 42),
      ],
    };
  }
  if (variant === 1) {
    return {
      templateId: "twin_corridors",
      pillars: [
        makePillar("p_l", cx - 275, cy, 36, 72, "obsidian"),
        makePillar("p_r", cx + 275, cy, 36, 72, "obsidian"),
        makePillar("c_t", cx, cy - 190, 26, 54, "crystal", 42),
        makePillar("c_b", cx, cy + 190, 26, 54, "crystal", 42),
      ],
    };
  }
  return {
    templateId: "crystal_ring",
    pillars: [
      makePillar("p_top", cx - 180, cy - 155, 28, 58, "crystal", 45),
      makePillar("p_tr", cx + 180, cy - 155, 28, 58, "crystal", 45),
      makePillar("p_bl", cx - 180, cy + 155, 28, 58, "crystal", 45),
      makePillar("p_br", cx + 180, cy + 155, 28, 58, "crystal", 45),
      makePillar("p_w", cx - 340, cy, 30, 68, "obsidian"),
      makePillar("p_e", cx + 340, cy, 30, 68, "obsidian"),
    ],
  };
}

export function spawnEnemy(
  arena: ArenaState,
  entry: WaveEntry,
  rng: SeededRng,
  index: number,
  totalInWave: number,
  positionOverride?: { x: number; y: number; summonerId?: string },
): EnemyEntity {
  const def = getEnemyDef(entry.archetypeId);
  const ascMods = getAscensionModifiers(arena.ascension);
  const isElite = Boolean(entry.elite) && !def.isBoss;
  // Balanced scaling: rule mutators drive Ascension difficulty instead of runaway HP sponges
  const actScale = 1 + (arena.act - 1) * 0.28 + arena.ascension * 0.04;
  const bossHpScale = def.isBoss ? ascMods.bossHpMult : 1.0;
  const dailyHpMult = arena.dailyModifierId === "ironclad" ? 1.15 : 1.0;
  const eliteHpMult = isElite ? 1.75 : 1.0;
  const eliteDmgMult = isElite ? 1.25 : 1.0;
  const dmgScale = eliteDmgMult * (1 + arena.ascension * 0.025) * ascMods.extraDamageMult;

  let x: number;
  let y: number;
  if (positionOverride) {
    x = positionOverride.x;
    y = positionOverride.y;
  } else {
    // Spawn around perimeter at a safe distance (>= 230px) from player
    const angleBase = (index / Math.max(1, totalInWave)) * Math.PI * 2 + rng.range(-0.3, 0.3);
    const dist = def.isBoss ? 270 : rng.range(250, 390);
    x = arena.player.x + Math.cos(angleBase) * dist;
    y = arena.player.y + Math.sin(angleBase) * dist;
  }
  const margin = def.radius + 36;
  x = Math.max(margin, Math.min(arena.width - margin, x));
  y = Math.max(margin, Math.min(arena.height - margin, y));

  // If clamping brought enemy too close to player, push toward opposite side
  if (!positionOverride) {
    const dx = x - arena.player.x;
    const dy = y - arena.player.y;
    if (Math.hypot(dx, dy) < 210) {
      x = arena.player.x < arena.width / 2 ? arena.width - 120 : 120;
      y = arena.player.y < arena.height / 2 ? arena.height - 120 : 120;
    }
  }

  const maxHp = Math.round(def.maxHp * actScale * bossHpScale * eliteHpMult * dailyHpMult);
  const startShield = def.isBoss
    ? Math.round(maxHp * 0.08 * ascMods.bossShieldMult)
    : isElite
      ? Math.round(maxHp * ascMods.eliteShieldPct)
      : 0;
  const telegraphDuration = def.telegraphDuration * ascMods.telegraphDurationMult;

  const enemy: EnemyEntity = {
    id: nextUid(arena, "en"),
    archetypeId: def.id,
    name: isElite ? `Elite ${def.name}` : def.name,
    isBoss: def.isBoss,
    isElite,
    x,
    y,
    vx: 0,
    vy: 0,
    radius: isElite ? def.radius + 4 : def.radius,
    hp: maxHp,
    maxHp,
    shield: startShield,
    speed: def.speed * (isElite ? 1.08 : 1.0),
    contactDamage: Math.round(def.contactDamage * dmgScale),
    projectileDamage: Math.round(def.projectileDamage * dmgScale),
    projectileSpeed:
      def.projectileSpeed *
      ascMods.enemyProjSpeedMult *
      (arena.dailyModifierId === "hyperflux" ? 1.15 : 1.0),
    aiState: "move",
    stateTimer: rng.range(0.4, 1.1),
    attackCooldown: def.isBoss
      ? 0.9 * ascMods.enemyCooldownMult
      : def.attackCooldown * ascMods.enemyCooldownMult * rng.range(0.75, 1.15),
    telegraphTimer: 0,
    telegraphDuration,
    telegraphType: def.telegraphType,
    telegraphAngle: 0,
    telegraphX: x,
    telegraphY: y,
    telegraphRadius: def.isBoss ? 140 : 88,
    phase: 1,
    facingAngle: Math.atan2(arena.player.y - y, arena.player.x - x),
    hitFlash: 0,
    scorchTickTimer: 0,
    reactionCooldown: 0,
    statuses: {
      fracture: 0,
      scorch: 0,
      scorchStacks: 0,
      stasis: 0,
    },
    moveSeed: rng.next() * Math.PI * 2,
    orbitDir: rng.next() < 0.5 ? 1 : -1,
    frontShieldArc: def.id === "bulwark" ? 1.45 : undefined,
    summonerId: positionOverride?.summonerId,
    bossPatternIndex: 0,
    stuckTimer: 0,
    lastCheckX: x,
    lastCheckY: y,
    unstuckBoostTimer: 0,
    stateDwellTimer: 0,
    laserSweepDir: rng.next() < 0.5 ? 1 : -1,
  };
  return enemy;
}

function spawnWave(arena: ArenaState, waveIndex: number, rng: SeededRng): void {
  const combatType =
    arena.nodeType === "boss" ? "boss" : arena.nodeType === "elite" ? "elite" : "combat";
  const internal = arena as InternalArena;
  const waves = getEncounterWaves(arena.act, combatType, internal.floorOffset ?? 0);
  const baseWave = waves[waveIndex] ?? waves[waves.length - 1] ?? [];
  const ascMods = getAscensionModifiers(arena.ascension);
  const waveDef: WaveEntry[] =
    combatType === "elite" && waveIndex === 0 && ascMods.eliteEscort
      ? [...baseWave, { archetypeId: "acolyte" }]
      : [...baseWave];

  for (let i = 0; i < waveDef.length; i += 1) {
    const entry = waveDef[i] as WaveEntry;
    const enemy = spawnEnemy(arena, entry, rng, i, waveDef.length);
    resolvePillarOverlap(enemy, arena.pillars);
    arena.enemies.push(enemy);
  }
}

// Keep floorOffset on arena cleanly without polluting serialized public types
interface InternalArena extends ArenaState {
  floorOffset?: number;
  metaDamageBonusPct?: number;
}

/**
 * Draw up to `count` cards from drawPile into hand, reshuffling discardPile via Fisher-Yates.
 * Respects HAND_SIZE cap and strict single-zone invariant.
 */
export function drawCards(arena: ArenaState, count: number, rng: SeededRng): number {
  let drawn = 0;
  for (let i = 0; i < count; i += 1) {
    if (arena.hand.length >= HAND_SIZE) break;
    if (arena.drawPile.length === 0) {
      if (arena.discardPile.length === 0) break;
      arena.drawPile = arena.discardPile;
      arena.discardPile = [];
      shuffleInPlace(arena.drawPile, rng);
    }
    const card = arena.drawPile.pop();
    if (!card) break;
    arena.hand.push(card);
    drawn += 1;
  }
  return drawn;
}

export function createArena(params: CreateArenaParams): ArenaState {
  const arenaSeed = deriveSeed(
    params.runSeed,
    `arena_a${params.act}_f${params.floorInAct}_${params.nodeType}`,
  );
  const rng = createRng(arenaSeed);
  const affixTotals = computeRelicAffixTotals(params.relics);

  const combatType =
    params.nodeType === "boss" ? "boss" : params.nodeType === "elite" ? "elite" : "combat";
  const waves = getEncounterWaves(params.act, combatType, params.floorInAct);

  const deckCopy: CardInstance[] = params.deck.map((c) => ({ ...c }));
  shuffleInPlace(deckCopy, rng);

  const fluxRegenMult = params.dailyModifierId === "hyperflux" ? 1.25 : 1.0;
  const startingAegis = params.dailyModifierId === "ironclad" ? 12 : 0;
  const layout = buildArenaPillars(params.act, params.nodeType, params.floorInAct, params.runSeed);

  const arena: InternalArena = {
    width: ARENA_WIDTH,
    height: ARENA_HEIGHT,
    timeScale: TIME_SCALE_SLOW,
    targetTimeScale: TIME_SCALE_SLOW,
    hitStopTimer: 0,
    trauma: 0,
    elapsed: 0,
    realElapsed: 0,
    wave: 0,
    maxWaves: waves.length,
    cleared: false,
    failed: false,
    player: {
      x: ARENA_WIDTH / 2,
      y: ARENA_HEIGHT / 2,
      vx: 0,
      vy: 0,
      radius: PLAYER_RADIUS,
      aimAngle: 0,
      hp: Math.max(1, params.hp),
      maxHp: params.maxHp,
      aegis: startingAegis,
      flux: params.maxFlux,
      maxFlux: params.maxFlux,
      fluxRegen: (params.fluxRegen + affixTotals.fluxRegen) * fluxRegenMult,
      dashCooldown: 0,
      dashTimer: 0,
      dashDirX: 1,
      dashDirY: 0,
      invulnTimer: 0.4,
      overheat: 0,
      comboCount: 0,
      comboTimer: 0,
      speed: params.speed + affixTotals.speed,
      grazedCount: 0,
      damageDealt: 0,
      cycleCooldown: 0,
      reprisalCooldown: 0,
      dashCount: 0,
    },
    enemies: [],
    projectiles: [],
    hazards: [],
    pillars: layout.pillars,
    pickups: [],
    hand: [],
    drawPile: deckCopy,
    discardPile: [],
    exhaustPile: [],
    events: [],
    cardDrawTimer: 0,
    enemyActBonus: (params.act - 1) * 0.25 + params.ascension * 0.04,
    castTimeTail: 0,
    rngState: rng.getState(),
    nextEntityUid: 0,
    nodeType: params.nodeType,
    act: params.act,
    ascension: params.ascension,
    dailyModifierId: params.dailyModifierId,
    killsInArena: 0,
    elitesKilledInArena: 0,
    bossesKilledInArena: 0,
    maxHitInArena: 0,
    maxComboInArena: 0,
    waveDelayTimer: 0,
    cardsCastCount: 0,
    reactionsTriggered: 0,
    wasTimeActive: false,
    tutorialBeacon: null,
    isTutorial: false,
    templateId: layout.templateId,
    inChronoWarp: false,
    castCooldown: 0,
    floorOffset: params.floorInAct,
    metaDamageBonusPct: params.metaDamageBonusPct ?? 0,
  };

  drawCards(arena, HAND_SIZE, rng);
  spawnWave(arena, 0, rng);
  arena.rngState = rng.getState();

  return arena;
}

function clampToArena(entity: { x: number; y: number; radius: number }, arena: ArenaState): void {
  const m = entity.radius + 14;
  entity.x = Math.max(m, Math.min(arena.width - m, entity.x));
  entity.y = Math.max(m, Math.min(arena.height - m, entity.y));
}

function resolvePillarOverlap(
  entity: { x: number; y: number; radius: number },
  pillars: readonly Pillar[],
): void {
  for (const pillar of pillars) {
    const dx = entity.x - pillar.x;
    const dy = entity.y - pillar.y;
    const dist = Math.hypot(dx, dy);
    const minDist = entity.radius + pillar.radius;
    if (dist < minDist) {
      if (dist < 0.0001) {
        entity.x += minDist;
      } else {
        const push = minDist - dist;
        entity.x += (dx / dist) * push;
        entity.y += (dy / dist) * push;
      }
    }
  }
}

function applyStatus(
  enemy: EnemyEntity,
  status: StatusType | undefined,
  duration: number | undefined,
  stacks: number | undefined,
): void {
  if (!status) return;
  const dur = duration ?? 2.5;
  if (status === "fracture") {
    enemy.statuses.fracture = Math.max(enemy.statuses.fracture, dur);
  } else if (status === "stasis") {
    enemy.statuses.stasis = Math.max(enemy.statuses.stasis, dur);
  } else if (status === "scorch") {
    enemy.statuses.scorch = Math.max(enemy.statuses.scorch, dur);
    enemy.statuses.scorchStacks = Math.min(12, enemy.statuses.scorchStacks + (stacks ?? 1));
  }
}

/**
 * Damage a destructible crystal cover pillar or Furnace Colossus heat vent.
 * Destroying a crystal bursts splash damage + drops Flux; rupturing a heat vent
 * weakens Furnace Colossus shields, inflicts Fracture, and deals 8% Max HP rupture damage.
 */
export function damagePillar(
  arena: ArenaState,
  pillar: Pillar,
  amount: number,
  relics: RelicInstance[],
  rng: SeededRng,
): boolean {
  if (!pillar.destructible || pillar.hp === undefined || pillar.hp <= 0) return false;
  pillar.hp = Math.max(0, pillar.hp - Math.max(1, Math.round(amount)));
  pillar.hitFlash = 0.14;
  if (pillar.hp > 0) return false;

  const idx = arena.pillars.indexOf(pillar);
  if (idx >= 0) {
    arena.pillars.splice(idx, 1);
  }
  const kind: PillarKind = pillar.kind ?? "crystal";
  arena.events.push({
    type: "pillarBreak",
    x: pillar.x,
    y: pillar.y,
    kind,
    pillarId: pillar.id,
  });
  arena.events.push({
    type: "shockwave",
    x: pillar.x,
    y: pillar.y,
    radius: kind === "heat_vent" ? 130 : 95,
    color: kind === "heat_vent" ? "#fb923c" : "#67e8f9",
    element: kind === "heat_vent" ? "pyro" : "kinetic",
  });
  arena.trauma = Math.min(1, arena.trauma + (kind === "heat_vent" ? 0.45 : 0.2));

  // Splash damage to nearby enemies (fromReaction = true to avoid recursion)
  for (const enemy of arena.enemies) {
    if (enemy.hp <= 0) continue;
    const d = Math.hypot(enemy.x - pillar.x, enemy.y - pillar.y);
    if (d <= 95 + enemy.radius) {
      applyDamageToEnemy(arena, enemy, 18, "kinetic", false, relics, rng, 0, 0, true);
    }
  }

  // Drop 1 Flux Shard
  arena.pickups.push({
    id: nextUid(arena, "pk"),
    kind: "flux_shard",
    x: pillar.x,
    y: pillar.y,
    vx: rng.range(-25, 25),
    vy: rng.range(-25, 25),
    value: 15,
    life: 14,
  });

  if (kind === "heat_vent") {
    // Drop a bonus Flux shard on vent rupture
    arena.pickups.push({
      id: nextUid(arena, "pk"),
      kind: "flux_shard",
      x: pillar.x + rng.range(-18, 18),
      y: pillar.y + rng.range(-18, 18),
      vx: rng.range(-40, 40),
      vy: rng.range(-40, 40),
      value: 15,
      life: 14,
    });
    // Vent Rupture weakens Furnace Colossus!
    for (const enemy of arena.enemies) {
      if (enemy.hp > 0 && enemy.archetypeId === "boss_colossus") {
        enemy.shield = Math.floor(enemy.shield * 0.5);
        applyStatus(enemy, "fracture", 4.0, 1);
        const ruptureDmg = Math.max(25, Math.round(enemy.maxHp * 0.08));
        applyDamageToEnemy(arena, enemy, ruptureDmg, "pyro", true, relics, rng, 0, 0, true);
      }
    }
  }

  return true;
}

export function applyDamageToEnemy(
  arena: ArenaState,
  enemy: EnemyEntity,
  rawDamage: number,
  element: ElementType,
  isCrit: boolean,
  relics: RelicInstance[],
  rng: SeededRng,
  knockbackX = 0,
  knockbackY = 0,
  fromReaction = false,
  hitOriginX?: number,
  hitOriginY?: number,
): boolean {
  if (enemy.hp <= 0) return false;

  // Bulwark directional frontal shield mitigation (bypassed by AoE/reactions/flanks)
  let effectiveRawDamage = rawDamage;
  let effectiveKbX = knockbackX;
  let effectiveKbY = knockbackY;
  if (
    !fromReaction &&
    enemy.frontShieldArc &&
    enemy.frontShieldArc > 0 &&
    hitOriginX !== undefined &&
    hitOriginY !== undefined
  ) {
    const incomingAngle = Math.atan2(hitOriginY - enemy.y, hitOriginX - enemy.x);
    if (Math.abs(normalizeAngle(incomingAngle - enemy.facingAngle)) <= enemy.frontShieldArc * 0.5) {
      effectiveRawDamage = Math.max(1, Math.round(rawDamage * 0.35));
      effectiveKbX = 0;
      effectiveKbY = 0;
      arena.events.push({
        type: "shieldDeflect",
        x: enemy.x + Math.cos(enemy.facingAngle) * (enemy.radius + 4),
        y: enemy.y + Math.sin(enemy.facingAngle) * (enemy.radius + 4),
        angle: enemy.facingAngle,
        enemyId: enemy.id,
      });
    }
  }

  // Boss phase-shift mitigation: bursts cannot skip Phase 2/3 signature mechanics
  if (!fromReaction && enemy.isBoss && enemy.aiState === "phase_shift") {
    effectiveRawDamage = Math.max(1, Math.round(effectiveRawDamage * 0.25));
  }

  // Furnace Colossus slag armor: -10% direct damage per active Heat Vent (up to -20%)
  if (!fromReaction && enemy.archetypeId === "boss_colossus") {
    const liveVents = arena.pillars.filter((p) => p.kind === "heat_vent").length;
    if (liveVents > 0) {
      effectiveRawDamage = Math.max(
        1,
        Math.round(effectiveRawDamage * (1 - Math.min(2, liveVents) * 0.1)),
      );
    }
  }

  // Evaluate Elemental Reactions (guarded against infinite recursion & cooldown)
  let reactionBonusDmg = 0;
  if (!fromReaction && enemy.reactionCooldown <= 0) {
    if ((element === "chrono" || element === "kinetic") && enemy.statuses.stasis > 0) {
      enemy.statuses.stasis = 0;
      enemy.reactionCooldown = 0.35;
      arena.reactionsTriggered += 1;
      const shatterDmg = Math.max(18, Math.round(effectiveRawDamage * 0.45));
      reactionBonusDmg += shatterDmg;
      triggerRelicEvent("onReaction", relics, arena.player);
      arena.events.push({
        type: "reaction",
        reaction: "shatter",
        x: enemy.x,
        y: enemy.y,
        damage: shatterDmg,
        label: "SHATTER!",
        color: "#67e8f9",
      });
      // Spawn 4 radial cyan shrapnel projectiles
      for (let s = 0; s < 4; s += 1) {
        const a = (s / 4) * Math.PI * 2 + Math.PI * 0.25;
        arena.projectiles.push({
          id: nextUid(arena, "pr"),
          fromPlayer: true,
          x: enemy.x + Math.cos(a) * (enemy.radius + 6),
          y: enemy.y + Math.sin(a) * (enemy.radius + 6),
          vx: Math.cos(a) * 440,
          vy: Math.sin(a) * 440,
          radius: 5,
          damage: Math.max(8, Math.round(shatterDmg * 0.55)),
          element: "chrono",
          life: 0.48,
          maxLife: 0.48,
          pierceLeft: 1,
          ricochetLeft: 0,
          hitIds: [enemy.id],
          grazed: false,
          color: "#67e8f9",
          knockback: 90,
          isCrit: false,
        });
      }
    } else if (element === "pyro" && enemy.statuses.fracture > 0) {
      enemy.statuses.fracture = 0;
      enemy.reactionCooldown = 0.35;
      arena.reactionsTriggered += 1;
      const blastDmg = Math.round(effectiveRawDamage * 0.75) + 14;
      const blastRadius = 110;
      triggerRelicEvent("onReaction", relics, arena.player);
      arena.events.push({
        type: "reaction",
        reaction: "meltdown",
        x: enemy.x,
        y: enemy.y,
        damage: blastDmg,
        label: "MELTDOWN!",
        color: "#fb923c",
      });
      arena.events.push({
        type: "shockwave",
        x: enemy.x,
        y: enemy.y,
        radius: blastRadius,
        color: "#fb923c",
        element: "pyro",
      });
      for (const other of arena.enemies) {
        if (other.hp <= 0) continue;
        if (Math.hypot(other.x - enemy.x, other.y - enemy.y) <= blastRadius + other.radius) {
          applyStatus(other, "scorch", 3.0, 2);
          if (other !== enemy) {
            applyDamageToEnemy(arena, other, blastDmg, "pyro", false, relics, rng, 0, 0, true);
          } else {
            reactionBonusDmg += Math.round(blastDmg * 0.65);
          }
        }
      }
    } else if (
      element === "chrono" &&
      enemy.statuses.scorch > 0 &&
      enemy.statuses.scorchStacks > 0
    ) {
      const stacks = enemy.statuses.scorchStacks;
      enemy.statuses.scorch = 0;
      enemy.statuses.scorchStacks = 0;
      enemy.reactionCooldown = 0.35;
      arena.reactionsTriggered += 1;
      const shockDmg = stacks * 11 + 12;
      const fluxRefund = Math.min(20, 4 + stacks * 3);
      reactionBonusDmg += shockDmg;
      arena.player.flux = Math.min(arena.player.maxFlux, arena.player.flux + fluxRefund);
      triggerRelicEvent("onReaction", relics, arena.player);
      arena.events.push({
        type: "reaction",
        reaction: "thermal_shock",
        x: enemy.x,
        y: enemy.y,
        damage: shockDmg,
        label: "THERMAL SHOCK!",
        color: "#38bdf8",
      });
    }
  }

  const fractureMult = enemy.statuses.fracture > 0 ? 1.35 : 1.0;
  let finalDmg = Math.max(1, Math.round((effectiveRawDamage + reactionBonusDmg) * fractureMult));

  // Absorb shield first if present
  if (enemy.shield > 0) {
    const absorbed = Math.min(enemy.shield, finalDmg);
    enemy.shield -= absorbed;
    finalDmg -= absorbed;
  }
  enemy.hp = Math.max(0, enemy.hp - finalDmg);
  enemy.hitFlash = 0.14;

  // Apply knockback (reduced for bosses)
  const kbScale = enemy.isBoss ? 0.2 : enemy.isElite ? 0.55 : 1.0;
  enemy.x += effectiveKbX * kbScale * 0.08;
  enemy.y += effectiveKbY * kbScale * 0.08;
  clampToArena(enemy, arena);
  resolvePillarOverlap(enemy, arena.pillars);

  arena.player.damageDealt += finalDmg;
  if (finalDmg > arena.maxHitInArena) arena.maxHitInArena = finalDmg;
  arena.trauma = Math.min(1, arena.trauma + (isCrit ? 0.22 : 0.1));

  // Boss phase transitions at 66% and 33% HP
  if (enemy.isBoss && enemy.hp > 0) {
    const ascMods = getAscensionModifiers(arena.ascension);
    const ratio = enemy.hp / enemy.maxHp;
    if (enemy.phase === 1 && ratio <= 0.66) {
      enemy.phase = 2;
      enemy.shield = Math.round(enemy.maxHp * 0.1 * ascMods.bossShieldMult);
      enemy.aiState = "phase_shift";
      enemy.stateTimer = 0.55;
      enemy.telegraphTimer = 0;
      arena.hitStopTimer = Math.max(arena.hitStopTimer, 0.08);
      arena.trauma = Math.min(1, arena.trauma + 0.45);
      arena.events.push({
        type: "bossPhase",
        enemyId: enemy.id,
        name: enemy.name,
        phase: 2,
        x: enemy.x,
        y: enemy.y,
      });
      arena.events.push({
        type: "shockwave",
        x: enemy.x,
        y: enemy.y,
        radius: 180,
        color: "#f472b6",
        element: "chrono",
      });
      spawnRadialBurst(arena, enemy, 10, 0, enemy.projectileSpeed * 0.85, "#f472b6");

      // Bespoke Phase 2 arena refreshes
      const cx = arena.width / 2;
      const cy = arena.height / 2;
      if (enemy.archetypeId === "boss_archon") {
        const crystals = arena.pillars.filter((p) => p.kind === "crystal").length;
        if (crystals < 2) {
          arena.pillars.push(makePillar(nextUid(arena, "c"), cx - 155, cy, 24, 52, "crystal", 45));
          if (crystals === 0) {
            arena.pillars.push(
              makePillar(nextUid(arena, "c"), cx + 155, cy, 24, 52, "crystal", 45),
            );
          }
        }
      } else if (enemy.archetypeId === "boss_colossus") {
        const vents = arena.pillars.filter((p) => p.kind === "heat_vent").length;
        if (vents === 0) {
          arena.pillars.push(
            makePillar(nextUid(arena, "vent"), cx - 265, cy + 10, 30, 62, "heat_vent", 75),
          );
        }
      }
    } else if (enemy.phase === 2 && ratio <= 0.33) {
      enemy.phase = 3;
      enemy.shield = Math.round(enemy.maxHp * 0.12 * ascMods.bossShieldMult);
      enemy.aiState = "phase_shift";
      enemy.stateTimer = 0.65;
      enemy.telegraphTimer = 0;
      arena.hitStopTimer = Math.max(arena.hitStopTimer, 0.1);
      arena.trauma = Math.min(1, arena.trauma + 0.55);
      arena.events.push({
        type: "bossPhase",
        enemyId: enemy.id,
        name: enemy.name,
        phase: 3,
        x: enemy.x,
        y: enemy.y,
      });
      arena.events.push({
        type: "shockwave",
        x: enemy.x,
        y: enemy.y,
        radius: 220,
        color: "#fbbf24",
        element: "pyro",
      });
      spawnRadialBurst(arena, enemy, 14, 0.2, enemy.projectileSpeed * 0.95, "#fbbf24");
    }
  }

  const isKill = enemy.hp <= 0;
  arena.events.push({
    type: "hit",
    x: enemy.x,
    y: enemy.y,
    damage: finalDmg,
    crit: isCrit,
    element,
    enemyId: enemy.id,
    isKill,
  });

  if (isKill) {
    arena.killsInArena += 1;
    if (enemy.isElite) arena.elitesKilledInArena += 1;
    if (enemy.isBoss) arena.bossesKilledInArena += 1;
    arena.hitStopTimer = Math.max(arena.hitStopTimer, enemy.isBoss ? 0.14 : 0.045);
    arena.trauma = Math.min(1, arena.trauma + (enemy.isBoss ? 0.7 : 0.25));

    // Increment combo on kill
    arena.player.comboCount += 1;
    arena.player.comboTimer = 3.5;
    if (arena.player.comboCount > arena.maxComboInArena) {
      arena.maxComboInArena = arena.player.comboCount;
    }

    // Trigger onKill relics
    triggerRelicEvent("onKill", relics, arena.player);

    // Prism Splitter divides into 2 nimble Shardlings immediately so wave-clear waits for them
    if (enemy.archetypeId === "splitter") {
      const perp = enemy.facingAngle + Math.PI * 0.5;
      for (const sign of [-1, 1] as const) {
        const sx = enemy.x + Math.cos(perp) * 24 * sign;
        const sy = enemy.y + Math.sin(perp) * 24 * sign;
        const child = spawnEnemy(arena, { archetypeId: "shardling" }, rng, 0, 2, {
          x: sx,
          y: sy,
        });
        child.stateTimer = 0.4;
        child.attackCooldown = 0.9;
        resolvePillarOverlap(child, arena.pillars);
        arena.enemies.push(child);
      }
      arena.events.push({
        type: "summon",
        x: enemy.x,
        y: enemy.y,
        count: 2,
        summonerId: enemy.id,
      });
    }

    // Emberwake: slain enemies burst in a fiery shockwave damaging nearby foes
    if (arena.dailyModifierId === "emberwake") {
      const burstRadius = 96;
      arena.events.push({
        type: "shockwave",
        x: enemy.x,
        y: enemy.y,
        radius: burstRadius,
        color: "#f97316",
        element: "pyro",
      });
      for (const other of arena.enemies) {
        if (other === enemy || other.hp <= 0) continue;
        if (Math.hypot(other.x - enemy.x, other.y - enemy.y) <= burstRadius + other.radius) {
          applyStatus(other, "scorch", 2.5, 1);
          applyDamageToEnemy(arena, other, 12, "pyro", false, relics, rng, 0, 0, true);
        }
      }
    }

    // Spawn pickups (flux shard, gold coin, occasional repair mote)
    arena.pickups.push({
      id: nextUid(arena, "pk"),
      kind: "flux_shard",
      x: enemy.x + rng.range(-12, 12),
      y: enemy.y + rng.range(-12, 12),
      vx: rng.range(-30, 30),
      vy: rng.range(-30, 30),
      value: enemy.isElite ? 16 : 9,
      life: 12,
    });
    const goldVal = enemy.isBoss ? 40 : enemy.isElite ? 16 : 6;
    arena.pickups.push({
      id: nextUid(arena, "pk"),
      kind: "gold_coin",
      x: enemy.x + rng.range(-16, 16),
      y: enemy.y + rng.range(-16, 16),
      vx: rng.range(-35, 35),
      vy: rng.range(-35, 35),
      value: goldVal,
      life: 14,
    });
    if (enemy.isElite || rng.next() < 0.22) {
      arena.pickups.push({
        id: nextUid(arena, "pk"),
        kind: "repair_mote",
        x: enemy.x + rng.range(-14, 14),
        y: enemy.y + rng.range(-14, 14),
        vx: rng.range(-25, 25),
        vy: rng.range(-25, 25),
        value: enemy.isElite ? 10 : 6,
        life: 14,
      });
    }

    arena.events.push({
      type: "kill",
      x: enemy.x,
      y: enemy.y,
      enemyId: enemy.id,
      archetypeId: enemy.archetypeId,
      isBoss: enemy.isBoss,
      isElite: enemy.isElite,
    });
  }

  return isKill;
}

function damagePlayer(
  arena: ArenaState,
  amount: number,
  relics: RelicInstance[],
  rng: SeededRng,
): void {
  const player = arena.player;
  if (player.invulnTimer > 0 || player.hp <= 0 || arena.cleared) return;

  const incoming = Math.max(1, Math.round(amount));
  const blocked = Math.min(player.aegis, incoming);
  player.aegis -= blocked;
  const hpLost = incoming - blocked;
  player.hp = Math.max(0, player.hp - hpLost);

  // Tutorial non-lethal safeguard
  if (arena.isTutorial && player.hp < 15) {
    player.hp = 15;
    player.aegis = Math.min(player.maxHp, player.aegis + 15);
  }

  player.invulnTimer = 0.55;
  arena.hitStopTimer = Math.max(arena.hitStopTimer, 0.06);
  arena.trauma = Math.min(1, arena.trauma + 0.45);

  arena.events.push({
    type: "playerHurt",
    x: player.x,
    y: player.y,
    damage: hpLost,
    blocked,
  });

  // Bastion Reprisal: fully absorbing a hit with Aegis triggers an emerald counter-pulse
  if (blocked > 0 && hpLost === 0 && player.reprisalCooldown <= 0) {
    player.reprisalCooldown = 0.65;
    arena.reactionsTriggered += 1;
    const pulseRadius = 135;
    const pulseDmg = 14 + Math.round(blocked * 0.6);
    triggerRelicEvent("onReaction", relics, player);
    arena.events.push({
      type: "reaction",
      reaction: "bastion_pulse",
      x: player.x,
      y: player.y,
      damage: pulseDmg,
      label: "REPRISAL!",
      color: "#34d399",
    });
    arena.events.push({
      type: "shockwave",
      x: player.x,
      y: player.y,
      radius: pulseRadius,
      color: "#34d399",
      element: "aegis",
    });
    for (const enemy of arena.enemies) {
      if (enemy.hp <= 0) continue;
      const dist = Math.hypot(enemy.x - player.x, enemy.y - player.y);
      if (dist <= pulseRadius + enemy.radius) {
        const a = Math.atan2(enemy.y - player.y, enemy.x - player.x);
        applyDamageToEnemy(
          arena,
          enemy,
          pulseDmg,
          "aegis",
          false,
          relics,
          rng,
          Math.cos(a) * 260,
          Math.sin(a) * 260,
          true,
        );
      }
    }
  }

  if (player.hp <= 0) {
    arena.failed = true;
  }
}

export const CYCLE_HAND_COST = 15;
export const CYCLE_HAND_COOLDOWN = 4.0;

export function getCycleHandCost(ascension: number): number {
  return getAscensionModifiers(ascension).cycleHandCost;
}

/**
 * Tactical Hand Cycle: spend 15 Flux (20 at Ascension 7+) to discard the current hand and draw a fresh one.
 */
export function cycleHand(arena: ArenaState, rngOverride?: SeededRng): boolean {
  const cost = getCycleHandCost(arena.ascension);
  if (arena.cleared || arena.failed) return false;
  if (arena.player.cycleCooldown > 0 || arena.player.flux < cost) return false;
  if (arena.drawPile.length === 0 && arena.discardPile.length === 0) return false;

  const rng = rngOverride ?? createRng(arena.rngState);
  arena.player.flux -= cost;
  arena.player.cycleCooldown = CYCLE_HAND_COOLDOWN;
  arena.castTimeTail = Math.max(arena.castTimeTail, 0.14);

  while (arena.hand.length > 0) {
    const c = arena.hand.pop();
    if (c) arena.discardPile.push(c);
  }
  drawCards(arena, HAND_SIZE, rng);
  arena.cardDrawTimer = CARD_REFILL_INTERVAL;

  arena.events.push({
    type: "cardCast",
    cardDefId: "cycle_hand",
    cardName: "Cycle Hand",
    targetType: "self",
    element: "chrono",
    x: arena.player.x,
    y: arena.player.y,
    angle: arena.player.aimAngle,
  });
  arena.events.push({
    type: "shockwave",
    x: arena.player.x,
    y: arena.player.y,
    radius: 72,
    color: "#38bdf8",
    element: "chrono",
  });

  if (!rngOverride) {
    arena.rngState = rng.getState();
  }
  return true;
}

/**
 * Trigger player dash along desired direction (or aim direction if stationary).
 */
export function tryDash(
  arena: ArenaState,
  dirX: number,
  dirY: number,
  relics: RelicInstance[],
): boolean {
  const player = arena.player;
  if (player.dashCooldown > 0 || player.dashTimer > 0 || arena.cleared || arena.failed) {
    return false;
  }

  let dx = dirX;
  let dy = dirY;
  const mag = Math.hypot(dx, dy);
  if (mag > 0.01) {
    dx /= mag;
    dy /= mag;
  } else {
    dx = Math.cos(player.aimAngle);
    dy = Math.sin(player.aimAngle);
  }

  const affixTotals = computeRelicAffixTotals(relics);
  player.dashDirX = dx;
  player.dashDirY = dy;
  player.dashTimer = DASH_DURATION;
  player.dashCount += 1;
  player.invulnTimer = Math.max(player.invulnTimer, DASH_DURATION + 0.08);
  player.dashCooldown = DASH_BASE_COOLDOWN * (1 - affixTotals.dashCooldownReduction);
  arena.castTimeTail = Math.max(arena.castTimeTail, 0.16);

  triggerRelicEvent("onDash", relics, player);

  // Emberwake: dash leaves behind a scorching fire pool hazard
  if (arena.dailyModifierId === "emberwake") {
    arena.hazards.push({
      id: nextUid(arena, "hz"),
      kind: "fire_pool",
      fromPlayer: true,
      x: player.x,
      y: player.y,
      radius: 54,
      damage: 10,
      element: "pyro",
      life: 2.4,
      maxLife: 2.4,
      armed: true,
      tickTimer: 0.15,
      color: "#f97316",
      statusApplied: "scorch",
      statusDuration: 2.5,
      statusStacks: 1,
    });
  }

  arena.events.push({
    type: "dash",
    x: player.x,
    y: player.y,
    dirX: dx,
    dirY: dy,
  });

  return true;
}

/**
 * Cast the card at `slotIndex` (0..3) in the player's hand.
 * Validates Flux cost BEFORE moving the card, resolves via a limbo reference so
 * draw effects can never reshuffle the card currently being played, and emits
 * Prism Relic cascade & cardCast events.
 */
export function castCardSlot(
  arena: ArenaState,
  slotIndex: number,
  relics: RelicInstance[],
  rngOverride?: SeededRng,
): { cast: boolean; breakdown: DamageBreakdown | null } {
  if (arena.cleared || arena.failed) return { cast: false, breakdown: null };
  if (slotIndex < 0 || slotIndex >= arena.hand.length) return { cast: false, breakdown: null };

  const card = arena.hand[slotIndex];
  if (!card) return { cast: false, breakdown: null };
  const def = getCardDef(card.defId);
  const stats = getCardStats(def, card.upgraded);

  const effectiveCost =
    arena.dailyModifierId === "overclocked" && arena.elapsed < 4
      ? Math.max(0, stats.cost - 1)
      : stats.cost;

  if (arena.player.flux < effectiveCost) return { cast: false, breakdown: null };

  const rng = rngOverride ?? createRng(arena.rngState);

  // Pay Flux & move card into limbo (removed from hand BEFORE resolution)
  arena.player.flux -= effectiveCost;
  arena.hand.splice(slotIndex, 1);
  arena.cardsCastCount += 1;
  arena.castTimeTail = CAST_TIME_TAIL;

  const internal = arena as InternalArena;
  const doubleRelicMult = arena.dailyModifierId === "glass_prism";

  // Evaluate Prism Relic cascade left-to-right
  const breakdown =
    stats.baseDamage > 0
      ? evaluateDamageCascade(
          def,
          stats.baseDamage,
          relics,
          {
            comboCount: arena.player.comboCount,
            playerHpRatio: arena.player.hp / Math.max(1, arena.player.maxHp),
            playerAegis: arena.player.aegis,
            metaDamageBonusPct: internal.metaDamageBonusPct ?? 0,
            doubleRelicMult,
          },
          rng,
        )
      : null;

  // Emit events
  arena.events.push({
    type: "cardCast",
    cardDefId: def.id,
    cardName: card.upgraded ? `${def.name}+` : def.name,
    targetType: def.targetType,
    element: def.element,
    x: arena.player.x,
    y: arena.player.y,
    angle: arena.player.aimAngle,
  });

  if (breakdown && breakdown.steps.length > 0) {
    arena.events.push({
      type: "cascade",
      x: arena.player.x,
      y: arena.player.y - 26,
      breakdown,
    });
  }

  // Trigger onCast relics
  triggerRelicEvent("onCast", relics, arena.player);

  // Direct resource gains from card
  if (stats.aegisGain > 0) {
    arena.player.aegis = Math.min(arena.player.maxHp, arena.player.aegis + stats.aegisGain);
  }
  if (stats.fluxGain > 0) {
    arena.player.flux = Math.min(arena.player.maxFlux, arena.player.flux + stats.fluxGain);
  }
  if (stats.healGain > 0) {
    arena.player.hp = Math.min(arena.player.maxHp, arena.player.hp + stats.healGain);
  }

  const dmg = breakdown?.total ?? 0;
  const isCrit = breakdown?.crit ?? false;
  const angle = arena.player.aimAngle;

  // Effect interpreter for all 7 target types
  switch (def.targetType) {
    case "projectile": {
      const count = Math.max(1, stats.projectileCount);
      for (let i = 0; i < count; i += 1) {
        const offset = count === 1 ? 0 : (i / (count - 1) - 0.5) * stats.spreadAngle;
        const shotAngle = angle + offset;
        const speed = stats.projectileSpeed;
        const maxLife = stats.range / Math.max(1, speed);
        arena.projectiles.push({
          id: nextUid(arena, "pr"),
          fromPlayer: true,
          x: arena.player.x + Math.cos(shotAngle) * (arena.player.radius + 8),
          y: arena.player.y + Math.sin(shotAngle) * (arena.player.radius + 8),
          vx: Math.cos(shotAngle) * speed,
          vy: Math.sin(shotAngle) * speed,
          radius: stats.projectileRadius,
          damage: dmg,
          element: def.element,
          life: maxLife,
          maxLife,
          pierceLeft: stats.pierce,
          ricochetLeft: stats.ricochet,
          hitIds: [],
          grazed: false,
          color: def.color,
          statusApplied: stats.statusApplied,
          statusDuration: stats.statusDuration,
          statusStacks: stats.statusStacks,
          knockback: stats.knockback ?? 90,
          isCrit,
          breakdown: breakdown ?? undefined,
        });
      }
      break;
    }

    case "arc": {
      arena.events.push({
        type: "shockwave",
        x: arena.player.x + Math.cos(angle) * (stats.range * 0.45),
        y: arena.player.y + Math.sin(angle) * (stats.range * 0.45),
        radius: stats.range * 0.72,
        color: def.color,
        element: def.element,
      });
      const halfArc = stats.arcAngle / 2;
      for (const pillar of [...arena.pillars]) {
        if (!pillar.destructible) continue;
        const dx = pillar.x - arena.player.x;
        const dy = pillar.y - arena.player.y;
        if (
          Math.hypot(dx, dy) <= stats.range + pillar.radius &&
          Math.abs(normalizeAngle(Math.atan2(dy, dx) - angle)) <= halfArc
        ) {
          damagePillar(arena, pillar, dmg, relics, rng);
        }
      }
      for (const enemy of arena.enemies) {
        if (enemy.hp <= 0) continue;
        const dx = enemy.x - arena.player.x;
        const dy = enemy.y - arena.player.y;
        const dist = Math.hypot(dx, dy);
        if (dist <= stats.range + enemy.radius) {
          const toEnemy = Math.atan2(dy, dx);
          if (Math.abs(normalizeAngle(toEnemy - angle)) <= halfArc) {
            const kb = stats.knockback ?? 180;
            applyStatus(enemy, stats.statusApplied, stats.statusDuration, stats.statusStacks);
            applyDamageToEnemy(
              arena,
              enemy,
              dmg,
              def.element,
              isCrit,
              relics,
              rng,
              Math.cos(toEnemy) * kb,
              Math.sin(toEnemy) * kb,
              false,
              arena.player.x,
              arena.player.y,
            );
          }
        }
      }
      break;
    }

    case "nova": {
      arena.events.push({
        type: "shockwave",
        x: arena.player.x,
        y: arena.player.y,
        radius: stats.range,
        color: def.color,
        element: def.element,
      });
      for (const pillar of [...arena.pillars]) {
        if (!pillar.destructible) continue;
        if (
          Math.hypot(pillar.x - arena.player.x, pillar.y - arena.player.y) <=
          stats.range + pillar.radius
        ) {
          damagePillar(arena, pillar, dmg, relics, rng);
        }
      }
      for (const enemy of arena.enemies) {
        if (enemy.hp <= 0) continue;
        const dx = enemy.x - arena.player.x;
        const dy = enemy.y - arena.player.y;
        const dist = Math.hypot(dx, dy);
        if (dist <= stats.range + enemy.radius) {
          const dirAngle = dist > 0.001 ? Math.atan2(dy, dx) : 0;
          const kb = stats.knockback ?? 240;
          applyStatus(enemy, stats.statusApplied, stats.statusDuration, stats.statusStacks);
          applyDamageToEnemy(
            arena,
            enemy,
            dmg,
            def.element,
            isCrit,
            relics,
            rng,
            Math.cos(dirAngle) * kb,
            Math.sin(dirAngle) * kb,
          );
        }
      }
      break;
    }

    case "beam": {
      const startX = arena.player.x;
      const startY = arena.player.y;
      const endX = startX + Math.cos(angle) * stats.range;
      const endY = startY + Math.sin(angle) * stats.range;
      arena.hazards.push({
        id: nextUid(arena, "hz"),
        kind: "beam_trace",
        fromPlayer: true,
        x: startX,
        y: startY,
        endX,
        endY,
        radius: stats.projectileRadius,
        damage: 0,
        element: def.element,
        life: stats.duration || 0.24,
        maxLife: stats.duration || 0.24,
        armed: false,
        tickTimer: 0,
        color: def.color,
      });

      for (const pillar of [...arena.pillars]) {
        if (!pillar.destructible) continue;
        const dist = distPointToSegment(pillar.x, pillar.y, startX, startY, endX, endY);
        if (dist <= pillar.radius + stats.projectileRadius) {
          damagePillar(arena, pillar, dmg, relics, rng);
        }
      }

      for (const enemy of arena.enemies) {
        if (enemy.hp <= 0) continue;
        const dist = distPointToSegment(enemy.x, enemy.y, startX, startY, endX, endY);
        if (dist <= enemy.radius + stats.projectileRadius) {
          const kb = stats.knockback ?? 160;
          applyStatus(enemy, stats.statusApplied, stats.statusDuration, stats.statusStacks);
          applyDamageToEnemy(
            arena,
            enemy,
            dmg,
            def.element,
            isCrit,
            relics,
            rng,
            Math.cos(angle) * kb,
            Math.sin(angle) * kb,
            false,
            startX,
            startY,
          );
        }
      }
      break;
    }

    case "mine": {
      const mx = Math.max(
        48,
        Math.min(arena.width - 48, arena.player.x + Math.cos(angle) * stats.range),
      );
      const my = Math.max(
        48,
        Math.min(arena.height - 48, arena.player.y + Math.sin(angle) * stats.range),
      );
      arena.hazards.push({
        id: nextUid(arena, "hz"),
        kind: "mine",
        fromPlayer: true,
        x: mx,
        y: my,
        radius: stats.projectileRadius,
        damage: dmg,
        element: def.element,
        life: stats.duration || 7,
        maxLife: stats.duration || 7,
        armed: false,
        tickTimer: 0.35, // arming delay
        color: def.color,
        statusApplied: stats.statusApplied,
        statusDuration: stats.statusDuration,
        statusStacks: stats.statusStacks,
        breakdown: breakdown ?? undefined,
      });
      break;
    }

    case "self": {
      arena.events.push({
        type: "shockwave",
        x: arena.player.x,
        y: arena.player.y,
        radius: 85,
        color: def.color,
        element: def.element,
      });
      break;
    }

    case "dash_strike": {
      const startX = arena.player.x;
      const startY = arena.player.y;
      const dist = stats.dashDistance ?? stats.range;
      arena.player.x += Math.cos(angle) * dist;
      arena.player.y += Math.sin(angle) * dist;
      arena.player.invulnTimer = Math.max(arena.player.invulnTimer, 0.28);
      clampToArena(arena.player, arena);
      resolvePillarOverlap(arena.player, arena.pillars);

      arena.events.push({
        type: "dash",
        x: startX,
        y: startY,
        dirX: Math.cos(angle),
        dirY: Math.sin(angle),
      });
      arena.events.push({
        type: "shockwave",
        x: arena.player.x,
        y: arena.player.y,
        radius: stats.projectileRadius + 24,
        color: def.color,
        element: def.element,
      });

      for (const pillar of [...arena.pillars]) {
        if (!pillar.destructible) continue;
        const dSeg = distPointToSegment(
          pillar.x,
          pillar.y,
          startX,
          startY,
          arena.player.x,
          arena.player.y,
        );
        if (dSeg <= pillar.radius + stats.projectileRadius) {
          damagePillar(arena, pillar, dmg, relics, rng);
        }
      }

      for (const enemy of arena.enemies) {
        if (enemy.hp <= 0) continue;
        const dSeg = distPointToSegment(
          enemy.x,
          enemy.y,
          startX,
          startY,
          arena.player.x,
          arena.player.y,
        );
        if (dSeg <= enemy.radius + stats.projectileRadius) {
          const kb = stats.knockback ?? 220;
          applyStatus(enemy, stats.statusApplied, stats.statusDuration, stats.statusStacks);
          applyDamageToEnemy(
            arena,
            enemy,
            dmg,
            def.element,
            isCrit,
            relics,
            rng,
            Math.cos(angle) * kb,
            Math.sin(angle) * kb,
            false,
            startX,
            startY,
          );
        }
      }
      break;
    }
  }

  // Optional card draw BEFORE returning played card from limbo
  if (stats.drawCards && stats.drawCards > 0) {
    drawCards(arena, stats.drawCards, rng);
  }

  // Exit limbo -> discard or exhaust
  if (stats.exhausts) {
    arena.exhaustPile.push(card);
  } else {
    arena.discardPile.push(card);
  }

  if (!rngOverride) {
    arena.rngState = rng.getState();
  }
  return { cast: true, breakdown };
}

function spawnRadialBurst(
  arena: ArenaState,
  enemy: EnemyEntity,
  count: number,
  angleOffset: number,
  speed: number,
  color: string,
): void {
  for (let i = 0; i < count; i += 1) {
    const a = angleOffset + (i / count) * Math.PI * 2;
    arena.projectiles.push({
      id: nextUid(arena, "ep"),
      fromPlayer: false,
      x: enemy.x + Math.cos(a) * (enemy.radius + 4),
      y: enemy.y + Math.sin(a) * (enemy.radius + 4),
      vx: Math.cos(a) * speed,
      vy: Math.sin(a) * speed,
      radius: enemy.isBoss ? 8 : 6,
      damage: enemy.projectileDamage,
      element: "kinetic",
      life: 4.5,
      maxLife: 4.5,
      pierceLeft: 0,
      ricochetLeft: 0,
      hitIds: [],
      grazed: false,
      color,
      knockback: 0,
      isCrit: false,
    });
  }
}

function fireEnemyTelegraph(
  arena: ArenaState,
  enemy: EnemyEntity,
  relics: RelicInstance[],
  rng: SeededRng,
): boolean {
  const angle = enemy.telegraphAngle;
  const speed = enemy.projectileSpeed;
  const phaseBoost = enemy.isBoss ? enemy.phase - 1 : 0;

  arena.events.push({
    type: "telegraphFire",
    enemyId: enemy.id,
    telegraphType: enemy.telegraphType,
    x: enemy.telegraphX,
    y: enemy.telegraphY,
    angle,
    radius: enemy.telegraphRadius,
  });

  switch (enemy.telegraphType) {
    case "orb_burst": {
      const count = enemy.isBoss ? 8 + phaseBoost * 3 : enemy.isElite ? 6 : 3;
      if (enemy.isBoss) {
        spawnRadialBurst(arena, enemy, count, angle, speed, "#fb7185");
      } else {
        const spread = 0.65;
        for (let i = 0; i < count; i += 1) {
          const offset = count === 1 ? 0 : (i / (count - 1) - 0.5) * spread;
          const a = angle + offset;
          arena.projectiles.push({
            id: nextUid(arena, "ep"),
            fromPlayer: false,
            x: enemy.x + Math.cos(a) * (enemy.radius + 4),
            y: enemy.y + Math.sin(a) * (enemy.radius + 4),
            vx: Math.cos(a) * speed,
            vy: Math.sin(a) * speed,
            radius: 7,
            damage: enemy.projectileDamage,
            element: "kinetic",
            life: 4.2,
            maxLife: 4.2,
            pierceLeft: 0,
            ricochetLeft: 0,
            hitIds: [],
            grazed: false,
            color: "#fb7185",
            knockback: 0,
            isCrit: false,
          });
        }
      }
      break;
    }

    case "line": {
      const shots = enemy.isBoss ? 2 + phaseBoost : enemy.isElite ? 2 : 1;
      for (let i = 0; i < shots; i += 1) {
        const a = angle + (shots === 1 ? 0 : (i / (shots - 1) - 0.5) * 0.14);
        arena.projectiles.push({
          id: nextUid(arena, "ep"),
          fromPlayer: false,
          x: enemy.x + Math.cos(a) * (enemy.radius + 6),
          y: enemy.y + Math.sin(a) * (enemy.radius + 6),
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed,
          radius: 7,
          damage: enemy.projectileDamage,
          element: "chrono",
          life: 3.4,
          maxLife: 3.4,
          pierceLeft: 0,
          ricochetLeft: 0,
          hitIds: [],
          grazed: false,
          color: "#c084fc",
          knockback: 0,
          isCrit: false,
        });
      }
      break;
    }

    case "cone": {
      const count = enemy.isBoss ? 7 + phaseBoost * 2 : 5;
      const arc = enemy.isBoss ? 1.15 : 0.85;
      for (let i = 0; i < count; i += 1) {
        const a = angle + (i / (count - 1) - 0.5) * arc;
        arena.projectiles.push({
          id: nextUid(arena, "ep"),
          fromPlayer: false,
          x: enemy.x + Math.cos(a) * (enemy.radius + 4),
          y: enemy.y + Math.sin(a) * (enemy.radius + 4),
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed,
          radius: 7,
          damage: enemy.projectileDamage,
          element: "pyro",
          life: 3.8,
          maxLife: 3.8,
          pierceLeft: 0,
          ricochetLeft: 0,
          hitIds: [],
          grazed: false,
          color: "#fb923c",
          knockback: 0,
          isCrit: false,
        });
      }
      break;
    }

    case "ring": {
      arena.hazards.push({
        id: nextUid(arena, "hz"),
        kind: "mortar_zone",
        fromPlayer: false,
        x: enemy.telegraphX,
        y: enemy.telegraphY,
        radius: enemy.telegraphRadius,
        damage: enemy.projectileDamage,
        element: "pyro",
        life: 0.25,
        maxLife: 0.25,
        armed: true,
        tickTimer: 0,
        color: "#f97316",
      });
      // Immediately check ring hit once
      const dist = Math.hypot(arena.player.x - enemy.telegraphX, arena.player.y - enemy.telegraphY);
      if (dist <= enemy.telegraphRadius + arena.player.radius * 0.5) {
        damagePlayer(arena, enemy.projectileDamage, relics, rng);
      }
      arena.events.push({
        type: "shockwave",
        x: enemy.telegraphX,
        y: enemy.telegraphY,
        radius: enemy.telegraphRadius,
        color: "#f97316",
        element: "pyro",
      });
      if (enemy.isBoss) {
        spawnRadialBurst(arena, enemy, 8 + phaseBoost * 2, angle + 0.3, speed * 0.85, "#fb923c");
      }
      break;
    }

    case "charge": {
      const chargeSpeed = enemy.isBoss ? 520 : 480;
      enemy.vx = Math.cos(angle) * chargeSpeed;
      enemy.vy = Math.sin(angle) * chargeSpeed;
      enemy.aiState = "attack";
      enemy.stateTimer = 0.38;
      return true;
    }

    case "laser_sweep": {
      const beamCount = enemy.phase >= 3 ? 3 : enemy.phase === 2 ? 2 : 1;
      const sweepDir: 1 | -1 = enemy.laserSweepDir ?? 1;
      enemy.laserSweepDir = sweepDir === 1 ? -1 : 1;
      const angularVel = (enemy.phase >= 3 ? 0.95 : 0.72) * sweepDir;
      const maxLength = 920;
      for (let b = 0; b < beamCount; b += 1) {
        const beamAngle = angle + (b / beamCount) * Math.PI * 2;
        const ray = raycastToPillars(enemy.x, enemy.y, beamAngle, maxLength, arena.pillars);
        arena.hazards.push({
          id: nextUid(arena, "hz"),
          kind: "laser_beam",
          fromPlayer: false,
          x: enemy.x,
          y: enemy.y,
          endX: ray.endX,
          endY: ray.endY,
          radius: 14,
          damage: enemy.projectileDamage,
          element: "chrono",
          life: 1.45,
          maxLife: 1.45,
          armed: true,
          tickTimer: 0.2,
          color: enemy.archetypeId === "boss_singularity" ? "#c084fc" : "#38bdf8",
          sourceEnemyId: enemy.id,
          angle: beamAngle,
          angularVel,
          maxLength,
        });
      }
      break;
    }

    case "lava_zone": {
      const count = enemy.phase >= 2 ? 3 : 2;
      const baseX = enemy.telegraphX;
      const baseY = enemy.telegraphY;
      for (let i = 0; i < count; i += 1) {
        const offsetAngle = angle + (i === 0 ? 0 : (i === 1 ? 1 : -1) * 1.15);
        const offsetDist = i === 0 ? 0 : 120;
        const lx = Math.max(
          85,
          Math.min(arena.width - 85, baseX + Math.cos(offsetAngle) * offsetDist),
        );
        const ly = Math.max(
          85,
          Math.min(arena.height - 85, baseY + Math.sin(offsetAngle) * offsetDist),
        );
        arena.hazards.push({
          id: nextUid(arena, "hz"),
          kind: "lava_pool",
          fromPlayer: false,
          x: lx,
          y: ly,
          radius: 76,
          damage: Math.max(6, Math.round(enemy.projectileDamage * 0.75)),
          element: "pyro",
          life: 6.5,
          maxLife: 6.5,
          armed: true,
          tickTimer: 0.45,
          color: "#f97316",
        });
      }
      break;
    }

    case "gravity_well": {
      const wx = Math.max(100, Math.min(arena.width - 100, enemy.telegraphX));
      const wy = Math.max(100, Math.min(arena.height - 100, enemy.telegraphY));
      arena.hazards.push({
        id: nextUid(arena, "hz"),
        kind: "gravity_well",
        fromPlayer: false,
        x: wx,
        y: wy,
        radius: 175,
        damage: Math.max(6, Math.round(enemy.projectileDamage * 0.7)),
        element: "chrono",
        life: 5.5,
        maxLife: 5.5,
        armed: true,
        tickTimer: 0.42,
        color: "#a855f7",
        pullStrength: 215,
      });
      break;
    }

    case "chrono_warp": {
      const wx = Math.max(100, Math.min(arena.width - 100, enemy.telegraphX));
      const wy = Math.max(100, Math.min(arena.height - 100, enemy.telegraphY));
      arena.hazards.push({
        id: nextUid(arena, "hz"),
        kind: "chrono_warp",
        fromPlayer: false,
        x: wx,
        y: wy,
        radius: 155,
        damage: 0,
        element: "chrono",
        life: 5.5,
        maxLife: 5.5,
        armed: true,
        tickTimer: 0,
        color: "#fbbf24",
      });
      break;
    }

    case "summon": {
      const liveMinions = arena.enemies.filter((e) => e.hp > 0 && e.summonerId === enemy.id).length;
      const totalAlive = arena.enemies.filter((e) => e.hp > 0).length;
      const allowance = Math.min(
        MAX_MINIONS_PER_CONDUIT - liveMinions,
        MAX_ARENA_ENEMIES - totalAlive,
        2,
      );
      let spawned = 0;
      for (let i = 0; i < allowance; i += 1) {
        const a = angle + (i === 0 ? 0.65 : -0.65);
        const child = spawnEnemy(arena, { archetypeId: "shardling" }, rng, i, 2, {
          x: enemy.x + Math.cos(a) * (enemy.radius + 32),
          y: enemy.y + Math.sin(a) * (enemy.radius + 32),
          summonerId: enemy.id,
        });
        resolvePillarOverlap(child, arena.pillars);
        arena.enemies.push(child);
        spawned += 1;
      }
      if (spawned > 0) {
        arena.events.push({
          type: "summon",
          x: enemy.x,
          y: enemy.y,
          count: spawned,
          summonerId: enemy.id,
        });
      }
      break;
    }
  }
  return false;
}

/**
 * Advance the arena simulation by one fixed real-time timestep `realDt` (seconds).
 * Clears `arena.events` at the start of each step so consumers read only fresh events.
 */
export function stepArena(
  arena: ArenaState,
  input: InputState,
  realDt: number,
  relics: RelicInstance[],
): void {
  arena.events = [];
  if (arena.cleared || arena.failed) return;

  const clampedRealDt = Math.max(0, Math.min(0.05, realDt));
  arena.realElapsed += clampedRealDt;

  // Hit-stop freezes motion briefly on impactful kills/phase shifts
  if (arena.hitStopTimer > 0) {
    arena.hitStopTimer = Math.max(0, arena.hitStopTimer - clampedRealDt);
    arena.trauma = Math.max(0, arena.trauma - clampedRealDt * 1.6);
    return;
  }

  arena.trauma = Math.max(0, arena.trauma - clampedRealDt * 1.8);

  // Update aim angle from world-space cursor
  const aimDx = input.aimX - arena.player.x;
  const aimDy = input.aimY - arena.player.y;
  if (Math.hypot(aimDx, aimDy) > 1) {
    arena.player.aimAngle = Math.atan2(aimDy, aimDx);
  }

  // Handle dash input
  if (input.dashPressed) {
    tryDash(arena, input.moveX, input.moveY, relics);
  }

  // Decay cast cooldown timer in real time
  if (arena.castCooldown && arena.castCooldown > 0) {
    arena.castCooldown = Math.max(0, arena.castCooldown - clampedRealDt);
  }

  // Handle card cast input (or left-click quick-cast slot 0 if affordable)
  const rng = createRng(arena.rngState);
  if (input.cyclePressed) {
    cycleHand(arena, rng);
  }
  const canCast = (arena.castCooldown ?? 0) <= 0;
  if (canCast && input.castSlot !== null && input.castSlot >= 0) {
    const res = castCardSlot(arena, input.castSlot, relics, rng);
    if (res.cast) arena.castCooldown = CAST_INPUT_COOLDOWN;
  } else if (canCast && input.firePressed) {
    for (let i = 0; i < arena.hand.length; i += 1) {
      const candidate = arena.hand[i];
      if (!candidate) continue;
      const stats = getCardStats(getCardDef(candidate.defId), candidate.upgraded);
      const effectiveCost =
        arena.dailyModifierId === "overclocked" && arena.elapsed < 4
          ? Math.max(0, stats.cost - 1)
          : stats.cost;
      if (arena.player.flux >= effectiveCost) {
        const res = castCardSlot(arena, i, relics, rng);
        if (res.cast) arena.castCooldown = CAST_INPUT_COOLDOWN;
        break;
      }
    }
  }

  // Decay cast time-tail timer in real time
  if (arena.castTimeTail > 0) {
    arena.castTimeTail = Math.max(0, arena.castTimeTail - clampedRealDt);
  }

  // Kinetic Time Dilation: slow when standing still, snap to 1.0 when moving/dashing/casting
  const moveMag = Math.hypot(input.moveX, input.moveY);
  const isMoving = moveMag > 0.05;
  const isActive = isMoving || arena.player.dashTimer > 0 || arena.castTimeTail > 0;
  const inChronoWarp = arena.hazards.some(
    (hz) =>
      hz.kind === "chrono_warp" &&
      Math.hypot(arena.player.x - hz.x, arena.player.y - hz.y) <= hz.radius,
  );
  arena.inChronoWarp = inChronoWarp;
  const baseSlowFloor = arena.dailyModifierId === "chronostorm" ? 0.03 : TIME_SCALE_SLOW;
  const slowFloor = inChronoWarp ? Math.max(baseSlowFloor, 0.38) : baseSlowFloor;
  arena.targetTimeScale = isActive ? TIME_SCALE_ACTIVE : slowFloor;

  const lerpRate = isActive ? 18 : 12;
  arena.timeScale +=
    (arena.targetTimeScale - arena.timeScale) * Math.min(1, clampedRealDt * lerpRate);
  if (Math.abs(arena.timeScale - arena.targetTimeScale) < 0.005) {
    arena.timeScale = arena.targetTimeScale;
  }

  if (isActive !== arena.wasTimeActive) {
    arena.wasTimeActive = isActive;
    arena.events.push({
      type: "timeSnap",
      toActive: isActive,
      timeScale: arena.timeScale,
    });
  }

  const simDt = clampedRealDt * arena.timeScale;
  arena.elapsed += simDt;

  // Player timers
  const player = arena.player;
  if (player.invulnTimer > 0) player.invulnTimer = Math.max(0, player.invulnTimer - clampedRealDt);
  if (player.dashCooldown > 0) player.dashCooldown = Math.max(0, player.dashCooldown - simDt);
  if (player.cycleCooldown > 0) {
    player.cycleCooldown = Math.max(0, player.cycleCooldown - clampedRealDt);
  }
  if (player.reprisalCooldown > 0) {
    player.reprisalCooldown = Math.max(0, player.reprisalCooldown - clampedRealDt);
  }

  // Flux trickles in slow-mo so players never soft-lock, while active play regenerates 10x faster
  const fluxDt = Math.max(simDt, clampedRealDt * 0.1);
  player.flux = Math.min(player.maxFlux, player.flux + player.fluxRegen * fluxDt);

  // Combo decay
  if (player.comboTimer > 0) {
    player.comboTimer = Math.max(0, player.comboTimer - simDt);
    if (player.comboTimer === 0) {
      player.comboCount = 0;
    }
  }

  // Dynamic hand refill
  if (arena.hand.length < HAND_SIZE) {
    arena.cardDrawTimer -= clampedRealDt;
    if (arena.cardDrawTimer <= 0) {
      drawCards(arena, 1, rng);
      arena.cardDrawTimer = CARD_REFILL_INTERVAL;
    }
  }

  // Player movement
  if (player.dashTimer > 0) {
    player.dashTimer = Math.max(0, player.dashTimer - clampedRealDt);
    player.vx = player.dashDirX * DASH_SPEED;
    player.vy = player.dashDirY * DASH_SPEED;
    player.x += player.vx * clampedRealDt;
    player.y += player.vy * clampedRealDt;
  } else if (isMoving) {
    const nx = input.moveX / moveMag;
    const ny = input.moveY / moveMag;
    player.vx = nx * player.speed;
    player.vy = ny * player.speed;
    player.x += player.vx * simDt;
    player.y += player.vy * simDt;
  } else {
    player.vx = 0;
    player.vy = 0;
  }
  clampToArena(player, arena);
  resolvePillarOverlap(player, arena.pillars);

  // Decay pillar hit flashes
  for (const pillar of arena.pillars) {
    if (pillar.hitFlash && pillar.hitFlash > 0) {
      pillar.hitFlash = Math.max(0, pillar.hitFlash - clampedRealDt);
    }
  }

  // Update hazards (mines, beam traces, mortar zones, boss hazards)
  for (let i = arena.hazards.length - 1; i >= 0; i -= 1) {
    const hz = arena.hazards[i] as NonNullable<(typeof arena.hazards)[number]>;
    const dt = hz.kind === "beam_trace" || hz.kind === "mortar_zone" ? clampedRealDt : simDt;
    hz.life -= dt;

    if (hz.kind === "mine") {
      if (!hz.armed) {
        hz.tickTimer -= simDt;
        if (hz.tickTimer <= 0) hz.armed = true;
      } else {
        const triggered =
          hz.life <= 0 ||
          arena.enemies.some(
            (e) => e.hp > 0 && Math.hypot(e.x - hz.x, e.y - hz.y) <= hz.radius + e.radius,
          );
        if (triggered) {
          arena.events.push({
            type: "shockwave",
            x: hz.x,
            y: hz.y,
            radius: hz.radius,
            color: hz.color,
            element: hz.element,
          });
          for (const pillar of [...arena.pillars]) {
            if (!pillar.destructible) continue;
            if (Math.hypot(pillar.x - hz.x, pillar.y - hz.y) <= hz.radius + pillar.radius) {
              damagePillar(arena, pillar, hz.damage, relics, rng);
            }
          }
          for (const enemy of arena.enemies) {
            if (enemy.hp <= 0) continue;
            const d = Math.hypot(enemy.x - hz.x, enemy.y - hz.y);
            if (d <= hz.radius + enemy.radius) {
              const a = Math.atan2(enemy.y - hz.y, enemy.x - hz.x);
              applyStatus(enemy, hz.statusApplied, hz.statusDuration, hz.statusStacks);
              applyDamageToEnemy(
                arena,
                enemy,
                hz.damage,
                hz.element,
                hz.breakdown?.crit ?? false,
                relics,
                rng,
                Math.cos(a) * 200,
                Math.sin(a) * 200,
              );
            }
          }
          arena.hazards.splice(i, 1);
          continue;
        }
      }
    } else if (hz.kind === "fire_pool" && hz.fromPlayer) {
      hz.tickTimer -= simDt;
      if (hz.tickTimer <= 0) {
        hz.tickTimer = 0.45;
        for (const enemy of arena.enemies) {
          if (enemy.hp <= 0) continue;
          if (Math.hypot(enemy.x - hz.x, enemy.y - hz.y) <= hz.radius + enemy.radius) {
            applyStatus(enemy, hz.statusApplied, hz.statusDuration, hz.statusStacks);
            applyDamageToEnemy(arena, enemy, hz.damage, hz.element, false, relics, rng);
          }
        }
      }
    } else if (hz.kind === "laser_beam" && !hz.fromPlayer) {
      const source = arena.enemies.find((e) => e.id === hz.sourceEnemyId && e.hp > 0);
      if (!source) {
        arena.hazards.splice(i, 1);
        continue;
      }
      hz.x = source.x;
      hz.y = source.y;
      hz.angle = (hz.angle ?? 0) + (hz.angularVel ?? 0.72) * simDt;
      const ray = raycastToPillars(hz.x, hz.y, hz.angle, hz.maxLength ?? 920, arena.pillars);
      hz.endX = ray.endX;
      hz.endY = ray.endY;
      hz.tickTimer -= simDt;
      if (hz.tickTimer <= 0) {
        const dist = distPointToSegment(player.x, player.y, hz.x, hz.y, hz.endX, hz.endY);
        if (dist <= hz.radius + player.radius) {
          hz.tickTimer = 0.24;
          damagePlayer(arena, hz.damage, relics, rng);
        }
      }
    } else if (hz.kind === "lava_pool" && !hz.fromPlayer) {
      hz.tickTimer -= simDt;
      if (hz.tickTimer <= 0) {
        if (Math.hypot(player.x - hz.x, player.y - hz.y) <= hz.radius + player.radius * 0.4) {
          hz.tickTimer = 0.45;
          damagePlayer(arena, hz.damage, relics, rng);
        }
      }
    } else if (hz.kind === "gravity_well" && !hz.fromPlayer) {
      const gx = hz.x - player.x;
      const gy = hz.y - player.y;
      const dist = Math.hypot(gx, gy);
      if (dist <= hz.radius && dist > 6 && player.dashTimer <= 0) {
        const pull = (hz.pullStrength ?? 215) * (1 - dist / hz.radius);
        player.x += (gx / dist) * pull * simDt;
        player.y += (gy / dist) * pull * simDt;
        clampToArena(player, arena);
        resolvePillarOverlap(player, arena.pillars);
      }
      hz.tickTimer -= simDt;
      if (hz.tickTimer <= 0 && dist <= 38 + player.radius * 0.4) {
        hz.tickTimer = 0.42;
        damagePlayer(arena, hz.damage, relics, rng);
      }
    }

    if (hz.life <= 0) {
      arena.hazards.splice(i, 1);
    }
  }

  // Update enemies & AI FSM
  const ascMods = getAscensionModifiers(arena.ascension);
  for (const enemy of arena.enemies) {
    if (enemy.hp <= 0) continue;
    if (enemy.hitFlash > 0) enemy.hitFlash = Math.max(0, enemy.hitFlash - clampedRealDt);
    if (enemy.reactionCooldown > 0) {
      enemy.reactionCooldown = Math.max(0, enemy.reactionCooldown - clampedRealDt);
    }
    if (enemy.stateDwellTimer && enemy.stateDwellTimer > 0) {
      enemy.stateDwellTimer = Math.max(0, enemy.stateDwellTimer - simDt);
    }

    // Status ticks
    if (enemy.statuses.fracture > 0) {
      enemy.statuses.fracture = Math.max(0, enemy.statuses.fracture - simDt);
    }
    if (enemy.statuses.stasis > 0) {
      enemy.statuses.stasis = Math.max(0, enemy.statuses.stasis - simDt);
    }
    if (enemy.statuses.scorch > 0) {
      enemy.statuses.scorch = Math.max(0, enemy.statuses.scorch - simDt);
      enemy.scorchTickTimer -= simDt;
      if (enemy.scorchTickTimer <= 0) {
        enemy.scorchTickTimer = 0.5;
        const dot = Math.max(2, enemy.statuses.scorchStacks * 6);
        applyDamageToEnemy(arena, enemy, dot, "pyro", false, relics, rng, 0, 0, true);
        if (enemy.hp <= 0) continue;
      }
      if (enemy.statuses.scorch <= 0) enemy.statuses.scorchStacks = 0;
    }

    const stasisMult = enemy.statuses.stasis > 0 ? 0.35 : 1.0;
    const enemyDt = simDt * stasisMult;
    const def = getEnemyDef(enemy.archetypeId);

    const dx = player.x - enemy.x;
    const dy = player.y - enemy.y;
    const toPlayer = Math.atan2(dy, dx);

    // Bulwark has capped turn speed while moving and locks facing during telegraph/attack
    if (enemy.archetypeId === "bulwark") {
      if (enemy.aiState === "move") {
        const diff = normalizeAngle(toPlayer - enemy.facingAngle);
        const maxTurn = 1.8 * enemyDt;
        enemy.facingAngle += Math.max(-maxTurn, Math.min(maxTurn, diff));
      }
    } else {
      enemy.facingAngle = toPlayer;
    }

    if (enemy.aiState === "phase_shift") {
      enemy.stateTimer -= enemyDt;
      if (enemy.stateTimer <= 0) {
        enemy.aiState = "move";
        enemy.stateDwellTimer = 0.25;
        enemy.attackCooldown = 0.85 * ascMods.enemyCooldownMult;
      }
      continue;
    }

    if (enemy.aiState === "telegraph") {
      enemy.telegraphTimer -= enemyDt;
      if (enemy.telegraphType === "line" || enemy.telegraphType === "charge") {
        // Track player softly early in telegraph, lock angle in final 35%
        if (enemy.telegraphTimer > enemy.telegraphDuration * 0.35) {
          enemy.telegraphAngle = toPlayer;
        }
      }
      if (enemy.telegraphTimer <= 0) {
        const startedCharge = fireEnemyTelegraph(arena, enemy, relics, rng);
        if (!startedCharge) {
          enemy.aiState = "recover";
          enemy.stateTimer = enemy.isBoss ? 0.45 : 0.65;
          enemy.stateDwellTimer = 0.25;
          const phaseCdFactor = enemy.isBoss ? Math.max(0.62, 1 - (enemy.phase - 1) * 0.16) : 1;
          const p3Mult = enemy.isBoss && enemy.phase >= 3 ? ascMods.bossP3SpeedMult : 1;
          enemy.attackCooldown =
            def.attackCooldown * phaseCdFactor * ascMods.enemyCooldownMult * p3Mult;
        }
      }
      continue;
    }

    if (enemy.aiState === "attack") {
      // Charge motion
      enemy.x += enemy.vx * enemyDt;
      enemy.y += enemy.vy * enemyDt;
      clampToArena(enemy, arena);
      resolvePillarOverlap(enemy, arena.pillars);
      enemy.stateTimer -= enemyDt;
      if (enemy.stateTimer <= 0) {
        enemy.vx = 0;
        enemy.vy = 0;
        enemy.aiState = "recover";
        enemy.stateTimer = 0.55;
        enemy.stateDwellTimer = 0.25;
        enemy.attackCooldown = def.attackCooldown * ascMods.enemyCooldownMult;
      }
    } else if (enemy.aiState === "recover") {
      enemy.stateTimer -= enemyDt;
      if (enemy.stateTimer <= 0) {
        enemy.aiState = "move";
        enemy.stateDwellTimer = 0.2;
      }
    } else {
      // Priority-truncated obstacle avoidance steering + stuck recovery
      const vel = computeSteeredVelocity(enemy, arena);
      enemy.vx = vel.vx;
      enemy.vy = vel.vy;
      enemy.x += enemy.vx * enemyDt;
      enemy.y += enemy.vy * enemyDt;

      clampToArena(enemy, arena);
      resolvePillarOverlap(enemy, arena.pillars);
      updateStuckDetector(enemy, enemyDt);

      enemy.attackCooldown -= enemyDt;
      if (enemy.attackCooldown <= 0 && (enemy.stateDwellTimer ?? 0) <= 0) {
        enemy.aiState = "telegraph";
        enemy.stateDwellTimer = 0.2;
        enemy.telegraphType = chooseEnemyTelegraph(enemy, arena);
        const p3TelegraphMult = enemy.isBoss && enemy.phase >= 3 ? ascMods.bossP3SpeedMult : 1;
        const baseTelegraph = enemy.isBoss
          ? Math.max(0.46, def.telegraphDuration - (enemy.phase - 1) * 0.08)
          : def.telegraphDuration;
        enemy.telegraphDuration = baseTelegraph * ascMods.telegraphDurationMult * p3TelegraphMult;
        enemy.telegraphTimer = enemy.telegraphDuration;
        enemy.telegraphAngle = enemy.archetypeId === "bulwark" ? enemy.facingAngle : toPlayer;
        const targetAtPlayer =
          enemy.telegraphType === "ring" ||
          enemy.telegraphType === "lava_zone" ||
          enemy.telegraphType === "gravity_well" ||
          enemy.telegraphType === "chrono_warp";
        enemy.telegraphX = targetAtPlayer ? player.x : enemy.x;
        enemy.telegraphY = targetAtPlayer ? player.y : enemy.y;
        enemy.telegraphRadius =
          enemy.telegraphType === "gravity_well"
            ? 175
            : enemy.telegraphType === "chrono_warp"
              ? 155
              : enemy.telegraphType === "lava_zone"
                ? 76
                : enemy.isBoss
                  ? 120
                  : 84;
      }
    }

    // Contact damage against player
    const pd = Math.hypot(player.x - enemy.x, player.y - enemy.y);
    if (pd <= player.radius + enemy.radius - 2) {
      damagePlayer(arena, enemy.contactDamage, relics, rng);
    }
  }

  // Update projectiles (collision, ricochet, pierce, graze)
  for (let i = arena.projectiles.length - 1; i >= 0; i -= 1) {
    const p = arena.projectiles[i] as NonNullable<(typeof arena.projectiles)[number]>;
    const prevX = p.x;
    const prevY = p.y;
    const warpMult =
      !p.fromPlayer &&
      arena.hazards.some(
        (hz) => hz.kind === "chrono_warp" && Math.hypot(p.x - hz.x, p.y - hz.y) <= hz.radius,
      )
        ? 1.35
        : 1.0;
    p.x += p.vx * simDt * warpMult;
    p.y += p.vy * simDt * warpMult;
    p.life -= simDt;

    if (p.life <= 0 || p.x < 10 || p.x > arena.width - 10 || p.y < 10 || p.y > arena.height - 10) {
      arena.projectiles.splice(i, 1);
      continue;
    }

    // Pillar collisions (damage destructible cover/heat vents on player hit; bounce if ricochetLeft > 0)
    let hitPillar = false;
    for (const pillar of [...arena.pillars]) {
      const dx = p.x - pillar.x;
      const dy = p.y - pillar.y;
      const dist = Math.hypot(dx, dy);
      if (dist <= p.radius + pillar.radius) {
        if (p.fromPlayer && pillar.destructible) {
          damagePillar(arena, pillar, p.damage, relics, rng);
        }
        if (p.ricochetLeft > 0 && dist > 0.001 && arena.pillars.includes(pillar)) {
          const nx = dx / dist;
          const ny = dy / dist;
          const dot = p.vx * nx + p.vy * ny;
          p.vx -= 2 * dot * nx;
          p.vy -= 2 * dot * ny;
          const push = p.radius + pillar.radius - dist + 2;
          p.x += nx * push;
          p.y += ny * push;
          p.ricochetLeft -= 1;
          p.hitIds = [];
        } else {
          hitPillar = true;
        }
        break;
      }
    }
    if (hitPillar) {
      arena.projectiles.splice(i, 1);
      continue;
    }

    if (p.fromPlayer) {
      let consumed = false;
      for (const enemy of arena.enemies) {
        if (enemy.hp <= 0 || p.hitIds.includes(enemy.id)) continue;
        const dist = Math.hypot(enemy.x - p.x, enemy.y - p.y);
        if (dist <= enemy.radius + p.radius) {
          p.hitIds.push(enemy.id);
          const a = Math.atan2(p.vy, p.vx);
          applyStatus(enemy, p.statusApplied, p.statusDuration, p.statusStacks);
          applyDamageToEnemy(
            arena,
            enemy,
            p.damage,
            p.element,
            p.isCrit,
            relics,
            rng,
            Math.cos(a) * p.knockback,
            Math.sin(a) * p.knockback,
            false,
            prevX,
            prevY,
          );
          if (p.pierceLeft > 0) {
            p.pierceLeft -= 1;
          } else {
            consumed = true;
            break;
          }
        }
      }
      if (consumed) {
        arena.projectiles.splice(i, 1);
      }
    } else {
      // Enemy projectile vs player hit or near-miss GRAZE
      const dist = Math.hypot(player.x - p.x, player.y - p.y);
      const grazeMargin = GRAZE_MARGIN + (arena.dailyModifierId === "chronostorm" ? 18 : 0);
      if (dist <= player.radius + p.radius) {
        damagePlayer(arena, p.damage, relics, rng);
        arena.projectiles.splice(i, 1);
      } else if (!p.grazed && dist <= player.radius + grazeMargin + p.radius) {
        p.grazed = true;
        const affixTotals = computeRelicAffixTotals(relics);
        const fluxGained = 10 + affixTotals.grazeFlux;
        player.flux = Math.min(player.maxFlux, player.flux + fluxGained);
        player.grazedCount += 1;
        player.comboCount += 1;
        player.comboTimer = 3.5;
        if (player.comboCount > arena.maxComboInArena) {
          arena.maxComboInArena = player.comboCount;
        }
        triggerRelicEvent("onGraze", relics, player);
        arena.events.push({
          type: "graze",
          x: player.x,
          y: player.y,
          fluxGained,
          comboCount: player.comboCount,
        });
      }
    }
  }

  // Update pickups (gentle magnet pull when near player)
  for (let i = arena.pickups.length - 1; i >= 0; i -= 1) {
    const pk = arena.pickups[i] as NonNullable<(typeof arena.pickups)[number]>;
    pk.life -= simDt;
    pk.vx *= 0.92;
    pk.vy *= 0.92;
    const dx = player.x - pk.x;
    const dy = player.y - pk.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 160 && dist > 1) {
      pk.x += (dx / dist) * 320 * clampedRealDt;
      pk.y += (dy / dist) * 320 * clampedRealDt;
    } else {
      pk.x += pk.vx * simDt;
      pk.y += pk.vy * simDt;
    }

    if (dist <= player.radius + 18) {
      if (pk.kind === "flux_shard") {
        player.flux = Math.min(player.maxFlux, player.flux + pk.value);
      } else if (pk.kind === "repair_mote") {
        player.hp = Math.min(player.maxHp, player.hp + pk.value);
      }
      arena.events.push({
        type: "pickup",
        kind: pk.kind,
        x: pk.x,
        y: pk.y,
        value: pk.value,
      });
      arena.pickups.splice(i, 1);
      continue;
    }

    if (pk.life <= 0) {
      arena.pickups.splice(i, 1);
    }
  }

  // Remove dead enemies
  arena.enemies = arena.enemies.filter((e) => e.hp > 0);

  // Check wave / arena clear
  if (arena.enemies.length === 0 && !arena.failed) {
    if (arena.wave + 1 < arena.maxWaves) {
      if (arena.waveDelayTimer <= 0) {
        arena.waveDelayTimer = 0.55;
        arena.events.push({
          type: "levelClear",
          wave: arena.wave + 1,
          maxWaves: arena.maxWaves,
          arenaCleared: false,
        });
      } else {
        arena.waveDelayTimer -= clampedRealDt;
        if (arena.waveDelayTimer <= 0) {
          arena.wave += 1;
          spawnWave(arena, arena.wave, rng);
        }
      }
    } else {
      arena.cleared = true;
      arena.events.push({
        type: "levelClear",
        wave: arena.wave + 1,
        maxWaves: arena.maxWaves,
        arenaCleared: true,
      });
    }
  }

  arena.rngState = rng.getState();
}

function normalizeAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function distPointToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const vx = x2 - x1;
  const vy = y2 - y1;
  const lenSq = vx * vx + vy * vy;
  if (lenSq < 0.0001) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * vx + (py - y1) * vy) / lenSq));
  return Math.hypot(px - (x1 + t * vx), py - (y1 + t * vy));
}
