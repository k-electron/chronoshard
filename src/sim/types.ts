export type AspectId = "chronomancer" | "pyroclast" | "aegis";

export type CardTag = "chrono" | "pyro" | "aegis" | "strike" | "aoe" | "utility" | "shard";

export type CardTargetType =
  | "projectile"
  | "arc"
  | "nova"
  | "beam"
  | "mine"
  | "self"
  | "dash_strike";

export type CardRarity = "starter" | "common" | "rare" | "mythic";

export type ElementType = "chrono" | "pyro" | "aegis" | "kinetic";

export type StatusType = "fracture" | "scorch" | "stasis";

export interface CardStats {
  cost: number;
  baseDamage: number;
  projectileCount: number;
  projectileSpeed: number;
  projectileRadius: number;
  spreadAngle: number;
  range: number;
  arcAngle: number;
  aegisGain: number;
  fluxGain: number;
  healGain: number;
  pierce: number;
  ricochet: number;
  duration: number;
  statusApplied?: StatusType;
  statusDuration?: number;
  statusStacks?: number;
  exhausts?: boolean;
  drawCards?: number;
  knockback?: number;
  dashDistance?: number;
}

export interface CardDef {
  id: string;
  name: string;
  description: string;
  upgradedDescription: string;
  rarity: CardRarity;
  targetType: CardTargetType;
  element: ElementType;
  tags: CardTag[];
  base: CardStats;
  upgraded: CardStats;
  color: string;
}

export interface CardInstance {
  uid: string;
  defId: string;
  upgraded: boolean;
}

export type RelicRarity = "common" | "rare" | "mythic";

export type RelicTrigger =
  | "base"
  | "addMult"
  | "xMult"
  | "onGraze"
  | "onDash"
  | "onKill"
  | "onCast"
  | "onReaction";

export type RelicAffixStat =
  | "maxHp"
  | "fluxRegen"
  | "maxFlux"
  | "speed"
  | "critChance"
  | "critDamage"
  | "aegisOnCast"
  | "flatDamage"
  | "multBonus"
  | "grazeFlux"
  | "dashCooldownReduction"
  | "goldBonus";

export interface RelicAffix {
  id: string;
  label: string;
  stat: RelicAffixStat;
  value: number;
}

export interface RelicDef {
  id: string;
  name: string;
  icon: string;
  description: string;
  rarity: RelicRarity;
  trigger: RelicTrigger;
  elementFilter?: ElementType;
  tagFilter?: CardTag;
  baseValue: number;
  maxCounter?: number;
  accentColor: string;
}

export interface RelicInstance {
  uid: string;
  defId: string;
  rarity: RelicRarity;
  affixes: RelicAffix[];
  counter: number;
}

export type CascadeStepKind = "base" | "addMult" | "xMult" | "bonus";

export interface CascadeStep {
  relicUid: string;
  relicName: string;
  icon: string;
  kind: CascadeStepKind;
  valueText: string;
  runningBase: number;
  runningMult: number;
}

export interface DamageBreakdown {
  base: number;
  mult: number;
  total: number;
  crit: boolean;
  element: ElementType;
  steps: CascadeStep[];
}

export type EnemyArchetypeId =
  | "acolyte"
  | "sniper"
  | "charger"
  | "mortar"
  | "prism"
  | "stalker"
  | "weaver"
  | "leech"
  | "bulwark"
  | "splitter"
  | "conduit"
  | "shardling"
  | "boss_archon"
  | "boss_colossus"
  | "boss_singularity";

export type EnemyAiState = "idle" | "move" | "telegraph" | "attack" | "recover" | "phase_shift";

export type TelegraphType =
  | "ring"
  | "cone"
  | "line"
  | "charge"
  | "orb_burst"
  | "laser_sweep"
  | "lava_zone"
  | "gravity_well"
  | "chrono_warp"
  | "summon";

export interface EnemyDef {
  id: EnemyArchetypeId;
  name: string;
  isBoss: boolean;
  isEliteEligible: boolean;
  actMin: number;
  radius: number;
  maxHp: number;
  speed: number;
  contactDamage: number;
  projectileDamage: number;
  projectileSpeed: number;
  attackCooldown: number;
  telegraphDuration: number;
  preferredRange: number;
  telegraphType: TelegraphType;
  scoreValue: number;
  color: string;
  accentColor: string;
}

export interface StatusState {
  fracture: number;
  scorch: number;
  scorchStacks: number;
  stasis: number;
}

export interface EnemyEntity {
  id: string;
  archetypeId: EnemyArchetypeId;
  name: string;
  isBoss: boolean;
  isElite: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  hp: number;
  maxHp: number;
  shield: number;
  speed: number;
  contactDamage: number;
  projectileDamage: number;
  projectileSpeed: number;
  aiState: EnemyAiState;
  stateTimer: number;
  attackCooldown: number;
  telegraphTimer: number;
  telegraphDuration: number;
  telegraphType: TelegraphType;
  telegraphAngle: number;
  telegraphX: number;
  telegraphY: number;
  telegraphRadius: number;
  phase: number;
  facingAngle: number;
  hitFlash: number;
  scorchTickTimer: number;
  reactionCooldown: number;
  statuses: StatusState;
  moveSeed: number;
  orbitDir: 1 | -1;
  /** Directional frontal shield arc (radians, centered on facingAngle) for Bulwark */
  frontShieldArc?: number;
  /** Entity id of the Conduit that summoned this Shardling */
  summonerId?: string;
  /** Deterministic boss pattern cursor */
  bossPatternIndex?: number;
  /** Stuck detection & recovery timers */
  stuckTimer?: number;
  lastCheckX?: number;
  lastCheckY?: number;
  unstuckBoostTimer?: number;
  /** Minimum dwell timer to prevent AI state flicker */
  stateDwellTimer?: number;
  /** Active laser sweep direction for Glass Archon / Singularity Prime */
  laserSweepDir?: 1 | -1;
}

export interface Projectile {
  id: string;
  fromPlayer: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  element: ElementType;
  life: number;
  maxLife: number;
  pierceLeft: number;
  ricochetLeft: number;
  hitIds: string[];
  grazed: boolean;
  color: string;
  statusApplied?: StatusType;
  statusDuration?: number;
  statusStacks?: number;
  knockback: number;
  isCrit: boolean;
  breakdown?: DamageBreakdown;
}

export type HazardKind =
  | "mine"
  | "fire_pool"
  | "mortar_zone"
  | "beam_trace"
  | "stasis_field"
  | "lava_pool"
  | "gravity_well"
  | "laser_beam"
  | "chrono_warp";

export interface Hazard {
  id: string;
  kind: HazardKind;
  fromPlayer: boolean;
  x: number;
  y: number;
  radius: number;
  endX?: number;
  endY?: number;
  damage: number;
  element: ElementType;
  life: number;
  maxLife: number;
  armed: boolean;
  tickTimer: number;
  color: string;
  statusApplied?: StatusType;
  statusDuration?: number;
  statusStacks?: number;
  breakdown?: DamageBreakdown;
  sourceEnemyId?: string;
  angle?: number;
  angularVel?: number;
  maxLength?: number;
  pullStrength?: number;
}

export type PillarKind = "obsidian" | "crystal" | "heat_vent";

export interface Pillar {
  id: string;
  x: number;
  y: number;
  radius: number;
  height: number;
  kind?: PillarKind;
  destructible?: boolean;
  hp?: number;
  maxHp?: number;
  hitFlash?: number;
}

export type PickupKind = "flux_shard" | "repair_mote" | "gold_coin";

export interface Pickup {
  id: string;
  kind: PickupKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  value: number;
  life: number;
}

export type ReactionKind = "shatter" | "meltdown" | "thermal_shock" | "bastion_pulse";

export type VfxEvent =
  | {
      type: "hit";
      x: number;
      y: number;
      damage: number;
      crit: boolean;
      element: ElementType;
      enemyId: string;
      isKill: boolean;
    }
  | {
      type: "kill";
      x: number;
      y: number;
      enemyId: string;
      archetypeId: EnemyArchetypeId;
      isBoss: boolean;
      isElite: boolean;
    }
  | {
      type: "dash";
      x: number;
      y: number;
      dirX: number;
      dirY: number;
    }
  | {
      type: "graze";
      x: number;
      y: number;
      fluxGained: number;
      comboCount: number;
    }
  | {
      type: "cardCast";
      cardDefId: string;
      cardName: string;
      targetType: CardTargetType;
      element: ElementType;
      x: number;
      y: number;
      angle: number;
    }
  | {
      type: "cascade";
      x: number;
      y: number;
      breakdown: DamageBreakdown;
    }
  | {
      type: "reaction";
      reaction: ReactionKind;
      x: number;
      y: number;
      damage: number;
      label: string;
      color: string;
    }
  | {
      type: "tutorialStep";
      stageIndex: number;
      title: string;
      completed: boolean;
    }
  | {
      type: "telegraphFire";
      enemyId: string;
      telegraphType: TelegraphType;
      x: number;
      y: number;
      angle: number;
      radius: number;
    }
  | {
      type: "bossPhase";
      enemyId: string;
      name: string;
      phase: number;
      x: number;
      y: number;
    }
  | {
      type: "timeSnap";
      toActive: boolean;
      timeScale: number;
    }
  | {
      type: "pickup";
      kind: PickupKind;
      x: number;
      y: number;
      value: number;
    }
  | {
      type: "playerHurt";
      x: number;
      y: number;
      damage: number;
      blocked: number;
    }
  | {
      type: "levelClear";
      wave: number;
      maxWaves: number;
      arenaCleared: boolean;
    }
  | {
      type: "shockwave";
      x: number;
      y: number;
      radius: number;
      color: string;
      element: ElementType;
    }
  | {
      type: "pillarBreak";
      x: number;
      y: number;
      kind: PillarKind;
      pillarId: string;
    }
  | {
      type: "shieldDeflect";
      x: number;
      y: number;
      angle: number;
      enemyId: string;
    }
  | {
      type: "summon";
      x: number;
      y: number;
      count: number;
      summonerId: string;
    };

export interface PlayerState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  aimAngle: number;
  hp: number;
  maxHp: number;
  aegis: number;
  flux: number;
  maxFlux: number;
  fluxRegen: number;
  dashCooldown: number;
  dashTimer: number;
  dashDirX: number;
  dashDirY: number;
  invulnTimer: number;
  overheat: number;
  comboCount: number;
  comboTimer: number;
  speed: number;
  grazedCount: number;
  damageDealt: number;
  cycleCooldown: number;
  reprisalCooldown: number;
  dashCount: number;
}

export interface ArenaState {
  width: number;
  height: number;
  timeScale: number;
  targetTimeScale: number;
  hitStopTimer: number;
  trauma: number;
  elapsed: number;
  realElapsed: number;
  wave: number;
  maxWaves: number;
  cleared: boolean;
  failed: boolean;
  player: PlayerState;
  enemies: EnemyEntity[];
  projectiles: Projectile[];
  hazards: Hazard[];
  pillars: Pillar[];
  pickups: Pickup[];
  hand: CardInstance[];
  drawPile: CardInstance[];
  discardPile: CardInstance[];
  exhaustPile: CardInstance[];
  events: VfxEvent[];
  cardDrawTimer: number;
  enemyActBonus: number;
  /** Internal timer keeping time at 1.0 briefly after casting */
  castTimeTail: number;
  /** Internal RNG state owned strictly by this arena */
  rngState: number;
  /** Monotonic entity id counter for deterministic UIDs */
  nextEntityUid: number;
  /** Node type this arena represents */
  nodeType: MapNodeType;
  /** Act index (1..3) */
  act: number;
  /** Ascension tier (0..10) */
  ascension: number;
  /** Daily run modifier id if active */
  dailyModifierId: string | null;
  /** Kills recorded within this arena */
  killsInArena: number;
  elitesKilledInArena: number;
  bossesKilledInArena: number;
  maxHitInArena: number;
  maxComboInArena: number;
  /** Pending wave transition delay */
  waveDelayTimer: number;
  /** Cards cast this arena (for relic counters / score) */
  cardsCastCount: number;
  /** Elemental reactions triggered in this arena */
  reactionsTriggered: number;
  /** Previous active/slow state for emitting timeSnap events */
  wasTimeActive: boolean;
  /** Optional beacon used by guided tutorial stages */
  tutorialBeacon?: { x: number; y: number; radius: number; label: string } | null;
  /** True when inside the Chrono Crucible tutorial arena */
  isTutorial?: boolean;
  /** Arena layout template identifier */
  templateId?: string;
  /** True when the player stands inside a Singularity Prime Chrono Warp field */
  inChronoWarp?: boolean;
  /** Real-time cast cadence cooldown (seconds) enforced inside stepArena */
  castCooldown?: number;
}

export type MapNodeType = "combat" | "elite" | "forge" | "vault" | "event" | "boss";

export interface MapNode {
  id: string;
  act: number;
  row: number;
  col: number;
  type: MapNodeType;
  x: number;
  y: number;
  nextIds: string[];
  prevIds: string[];
  completed: boolean;
}

export interface ActMap {
  act: number;
  title: string;
  rows: number;
  nodes: MapNode[];
}

export interface EventChoiceEffect {
  hpDelta?: number;
  maxHpDelta?: number;
  goldDelta?: number;
  healPercent?: number;
  addRelicRarity?: RelicRarity;
  addCardRarity?: CardRarity;
  upgradeRandomCard?: boolean;
  purgeRandomCard?: boolean;
  addRandomCardCount?: number;
  gambleWinChance?: number;
  gambleWinGold?: number;
  gambleWinRelic?: RelicRarity;
  gambleLoseHp?: number;
  maxFluxDelta?: number;
}

export interface EventChoice {
  id: string;
  label: string;
  description: string;
  costLabel?: string;
  requiresGold?: number;
  requiresMinHp?: number;
  effect: EventChoiceEffect;
}

export interface EventDef {
  id: string;
  title: string;
  flavor: string;
  accentColor: string;
  choices: EventChoice[];
}

export interface RewardOffer {
  gold: number;
  cards: CardInstance[];
  relics: RelicInstance[];
  cardClaimed: boolean;
  relicClaimed: boolean;
  sourceType: MapNodeType;
}

export type ScreenId =
  | "title"
  | "sanctum"
  | "map"
  | "combat"
  | "reward"
  | "forge"
  | "vault"
  | "event"
  | "summary";

export type SanctumUpgradeId =
  | "vitality"
  | "flux_well"
  | "prism_edge"
  | "swift_step"
  | "fortune"
  | "chronodust_gain";

export interface SanctumUpgradeDef {
  id: SanctumUpgradeId;
  name: string;
  description: string;
  maxLevel: number;
  baseCost: number;
  costStep: number;
  valuePerLevel: number;
  unit: string;
  icon: string;
}

export type AspectLoadoutId = "standard" | "alternate";

export interface AspectLoadoutDef {
  id: AspectLoadoutId;
  aspect: AspectId;
  name: string;
  subtitle: string;
  unlockCost: number;
  starterDeckIds: readonly string[];
  starterRelicId: string;
}

export interface AscensionMutatorDef {
  tier: number;
  id: string;
  name: string;
  description: string;
  shortTag: string;
}

export interface AspectDef {
  id: AspectId;
  name: string;
  title: string;
  description: string;
  unlockCost: number;
  starterHp: number;
  starterMaxFlux: number;
  starterFluxRegen: number;
  starterSpeed: number;
  starterRelicId: string;
  color: string;
  accentColor: string;
}

export interface DailyModifier {
  date: string;
  seed: number;
  seedCode?: string;
  modifierId: string;
  modifierName: string;
  modifierDesc: string;
}

export type ActionId =
  | "moveUp"
  | "moveDown"
  | "moveLeft"
  | "moveRight"
  | "dash"
  | "cast1"
  | "cast2"
  | "cast3"
  | "cast4"
  | "cycleHand"
  | "codex"
  | "deck"
  | "mute";

export type KeyBindingMap = Record<ActionId, string>;

export type TouchControlsMode = "auto" | "on" | "off";

export interface GameSettings {
  masterVolume: number;
  musicVolume: number;
  sfxVolume: number;
  screenShake: number;
  reduceFlashes: boolean;
  highContrastTelegraphs: boolean;
  showInRunHints: boolean;
  showPerfHud?: boolean;
  postProcessing?: boolean;
  touchControls?: TouchControlsMode;
  keyBindings?: Partial<Record<ActionId, string>>;
}

export interface RunHistoryEntry {
  readonly id: string;
  readonly timestamp: string;
  readonly seed: number;
  readonly mode: "standard" | "daily";
  readonly dailyDate: string | null;
  readonly aspect: AspectId;
  readonly loadout: AspectLoadoutId;
  readonly ascension: number;
  readonly won: boolean;
  readonly actReached: number;
  readonly floorReached: number;
  readonly score: number;
  readonly chronodustEarned: number;
  readonly enemiesSlain: number;
  readonly maxCombo: number;
  readonly maxHit: number;
  readonly durationMs: number;
  readonly deck: readonly string[];
  readonly relics: readonly string[];
  readonly causeOfEnd: string;
}

export type TutorialStageId =
  | "time_dilation"
  | "flux_casting"
  | "dash_graze"
  | "aegis_telegraphs"
  | "reactions"
  | "relic_cascade"
  | "graduation";

export interface TutorialObjective {
  id: string;
  label: string;
  done: boolean;
}

export interface TutorialState {
  stageIndex: number;
  stageId: TutorialStageId;
  totalStages: number;
  title: string;
  subtitle: string;
  mechanicTip: string;
  objectives: TutorialObjective[];
  completed: boolean;
  rewardGranted: boolean;
  reorderedInStage6: boolean;
  castAfterReorderInStage6: boolean;
  stageElapsed: number;
}

export interface SanctumSave {
  version: 1;
  profileId: string;
  callsign: string;
  chronodust: number;
  totalRuns: number;
  victories: number;
  bestScore: number;
  bestAscension: number;
  unlockedAspects: AspectId[];
  unlockedLoadouts: string[];
  selectedLoadouts: Record<AspectId, AspectLoadoutId>;
  upgrades: Record<SanctumUpgradeId, number>;
  selectedAspect: AspectId;
  selectedAscension: number;
  tutorialCompleted: boolean;
  dismissedHints: string[];
  settings: GameSettings;
  runHistory?: RunHistoryEntry[];
}

export interface RunSummary {
  seed: number;
  mode: "standard" | "daily";
  dailyDate: string | null;
  aspect: AspectId;
  ascension: number;
  won: boolean;
  actReached: number;
  floorReached: number;
  score: number;
  chronodustEarned: number;
  enemiesSlain: number;
  elitesSlain: number;
  bossesSlain: number;
  maxCombo: number;
  maxHit: number;
  durationMs: number;
  deckSize: number;
  relicCount: number;
  causeOfEnd: string;
}

export interface RunState {
  seed: number;
  mode: "standard" | "daily" | "tutorial";
  dailyDate: string | null;
  dailyModifier: DailyModifier | null;
  aspect: AspectId;
  loadout?: AspectLoadoutId;
  ascension: number;
  act: number;
  floor: number;
  maxActs: number;
  screen: ScreenId;
  map: ActMap;
  mapsByAct: ActMap[];
  visitedNodeIds: string[];
  currentNodeId: string | null;
  hp: number;
  maxHp: number;
  maxFlux: number;
  fluxRegen: number;
  speed: number;
  gold: number;
  deck: CardInstance[];
  relics: RelicInstance[];
  arena: ArenaState | null;
  reward: RewardOffer | null;
  currentEvent: EventDef | null;
  vaultRelics: RelicInstance[];
  forgeActionsLeft: number;
  score: number;
  startTimeMs: number;
  durationMs: number;
  won: boolean;
  enemiesSlain: number;
  elitesSlain: number;
  bossesSlain: number;
  maxCombo: number;
  maxHit: number;
  reactionsTriggered: number;
  pendingEvents: string[];
  lastEventResult: string | null;
  causeOfEnd: string;
  /** Dedicated outer-loop RNG state for deterministic rewards/events */
  rngState: number;
  nextCardUid: number;
  nextRelicUid: number;
  /** Meta bonuses snapshotted at run start */
  metaDamageBonusPct: number;
  metaGoldBonusPct: number;
  metaDustBonusPct: number;
  summary: RunSummary | null;
  tutorial?: TutorialState | null;
}

export interface InputState {
  moveX: number;
  moveY: number;
  aimX: number;
  aimY: number;
  dashPressed: boolean;
  castSlot: number | null;
  firePressed: boolean;
  cyclePressed?: boolean;
}

export const ARENA_WIDTH = 1100;
export const ARENA_HEIGHT = 680;
export const PLAYER_RADIUS = 18;
export const GRAZE_MARGIN = 36;
export const HAND_SIZE = 4;
export const TIME_SCALE_SLOW = 0.05;
export const TIME_SCALE_ACTIVE = 1.0;
