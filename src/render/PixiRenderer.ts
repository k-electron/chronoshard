import {
  Application,
  Assets,
  Container,
  Graphics,
  Rectangle,
  Sprite,
  type Spritesheet,
  Text,
  type Texture,
  TextureStyle,
} from "pixi.js";
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  type ArenaState,
  type AspectId,
  type CardTargetType,
  type CascadeStep,
  type ElementType,
  type Hazard,
  type Pickup,
  type Pillar,
  type Projectile,
  TIME_SCALE_SLOW,
  type VfxEvent,
} from "../sim/types";
import { type ChronoPostFilter, createChronoPostFilterSafe } from "./ChronoPostFilter";
import {
  PALETTE,
  clamp,
  expSmooth,
  getElementColor,
  lerp,
  lerpColor,
  parseHexColor,
} from "./color";
import { drawEnemyEntity, drawEnemySpriteOverlay } from "./enemyDraw";

export interface VisualOptions {
  screenShake?: number;
  reduceFlashes?: boolean;
  highContrastTelegraphs?: boolean;
  postProcessing?: boolean;
}

export interface PreviewCardSpec {
  targetType: CardTargetType;
  range: number;
  arcAngle: number;
  spreadAngle: number;
  projectileCount: number;
  element: ElementType;
}

export interface PerfSnapshot {
  readonly fps: number;
  readonly avgMs: number;
  readonly p95Ms: number;
  readonly enemies: number;
  readonly projectiles: number;
  readonly hazards: number;
  readonly particles: number;
  readonly backend: string;
}

interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  color: number;
  shape: "diamond" | "circle" | "spark";
  angle: number;
  spin: number;
}

interface Shockwave {
  active: boolean;
  x: number;
  y: number;
  maxRadius: number;
  life: number;
  maxLife: number;
  color: number;
  width: number;
  sides: number;
  rotation: number;
  spin: number;
}

interface Afterimage {
  active: boolean;
  x: number;
  y: number;
  angle: number;
  facing: number;
  tex: Texture | null;
  life: number;
  maxLife: number;
  color: number;
}

interface LightningArc {
  active: boolean;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  life: number;
  maxLife: number;
  color: number;
  seed: number;
}

interface SpeedStreak {
  active: boolean;
  angle: number;
  innerR: number;
  length: number;
  life: number;
  maxLife: number;
  color: number;
}

interface FloatingTextItem {
  active: boolean;
  node: Text;
  x: number;
  y: number;
  vy: number;
  life: number;
  maxLife: number;
  baseScale: number;
}

interface QueuedCallout {
  delay: number;
  x: number;
  y: number;
  text: string;
  color: number;
  size: number;
  vy: number;
  maxLife: number;
  bold: boolean;
}

interface AmbientShard {
  xNorm: number;
  yNorm: number;
  size: number;
  speedX: number;
  speedY: number;
  angle: number;
  spin: number;
  depth: number;
  color: number;
  alpha: number;
}

interface DustMote {
  xNorm: number;
  yNorm: number;
  vx: number;
  vy: number;
  radius: number;
  phase: number;
  isAmber: boolean;
}

interface TitleEmber {
  originX: number;
  originY: number;
  riseHeight: number;
  speed: number;
  driftAmp: number;
  phase: number;
  size: number;
  isIce: boolean;
}

// Locked 26-color pixel palette extras not aliased in PALETTE
const PIXEL_VOID = 0x1b1824;
const PIXEL_KILN_ALT = 0x3e2422;
const PIXEL_VAULT = 0x1a1326;
const PIXEL_VAULT_ALT = 0x2b1f3d;
const PIXEL_UI_ALT = 0x322e42;
const PIXEL_FIRE = 0xe05828;

const TILE_SIZE = 32;
const ARENA_TILE_COLS = Math.ceil(ARENA_WIDTH / TILE_SIZE);
const ARENA_TILE_ROWS = Math.ceil(ARENA_HEIGHT / TILE_SIZE);

const DIORAMA_COLS = 9;
const DIORAMA_ROWS = 2;
const DIORAMA_TILE_PX = 64;
const DIORAMA_TORCH_X = 184;
const MAX_DIORAMA_EMBERS = 28;

const MAX_DECALS = 24;
const MAX_PILLARS = 24;
const MAX_PICKUPS = 32;
const MAX_ENEMIES = 48;
const MAX_PROJECTILES = 128;

const MAX_PARTICLES = 180;
const MAX_SHOCKWAVES = 24;
const MAX_AFTERIMAGES = 16;
const MAX_ARCS = 16;
const MAX_STREAKS = 28;
const MAX_FLOATING_TEXTS = 44;
const MAX_CALLOUT_QUEUE = 24;

const SLOT_COLORS = [
  PALETTE.cyanBright,
  PALETTE.amberBright,
  PALETTE.violetBright,
  PALETTE.emeraldBright,
];

const ARENA_CORNERS: readonly (readonly [number, number])[] = [
  [18, 18],
  [ARENA_WIDTH - 18, 18],
  [ARENA_WIDTH - 18, ARENA_HEIGHT - 18],
  [18, ARENA_HEIGHT - 18],
];
const LASER_CHEVRON_RADII: readonly number[] = [118, 224];
const SUMMON_NODE_OFFSETS: readonly number[] = [0.65, -0.65];
const PLAYER_WING_COS = Math.cos(2.05);
const PLAYER_WING_SIN = Math.sin(2.05);

function drawHex(cx: number, cy: number, r: number, angle = 0): number[] {
  const pts: number[] = [];
  for (let i = 0; i < 6; i += 1) {
    const a = angle + (i / 6) * Math.PI * 2;
    pts.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  return pts;
}

function drawDiamond(g: Graphics, cx: number, cy: number, r: number, angle = 0): void {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const pts = [
    cx + c * r,
    cy + s * r,
    cx - s * (r * 0.62),
    cy + c * (r * 0.62),
    cx - c * r,
    cy - s * r,
    cx + s * (r * 0.62),
    cy - c * (r * 0.62),
  ];
  g.poly(pts, true);
}

function hashTileVariant(col: number, row: number, act: number): number {
  let h = (col * 374761393 + row * 668265263 + act * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  const roll = ((h ^ (h >>> 16)) >>> 0) % 8;
  // Bias toward clean stone variant 0 so dungeon floors stay readable behind bullets
  if (roll < 4) return 0;
  if (roll < 6) return 1;
  if (roll === 6) return 2;
  return 3;
}

export class PixiRenderer {
  private app: Application | null = null;
  private backend = "none";
  private destroyed = false;

  // Handcrafted 16-bit sprite atlas (nearest-neighbor)
  private atlasTextures: Record<string, Texture> = {};
  private hasAtlas = false;

  // Container hierarchy
  private bgLayer = new Container();
  private worldRoot = new Container();
  private arenaLayer = new Container();
  private arenaFloorClip = new Container();
  private arenaTileLayer = new Container();
  private decalLayer = new Container();
  private telegraphLayer = new Container();
  private shadowLayer = new Container();
  private entityLayer = new Container();
  private pillarSpriteLayer = new Container();
  private pickupSpriteLayer = new Container();
  private enemySpriteLayer = new Container();
  private projSpriteLayer = new Container();
  private vfxLayer = new Container();
  private afterimageSpriteLayer = new Container();
  private floatingTextLayer = new Container();
  private hudOverlayLayer = new Container();

  // Living pixel title diorama container & nodes
  private titleDioramaLayer = new Container();
  private titleDioramaGfx = new Graphics();
  private titleTileLayer = new Container();
  private titleLightGfx = new Graphics();
  private titlePropLayer = new Container();
  private titleEmberGfx = new Graphics();
  private titleTileSprites: Sprite[] = [];
  private titleTorchLeft: Sprite | null = null;
  private titleTorchRight: Sprite | null = null;
  private titlePilotSprite: Sprite | null = null;

  // Reusable Graphics nodes
  private bgGfx = new Graphics();
  private arenaStaticGfx = new Graphics();
  private arenaTileMask = new Graphics();
  private arenaFloorInlayGfx = new Graphics();
  private arenaBorderGfx = new Graphics();
  private arenaAnimGfx = new Graphics();
  private telegraphGfx = new Graphics();
  private shadowGfx = new Graphics();
  private pillarGfx = new Graphics();
  private pickupGfx = new Graphics();
  private enemyGfx = new Graphics();
  private enemyHpGfx = new Graphics();
  private playerGfx = new Graphics();
  private playerOverGfx = new Graphics();
  private projGfx = new Graphics();
  private vfxGfx = new Graphics();
  private overlayGfx = new Graphics();
  private reticleGfx = new Graphics();

  // Pooled nearest-neighbor sprites (ZERO per-frame allocations)
  private arenaTileSprites: Sprite[] = [];
  private decalSprites: Sprite[] = [];
  private decalCursor = 0;
  private pillarSprites: Sprite[] = [];
  private pickupSprites: Sprite[] = [];
  private enemySprites: Sprite[] = [];
  private projSprites: Sprite[] = [];
  private playerSprite: Sprite | null = null;
  private lastPlayerFacing = 1;

  // Cached static arena state
  private arenaStaticAct = -1;
  private arenaStaticIsTutorial = false;
  private arenaStaticBuilt = false;
  private lastArenaRef: ArenaState | null = null;
  private lastArenaElapsed = -1;

  // Accessibility & Visual options
  private screenShakeStrength = 1;
  private reduceFlashes = false;
  private highContrastTelegraphs = false;
  private postProcessingEnabled = true;
  private postFilter: ChronoPostFilter | null = null;
  private aberrationPulse = 0;
  private bossPhasePulse = 0;
  private postFxActive = false;
  private readonly arenaFilterRect = new Rectangle(-36, -36, ARENA_WIDTH + 72, ARENA_HEIGHT + 72);

  // Viewport fit transform
  private fitScale = 1;
  private fitOffsetX = 0;
  private fitOffsetY = 0;
  private viewWidth = 1280;
  private viewHeight = 720;

  // Camera & Juice state (decayed in real time)
  private trauma = 0;
  private shakeClock = 0;
  private flashAlpha = 0;
  private flashColor: number = PALETTE.white;
  private snapPulseAmber = 0;
  private snapPulseCyan = 0;
  private smoothTimeScale = TIME_SCALE_SLOW;
  private afterimageSpawnAccum = 0;
  private parallaxX = 0;
  private parallaxY = 0;
  private playerScaleX = 1;
  private playerScaleY = 1;

  // Pools
  private particles: Particle[] = [];
  private shockwaves: Shockwave[] = [];
  private afterimages: Afterimage[] = [];
  private afterimageSprites: Sprite[] = [];
  private arcs: LightningArc[] = [];
  private streaks: SpeedStreak[] = [];
  private floatingTexts: FloatingTextItem[] = [];
  private calloutQueue: QueuedCallout[] = [];
  private ambientShards: AmbientShard[] = [];
  private dustMotes: DustMote[] = [];
  private titleEmbers: TitleEmber[] = [];

  private rngState = 0x51a7c3d1;

  // Zero-allocation 60-sample frame-time ring buffer & scratch sort buffer
  private readonly frameTimesMs = new Float32Array(60);
  private readonly frameSortBuf = new Float32Array(60);
  private frameSampleIdx = 0;
  private frameSampleCount = 0;
  private lastRenderPerfNow = 0;

  // Bounded cache avoiding per-frame hex string slicing & parseInt allocations
  private readonly hexColorCache = new Map<string, number>();

  constructor() {
    this.initPools();
  }

  public setVisualOptions(opts: VisualOptions): void {
    if (opts.screenShake !== undefined) {
      this.screenShakeStrength = clamp(opts.screenShake, 0, 1);
    }
    if (opts.reduceFlashes !== undefined) {
      this.reduceFlashes = opts.reduceFlashes;
    }
    if (opts.highContrastTelegraphs !== undefined) {
      this.highContrastTelegraphs = opts.highContrastTelegraphs;
    }
    if (opts.postProcessing !== undefined) {
      this.postProcessingEnabled = opts.postProcessing;
    }
  }

  public isPostFxActive(): boolean {
    return this.postFxActive;
  }

  private nextRand(): number {
    let x = this.rngState;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rngState = x >>> 0;
    return this.rngState / 0xffffffff;
  }

  private initPools(): void {
    for (let i = 0; i < MAX_PARTICLES; i += 1) {
      this.particles.push({
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        size: 3,
        life: 0,
        maxLife: 0.4,
        color: PALETTE.cyanBright,
        shape: "diamond",
        angle: 0,
        spin: 0,
      });
    }
    for (let i = 0; i < MAX_SHOCKWAVES; i += 1) {
      this.shockwaves.push({
        active: false,
        x: 0,
        y: 0,
        maxRadius: 60,
        life: 0,
        maxLife: 0.35,
        color: PALETTE.cyanBright,
        width: 3,
        sides: 0,
        rotation: 0,
        spin: 0,
      });
    }
    for (let i = 0; i < MAX_AFTERIMAGES; i += 1) {
      this.afterimages.push({
        active: false,
        x: 0,
        y: 0,
        angle: 0,
        facing: 1,
        tex: null,
        life: 0,
        maxLife: 0.28,
        color: PALETTE.cyanBright,
      });
    }
    for (let i = 0; i < MAX_ARCS; i += 1) {
      this.arcs.push({
        active: false,
        x1: 0,
        y1: 0,
        x2: 0,
        y2: 0,
        life: 0,
        maxLife: 0.2,
        color: PALETTE.cyanBright,
        seed: 0,
      });
    }
    for (let i = 0; i < MAX_STREAKS; i += 1) {
      this.streaks.push({
        active: false,
        angle: 0,
        innerR: 0.45,
        length: 0.25,
        life: 0,
        maxLife: 0.28,
        color: PALETTE.amberBright,
      });
    }
    for (let i = 0; i < 24; i += 1) {
      const isAmber = i % 3 === 0;
      this.ambientShards.push({
        xNorm: this.nextRand(),
        yNorm: this.nextRand(),
        size: 4 + Math.floor(this.nextRand() * 4) * 2,
        speedX: (this.nextRand() - 0.5) * 0.012,
        speedY: -0.006 - this.nextRand() * 0.01,
        angle: 0,
        spin: 0,
        depth: 0.35 + this.nextRand() * 0.65,
        color: isAmber ? PALETTE.amberDeep : i % 2 === 0 ? PALETTE.cyanDeep : PALETTE.borderOuter,
        alpha: 0.16 + this.nextRand() * 0.14,
      });
    }
    for (let i = 0; i < 36; i += 1) {
      this.dustMotes.push({
        xNorm: this.nextRand(),
        yNorm: this.nextRand(),
        vx: (this.nextRand() - 0.5) * 0.012,
        vy: -0.005 - this.nextRand() * 0.014,
        radius: i % 3 === 0 ? 4 : 2,
        phase: this.nextRand() * Math.PI * 2,
        isAmber: i % 4 === 0,
      });
    }
    // Preallocate deterministic rising campfire & chrono embers for title diorama
    for (let i = 0; i < MAX_DIORAMA_EMBERS; i += 1) {
      const bucket = i % 5;
      const isIce = bucket === 4;
      const side = bucket < 2 ? -1 : bucket < 4 ? 1 : 0;
      const originX =
        side === 0
          ? (this.nextRand() - 0.5) * 86
          : side * DIORAMA_TORCH_X + (this.nextRand() - 0.5) * 24;
      this.titleEmbers.push({
        originX,
        originY: isIce ? -6 : -34,
        riseHeight: isIce ? 96 + this.nextRand() * 54 : 118 + this.nextRand() * 76,
        speed: 0.24 + this.nextRand() * 0.28,
        driftAmp: 5 + this.nextRand() * 10,
        phase: this.nextRand(),
        size: i % 4 === 0 ? 6 : i % 2 === 0 ? 4 : 2,
        isIce,
      });
    }
  }

  private getAtlasTex(key: string): Texture | null {
    return this.atlasTextures[key] ?? null;
  }

  private clearDecals(): void {
    this.decalCursor = 0;
    for (let i = 0; i < this.decalSprites.length; i += 1) {
      const sp = this.decalSprites[i];
      if (sp) sp.visible = false;
    }
  }

  private stampDecal(x: number, y: number, scale = 2): void {
    if (!this.hasAtlas || this.decalSprites.length === 0) return;
    const key = this.nextRand() < 0.5 ? "decal_scorch_0" : "decal_scorch_1";
    const tex = this.getAtlasTex(key);
    if (!tex) return;
    const sp = this.decalSprites[this.decalCursor];
    this.decalCursor = (this.decalCursor + 1) % this.decalSprites.length;
    if (!sp) return;
    sp.texture = tex;
    sp.position.set(Math.round(x), Math.round(y));
    sp.scale.set(scale);
    sp.rotation = (Math.floor(this.nextRand() * 4) * Math.PI) / 2;
    sp.alpha = 0.72;
    sp.visible = true;
  }

  async init(container: HTMLElement): Promise<{ backend: string }> {
    TextureStyle.defaultOptions.scaleMode = "nearest";

    const resolution = Math.min(window.devicePixelRatio || 1, 2);
    const commonOpts = {
      antialias: false,
      roundPixels: true,
      autoDensity: true,
      resolution,
      resizeTo: container,
      backgroundColor: PALETTE.obsidianDeep,
    } as const;

    let app: Application | null = null;

    // Try WebGPU first, gracefully fallback to WebGL2 on failure (e.g. headless Linux / SwiftShader)
    try {
      const candidate = new Application();
      await candidate.init({ ...commonOpts, preference: "webgpu" });
      app = candidate;
    } catch {
      const fallback = new Application();
      await fallback.init({ ...commonOpts, preference: "webgl" });
      app = fallback;
    }

    this.app = app;
    this.backend = app.renderer.name;
    this.destroyed = false;

    // Load handcrafted 16-bit sprite atlas (nearest-neighbor); degrade gracefully if unavailable
    this.atlasTextures = {};
    this.hasAtlas = false;
    try {
      const sheet = await Assets.load<Spritesheet>("/assets/sprites.json");
      if (sheet?.textures) {
        const keys = Object.keys(sheet.textures);
        for (let i = 0; i < keys.length; i += 1) {
          const key = keys[i];
          if (!key) continue;
          const tex = sheet.textures[key];
          if (!tex) continue;
          tex.source.scaleMode = "nearest";
          this.atlasTextures[key] = tex;
        }
        this.hasAtlas = keys.length > 0;
      }
    } catch {
      this.hasAtlas = false;
    }

    const canvas = app.canvas;
    canvas.style.display = "block";
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    canvas.style.imageRendering = "pixelated";
    container.appendChild(canvas);

    this.buildDisplayList(app);
    this.updateViewportTransform();

    return { backend: this.backend };
  }

  private createPoolSprite(parent: Container): Sprite {
    const sp = new Sprite();
    sp.anchor.set(0.5);
    sp.visible = false;
    parent.addChild(sp);
    return sp;
  }

  private buildDisplayList(app: Application): void {
    // Living pixel campfire/workshop title diorama inside bgLayer
    this.titleDioramaLayer.visible = false;
    this.titleTileSprites = [];
    for (let row = 0; row < DIORAMA_ROWS; row += 1) {
      for (let col = 0; col < DIORAMA_COLS; col += 1) {
        const sp = new Sprite();
        sp.anchor.set(0.5);
        const variant = hashTileVariant(col + 3, row + 7, 1);
        const tileTex = this.getAtlasTex(`tile_act1_${variant}`);
        if (tileTex) {
          sp.texture = tileTex;
          sp.visible = true;
        } else {
          sp.visible = false;
        }
        sp.scale.set(2);
        const tx = Math.round((col - (DIORAMA_COLS - 1) * 0.5) * DIORAMA_TILE_PX);
        const ty = Math.round((row - (DIORAMA_ROWS - 1) * 0.5) * DIORAMA_TILE_PX);
        sp.position.set(tx, ty);
        this.titleTileLayer.addChild(sp);
        this.titleTileSprites.push(sp);
      }
    }
    this.titleTorchLeft = this.createPoolSprite(this.titlePropLayer);
    this.titleTorchRight = this.createPoolSprite(this.titlePropLayer);
    this.titlePilotSprite = this.createPoolSprite(this.titlePropLayer);
    this.titleDioramaLayer.addChild(
      this.titleDioramaGfx,
      this.titleTileLayer,
      this.titleLightGfx,
      this.titlePropLayer,
      this.titleEmberGfx,
    );
    this.bgLayer.addChild(this.bgGfx, this.titleDioramaLayer);

    // Arena floor clipping mask (keeps 32x32 tiles & scorch decals strictly inside the slab)
    this.arenaTileMask.clear();
    this.arenaTileMask.rect(0, 0, ARENA_WIDTH, ARENA_HEIGHT).fill({ color: 0xffffff });
    this.arenaFloorClip.mask = this.arenaTileMask;

    // Preallocate 35x22 dungeon floor tile sprites (swapped in-place per Act)
    this.arenaTileSprites = [];
    for (let row = 0; row < ARENA_TILE_ROWS; row += 1) {
      for (let col = 0; col < ARENA_TILE_COLS; col += 1) {
        const sp = new Sprite();
        sp.anchor.set(0.5);
        sp.position.set(col * TILE_SIZE + TILE_SIZE * 0.5, row * TILE_SIZE + TILE_SIZE * 0.5);
        sp.visible = false;
        this.arenaTileLayer.addChild(sp);
        this.arenaTileSprites.push(sp);
      }
    }

    // Persistent scorch decal ring buffer (above floor tiles, below entities)
    this.decalSprites = [];
    for (let i = 0; i < MAX_DECALS; i += 1) {
      this.decalSprites.push(this.createPoolSprite(this.decalLayer));
    }

    this.arenaFloorClip.addChild(this.arenaTileLayer, this.arenaFloorInlayGfx, this.decalLayer);
    this.arenaLayer.addChild(
      this.arenaStaticGfx,
      this.arenaTileMask,
      this.arenaFloorClip,
      this.arenaBorderGfx,
      this.arenaAnimGfx,
    );

    this.telegraphLayer.addChild(this.telegraphGfx);
    this.shadowLayer.addChild(this.shadowGfx);

    // Pooled nearest-neighbor entity sprite layers
    this.pillarSprites = [];
    for (let i = 0; i < MAX_PILLARS; i += 1) {
      this.pillarSprites.push(this.createPoolSprite(this.pillarSpriteLayer));
    }
    this.pickupSprites = [];
    for (let i = 0; i < MAX_PICKUPS; i += 1) {
      this.pickupSprites.push(this.createPoolSprite(this.pickupSpriteLayer));
    }
    this.enemySprites = [];
    for (let i = 0; i < MAX_ENEMIES; i += 1) {
      this.enemySprites.push(this.createPoolSprite(this.enemySpriteLayer));
    }
    this.projSprites = [];
    for (let i = 0; i < MAX_PROJECTILES; i += 1) {
      this.projSprites.push(this.createPoolSprite(this.projSpriteLayer));
    }
    this.playerSprite = new Sprite();
    this.playerSprite.anchor.set(0.5);
    this.playerSprite.visible = false;

    this.entityLayer.addChild(
      this.pillarSpriteLayer,
      this.pillarGfx,
      this.pickupSpriteLayer,
      this.pickupGfx,
      this.enemySpriteLayer,
      this.enemyGfx,
      this.enemyHpGfx,
      this.playerGfx,
      this.playerSprite,
      this.playerOverGfx,
      this.projGfx,
      this.projSpriteLayer,
    );

    this.afterimageSprites = [];
    for (let i = 0; i < MAX_AFTERIMAGES; i += 1) {
      this.afterimageSprites.push(this.createPoolSprite(this.afterimageSpriteLayer));
    }
    this.vfxLayer.addChild(this.afterimageSpriteLayer, this.vfxGfx);

    // Build floating damage text pool using crisp pixel font Silkscreen
    this.floatingTexts = [];
    for (let i = 0; i < MAX_FLOATING_TEXTS; i += 1) {
      const node = new Text({
        text: "",
        style: {
          fontFamily: "'Silkscreen', ui-monospace, monospace",
          fontSize: 16,
          fontWeight: "400",
          fill: PALETTE.white,
          stroke: { color: PALETTE.obsidianDeep, width: 3.5, join: "round" },
        },
      });
      node.anchor.set(0.5);
      node.visible = false;
      this.floatingTextLayer.addChild(node);
      this.floatingTexts.push({
        active: false,
        node,
        x: 0,
        y: 0,
        vy: -42,
        life: 0,
        maxLife: 0.7,
        baseScale: 1,
      });
    }

    this.worldRoot.addChild(
      this.arenaLayer,
      this.telegraphLayer,
      this.shadowLayer,
      this.entityLayer,
      this.vfxLayer,
      this.floatingTextLayer,
    );

    this.hudOverlayLayer.addChild(this.overlayGfx, this.reticleGfx);

    app.stage.addChild(this.bgLayer, this.worldRoot, this.hudOverlayLayer);

    this.postFilter = createChronoPostFilterSafe();
  }

  getCanvas(): HTMLCanvasElement {
    if (!this.app) {
      throw new Error("PixiRenderer not initialized");
    }
    return this.app.canvas;
  }

  getBackend(): string {
    return this.backend;
  }

  getPerfSnapshot(arena: ArenaState | null): PerfSnapshot {
    const count = this.frameSampleCount;
    let avgMs = 0;
    let p95Ms = 0;

    if (count > 0) {
      let sum = 0;
      for (let i = 0; i < count; i += 1) {
        const sample = this.frameTimesMs[i] ?? 0;
        this.frameSortBuf[i] = sample;
        sum += sample;
      }
      avgMs = sum / count;

      // In-place insertion sort on preallocated Float32Array (zero heap allocations)
      for (let i = 1; i < count; i += 1) {
        const key = this.frameSortBuf[i] ?? 0;
        let j = i - 1;
        while (j >= 0 && (this.frameSortBuf[j] ?? 0) > key) {
          this.frameSortBuf[j + 1] = this.frameSortBuf[j] ?? 0;
          j -= 1;
        }
        this.frameSortBuf[j + 1] = key;
      }
      p95Ms = this.frameSortBuf[Math.min(count - 1, Math.floor(count * 0.95))] ?? 0;
    }

    const fps = avgMs > 0.01 ? Math.round(1000 / avgMs) : 0;

    let activeParticles = 0;
    for (let i = 0; i < this.particles.length; i += 1) {
      if (this.particles[i]?.active) activeParticles += 1;
    }

    return {
      fps,
      avgMs,
      p95Ms,
      enemies: arena ? arena.enemies.length : 0,
      projectiles: arena ? arena.projectiles.length : 0,
      hazards: arena ? arena.hazards.length : 0,
      particles: activeParticles,
      backend: this.backend,
    };
  }

  private resolveColor(color: string, fallback: number): number {
    const cached = this.hexColorCache.get(color);
    if (cached !== undefined) return cached;
    const parsed = parseHexColor(color, -1);
    if (parsed === -1) return fallback;
    if (this.hexColorCache.size < 256) {
      this.hexColorCache.set(color, parsed);
    }
    return parsed;
  }

  private updateViewportTransform(): void {
    if (!this.app) return;
    const w = Math.max(1, this.app.screen.width);
    const h = Math.max(1, this.app.screen.height);
    this.viewWidth = w;
    this.viewHeight = h;

    // Responsive HUD-safe margins: clear of top-left HP/Relics and bottom 4-card hand at 1280×720, 1024×600, and 844×390 landscape
    const phoneLandscape = h <= 450;
    const compact = h <= 640;
    const padX = phoneLandscape ? 24 : compact ? 20 : 28;
    const padTop = phoneLandscape ? 50 : compact ? 72 : 78;
    const padBottom = phoneLandscape ? 78 : compact ? 118 : 136;
    const availW = Math.max(100, w - padX * 2);
    const availH = Math.max(100, h - padTop - padBottom);

    this.fitScale = Math.min(availW / ARENA_WIDTH, availH / ARENA_HEIGHT);
    this.fitOffsetX = (w - ARENA_WIDTH * this.fitScale) * 0.5;
    this.fitOffsetY = padTop + (availH - ARENA_HEIGHT * this.fitScale) * 0.5;
    // PixiJS v8 transforms filterArea by container.worldTransform, so it MUST be in worldRoot local space
    this.worldRoot.filterArea = this.arenaFilterRect;
  }

  screenToWorld(clientX: number, clientY: number): { x: number; y: number } {
    if (!this.app) {
      return { x: ARENA_WIDTH * 0.5, y: ARENA_HEIGHT * 0.5 };
    }
    this.updateViewportTransform();
    const rect = this.app.canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const wx = (sx - this.fitOffsetX) / Math.max(0.0001, this.fitScale);
    const wy = (sy - this.fitOffsetY) / Math.max(0.0001, this.fitScale);
    return {
      x: clamp(wx, 0, ARENA_WIDTH),
      y: clamp(wy, 0, ARENA_HEIGHT),
    };
  }

  consumeEvents(events: readonly VfxEvent[]): void {
    for (let i = 0; i < events.length; i += 1) {
      const ev = events[i];
      if (!ev) continue;

      switch (ev.type) {
        case "hit": {
          const col = ev.crit ? PALETTE.amberBright : getElementColor(ev.element);
          this.spawnParticleBurst(
            ev.x,
            ev.y,
            ev.crit ? 12 : 6,
            col,
            ev.crit ? 260 : 170,
            "diamond",
          );
          if (ev.crit) {
            this.addTrauma(0.24);
            this.spawnShockwave(ev.x, ev.y, 44, PALETTE.amberBright, 2.6, 0.25);
            this.triggerFlash(PALETTE.amberBright, 0.08);
            this.aberrationPulse = Math.max(this.aberrationPulse, 0.22);
          } else {
            this.addTrauma(0.06);
          }
          const dmgText = `${Math.round(ev.damage)}${ev.crit ? "!" : ""}`;
          this.spawnFloatingText(
            ev.x + (this.nextRand() - 0.5) * 20,
            ev.y - 18,
            dmgText,
            ev.crit ? PALETTE.amberBright : col,
            ev.crit ? 24 : 16,
            ev.crit ? 0.72 : 0.52,
            ev.crit ? -68 : -48,
          );
          break;
        }

        case "kill": {
          const burst = ev.isBoss ? 48 : ev.isElite ? 28 : 18;
          const color = ev.isBoss
            ? PALETTE.amberBright
            : ev.isElite
              ? PALETTE.gold
              : PALETTE.crimsonBright;
          this.spawnParticleBurst(ev.x, ev.y, burst, color, ev.isBoss ? 360 : 250, "diamond");
          this.spawnParticleBurst(
            ev.x,
            ev.y,
            Math.floor(burst * 0.5),
            PALETTE.cyanBright,
            190,
            "spark",
          );
          this.spawnShockwave(
            ev.x,
            ev.y,
            ev.isBoss ? 190 : ev.isElite ? 96 : 64,
            color,
            ev.isBoss ? 4.5 : 3,
            0.42,
          );
          this.addTrauma(ev.isBoss ? 0.92 : ev.isElite ? 0.52 : 0.28);
          if (ev.isBoss) {
            this.triggerFlash(PALETTE.amberBright, 0.22);
          } else if (ev.isElite) {
            this.triggerFlash(PALETTE.gold, 0.12);
          }
          this.stampDecal(ev.x, ev.y, ev.isBoss ? 3.2 : ev.isElite ? 2.4 : 2);
          break;
        }

        case "dash": {
          this.spawnAfterimage(
            ev.x,
            ev.y,
            Math.atan2(ev.dirY, ev.dirX),
            PALETTE.cyanBright,
            this.lastPlayerFacing,
            this.playerSprite?.texture ?? null,
          );
          this.spawnParticleBurst(ev.x, ev.y, 10, PALETTE.cyanBright, 160, "spark");
          this.addTrauma(0.12);
          this.playerScaleX = 1.32;
          this.playerScaleY = 0.72;
          break;
        }

        case "graze": {
          this.spawnLightningArc(
            ev.x,
            ev.y,
            ev.x + (this.nextRand() - 0.5) * 44,
            ev.y + (this.nextRand() - 0.5) * 44,
            PALETTE.cyanBright,
          );
          this.spawnParticleBurst(ev.x, ev.y, 6, PALETTE.cyanBright, 140, "spark");
          this.spawnShockwave(ev.x, ev.y, 34, PALETTE.cyanBright, 2, 0.22);
          this.spawnFloatingText(
            ev.x,
            ev.y - 24,
            `GRAZE +${Math.round(ev.fluxGained)}`,
            PALETTE.cyanBright,
            13,
            0.55,
            -55,
          );
          this.addTrauma(0.08);
          break;
        }

        case "cardCast": {
          const col = getElementColor(ev.element);
          this.spawnShockwave(ev.x, ev.y, 52, col, 2.5, 0.26);
          this.spawnParticleBurst(ev.x, ev.y, 9, col, 180, "diamond");
          this.addTrauma(0.14);
          this.playerScaleX = 0.82;
          this.playerScaleY = 1.24;
          break;
        }

        case "reaction": {
          const col = parseHexColor(ev.color, PALETTE.cyanBright);
          this.spawnShockwave(ev.x, ev.y, ev.reaction === "meltdown" ? 132 : 98, col, 4.2, 0.42);
          this.spawnShockwave(ev.x, ev.y, 58, PALETTE.white, 2.0, 0.24);
          this.spawnParticleBurst(ev.x, ev.y, 26, col, 280, "diamond");
          if (ev.reaction === "thermal_shock") {
            for (let k = 0; k < 4; k += 1) {
              const a = (k / 4) * Math.PI * 2 + this.nextRand() * 0.6;
              this.spawnLightningArc(
                ev.x,
                ev.y,
                ev.x + Math.cos(a) * 76,
                ev.y + Math.sin(a) * 76,
                PALETTE.cyanBright,
              );
            }
          }
          this.spawnFloatingText(ev.x, ev.y - 44, ev.label, col, 24, 0.95, -46);
          this.addTrauma(ev.reaction === "meltdown" ? 0.56 : 0.42);
          this.triggerFlash(col, 0.14);
          this.aberrationPulse = Math.max(this.aberrationPulse, 0.62);
          this.stampDecal(ev.x, ev.y, ev.reaction === "meltdown" ? 2.8 : 2.2);
          break;
        }

        case "tutorialStep": {
          const col = ev.completed ? PALETTE.emeraldBright : PALETTE.cyanBright;
          this.spawnShockwave(ARENA_WIDTH * 0.5, ARENA_HEIGHT * 0.5, 220, col, 4, 0.55);
          this.spawnParticleBurst(ARENA_WIDTH * 0.5, ARENA_HEIGHT * 0.5, 28, col, 260, "diamond");
          this.spawnFloatingText(
            ARENA_WIDTH * 0.5,
            ARENA_HEIGHT * 0.34,
            ev.completed
              ? `STAGE ${ev.stageIndex + 1} CLEAR!`
              : `STAGE ${ev.stageIndex + 1}: ${ev.title.toUpperCase()}`,
            ev.completed ? PALETTE.amberBright : PALETTE.cyanBright,
            26,
            1.2,
            -22,
          );
          break;
        }

        case "cascade": {
          this.queueCascadeCallouts(
            ev.x,
            ev.y,
            ev.breakdown.steps,
            ev.breakdown.total,
            ev.breakdown.crit,
          );
          break;
        }

        case "telegraphFire": {
          this.spawnShockwave(
            ev.x,
            ev.y,
            Math.min(80, ev.radius * 0.65),
            PALETTE.crimsonCore,
            2.2,
            0.24,
          );
          break;
        }

        case "bossPhase": {
          this.spawnShockwave(ev.x, ev.y, 240, PALETTE.amberBright, 5.5, 0.6);
          this.spawnShockwave(ev.x, ev.y, 175, PALETTE.violetCore, 3.5, 0.52);
          this.spawnShockwave(ev.x, ev.y, 265, PALETTE.cyanBright, 3.4, 0.68, 6, 0, 2.4);
          this.spawnShockwave(
            ev.x,
            ev.y,
            215,
            PALETTE.amberBright,
            2.8,
            0.64,
            6,
            Math.PI / 6,
            -2.4,
          );
          this.spawnParticleBurst(ev.x, ev.y, 38, PALETTE.amberBright, 320, "diamond");
          this.spawnFloatingText(
            ev.x,
            ev.y - 58,
            `PHASE ${ev.phase}`,
            PALETTE.amberBright,
            28,
            1.15,
            -36,
          );
          this.addTrauma(0.85);
          this.triggerFlash(PALETTE.amberBright, 0.2);
          this.aberrationPulse = Math.max(this.aberrationPulse, 0.9);
          this.bossPhasePulse = 1.0;
          break;
        }

        case "timeSnap": {
          if (ev.toActive) {
            this.snapPulseAmber = 1.0;
            this.spawnSpeedStreaks(PALETTE.amberBright, 16);
          } else {
            this.snapPulseCyan = 0.75;
          }
          break;
        }

        case "pickup": {
          const col =
            ev.kind === "repair_mote"
              ? PALETTE.emeraldBright
              : ev.kind === "gold_coin"
                ? PALETTE.gold
                : PALETTE.cyanBright;
          this.spawnParticleBurst(ev.x, ev.y, 6, col, 110, "diamond");
          if (ev.kind === "repair_mote") {
            this.spawnFloatingText(ev.x, ev.y - 16, `+${ev.value} HP`, col, 14, 0.65, -44);
          } else if (ev.kind === "gold_coin") {
            this.spawnFloatingText(ev.x, ev.y - 16, `+${ev.value}g`, col, 14, 0.6, -42);
          }
          break;
        }

        case "playerHurt": {
          const blockedOnly = ev.damage <= 0 && ev.blocked > 0;
          const col = blockedOnly ? PALETTE.cyanBright : PALETTE.crimsonCore;
          this.spawnShockwave(ev.x, ev.y, blockedOnly ? 48 : 74, col, 3.2, 0.3);
          this.spawnParticleBurst(ev.x, ev.y, blockedOnly ? 10 : 18, col, 220, "spark");
          this.addTrauma(blockedOnly ? 0.24 : 0.62);
          this.triggerFlash(col, blockedOnly ? 0.1 : 0.22);
          if (!blockedOnly) {
            this.aberrationPulse = Math.max(this.aberrationPulse, 0.55);
          }
          if (blockedOnly) {
            this.spawnFloatingText(
              ev.x,
              ev.y - 26,
              `BLOCK ${Math.round(ev.blocked)}`,
              col,
              14,
              0.6,
              -46,
            );
          } else {
            this.spawnFloatingText(
              ev.x,
              ev.y - 26,
              `-${Math.round(ev.damage)}`,
              PALETTE.crimsonBright,
              18,
              0.65,
              -52,
            );
          }
          break;
        }

        case "levelClear": {
          this.spawnSpeedStreaks(PALETTE.cyanBright, 18);
          this.triggerFlash(PALETTE.cyanBright, 0.12);
          this.spawnFloatingText(
            ARENA_WIDTH * 0.5,
            ARENA_HEIGHT * 0.38,
            ev.arenaCleared ? "SECTOR CLEARED" : `WAVE ${ev.wave}/${ev.maxWaves} CLEARED`,
            ev.arenaCleared ? PALETTE.amberBright : PALETTE.cyanBright,
            30,
            1.35,
            -22,
          );
          break;
        }

        case "shockwave": {
          this.spawnShockwave(
            ev.x,
            ev.y,
            ev.radius,
            parseHexColor(ev.color, getElementColor(ev.element)),
            3.2,
            0.34,
          );
          this.addTrauma(clamp(ev.radius / 260, 0.1, 0.38));
          break;
        }

        case "pillarBreak": {
          if (ev.kind === "heat_vent") {
            this.spawnParticleBurst(ev.x, ev.y, 26, PALETTE.amberCore, 270, "diamond");
            this.spawnParticleBurst(ev.x, ev.y, 18, PALETTE.crimsonCore, 230, "spark");
            this.spawnShockwave(ev.x, ev.y, 88, PALETTE.amberBright, 3.6, 0.34);
            this.spawnFloatingText(
              ev.x,
              ev.y - 26,
              "VENT RUPTURED!",
              PALETTE.amberBright,
              22,
              1.0,
              -54,
            );
            this.addTrauma(0.42);
            this.triggerFlash(PALETTE.amberCore, 0.14);
            this.aberrationPulse = Math.max(this.aberrationPulse, 0.45);
          } else {
            this.spawnParticleBurst(ev.x, ev.y, 22, PALETTE.cyanBright, 240, "diamond");
            this.spawnParticleBurst(ev.x, ev.y, 10, PALETTE.white, 190, "spark");
            this.spawnShockwave(ev.x, ev.y, 68, PALETTE.cyanBright, 3.0, 0.28);
            this.spawnFloatingText(ev.x, ev.y - 22, "SHATTERED", PALETTE.cyanBright, 18, 0.78, -48);
            this.addTrauma(0.22);
          }
          this.stampDecal(ev.x, ev.y, ev.kind === "heat_vent" ? 2.6 : 1.8);
          break;
        }

        case "shieldDeflect": {
          this.spawnParticleBurst(ev.x, ev.y, 8, PALETTE.emeraldBright, 190, "spark");
          this.spawnShockwave(ev.x, ev.y, 28, PALETTE.emeraldBright, 2.2, 0.18);
          this.spawnFloatingText(
            ev.x + (this.nextRand() - 0.5) * 14,
            ev.y - 18,
            "BLOCKED",
            PALETTE.emeraldBright,
            13,
            0.42,
            -50,
          );
          break;
        }

        case "summon": {
          this.spawnShockwave(ev.x, ev.y, 76, PALETTE.violetCore, 3.2, 0.36);
          this.spawnShockwave(ev.x, ev.y, 42, PALETTE.violetBright, 1.8, 0.24);
          this.spawnParticleBurst(
            ev.x,
            ev.y,
            12 + Math.min(12, ev.count * 5),
            PALETTE.violetBright,
            165,
            "diamond",
          );
          this.addTrauma(0.12);
          break;
        }
      }
    }
  }

  private queueCascadeCallouts(
    x: number,
    y: number,
    steps: CascadeStep[],
    total: number,
    crit: boolean,
  ): void {
    // Keep visual cascade snappy & readable: up to 4 steps + TOTAL
    const visibleSteps = steps.length > 4 ? steps.slice(steps.length - 4) : steps;
    const baseDelay = 0.06;
    for (let i = 0; i < visibleSteps.length; i += 1) {
      if (this.calloutQueue.length >= MAX_CALLOUT_QUEUE) break;
      const s = visibleSteps[i];
      if (!s) continue;
      const color =
        s.kind === "xMult"
          ? PALETTE.violetBright
          : s.kind === "addMult"
            ? PALETTE.amberBright
            : s.kind === "bonus"
              ? PALETTE.emeraldBright
              : PALETTE.cyanBright;
      this.calloutQueue.push({
        delay: i * baseDelay,
        x: x + (i % 2 === 0 ? -18 : 18),
        y: y - 34 - i * 16,
        text: s.valueText,
        color,
        size: s.kind === "xMult" ? 19 : 15,
        vy: -36,
        maxLife: 0.72,
        bold: true,
      });
    }
    if (this.calloutQueue.length < MAX_CALLOUT_QUEUE && steps.length > 0) {
      this.calloutQueue.push({
        delay: visibleSteps.length * baseDelay + 0.04,
        x,
        y: y - 42 - visibleSteps.length * 14,
        text: `${Math.round(total)}${crit ? "★" : ""}`,
        color: crit ? PALETTE.amberBright : PALETTE.white,
        size: crit ? 25 : 21,
        vy: -44,
        maxLife: 0.85,
        bold: true,
      });
    }
  }

  public clearVfx(): void {
    for (const p of this.particles) p.active = false;
    for (const sw of this.shockwaves) sw.active = false;
    for (const a of this.afterimages) {
      a.active = false;
      a.tex = null;
    }
    for (const sp of this.afterimageSprites) sp.visible = false;
    for (const arc of this.arcs) arc.active = false;
    for (const st of this.streaks) st.active = false;
    for (const ft of this.floatingTexts) {
      ft.active = false;
      ft.life = 0;
      ft.node.visible = false;
    }
    this.clearDecals();
    this.calloutQueue.length = 0;
    this.trauma = 0;
    this.flashAlpha = 0;
    this.snapPulseAmber = 0;
    this.snapPulseCyan = 0;
    this.aberrationPulse = 0;
    this.bossPhasePulse = 0;
    this.playerScaleX = 1;
    this.playerScaleY = 1;
    this.vfxGfx.clear();
  }

  private addTrauma(amount: number): void {
    this.trauma = clamp(this.trauma + Math.max(0, amount), 0, 1);
  }

  private triggerFlash(color: number, alpha: number): void {
    this.flashColor = color;
    const cap = this.reduceFlashes ? 0.06 : 0.26;
    const scaled = this.reduceFlashes ? alpha * 0.28 : alpha;
    this.flashAlpha = Math.max(this.flashAlpha, Math.min(cap, scaled));
  }

  private spawnParticleBurst(
    x: number,
    y: number,
    count: number,
    color: number,
    speed: number,
    shape: Particle["shape"],
  ): void {
    let spawned = 0;
    for (let i = 0; i < this.particles.length && spawned < count; i += 1) {
      const p = this.particles[i];
      if (!p || p.active) continue;
      const a = this.nextRand() * Math.PI * 2;
      const mag = speed * (0.35 + this.nextRand() * 0.75);
      p.active = true;
      p.x = x;
      p.y = y;
      p.vx = Math.cos(a) * mag;
      p.vy = Math.sin(a) * mag;
      p.size = 3 + this.nextRand() * 5;
      p.maxLife = 0.24 + this.nextRand() * 0.34;
      p.life = p.maxLife;
      p.color = color;
      p.shape = shape;
      p.angle = a;
      p.spin = (this.nextRand() - 0.5) * 9;
      spawned += 1;
    }
  }

  private spawnShockwave(
    x: number,
    y: number,
    maxRadius: number,
    color: number,
    width: number,
    maxLife: number,
    sides = 0,
    rotation = 0,
    spin = 0,
  ): void {
    for (let i = 0; i < this.shockwaves.length; i += 1) {
      const sw = this.shockwaves[i];
      if (!sw || sw.active) continue;
      sw.active = true;
      sw.x = x;
      sw.y = y;
      sw.maxRadius = maxRadius;
      sw.life = maxLife;
      sw.maxLife = maxLife;
      sw.color = color;
      sw.width = width;
      sw.sides = sides;
      sw.rotation = rotation;
      sw.spin = spin;
      return;
    }
  }

  private spawnAfterimage(
    x: number,
    y: number,
    angle: number,
    color: number,
    facing = 1,
    tex: Texture | null = null,
  ): void {
    for (let i = 0; i < this.afterimages.length; i += 1) {
      const a = this.afterimages[i];
      if (!a || a.active) continue;
      a.active = true;
      a.x = x;
      a.y = y;
      a.angle = angle;
      a.facing = facing;
      a.tex = tex;
      a.life = 0.28;
      a.maxLife = 0.28;
      a.color = color;
      return;
    }
  }

  private spawnLightningArc(x1: number, y1: number, x2: number, y2: number, color: number): void {
    for (let i = 0; i < this.arcs.length; i += 1) {
      const arc = this.arcs[i];
      if (!arc || arc.active) continue;
      arc.active = true;
      arc.x1 = x1;
      arc.y1 = y1;
      arc.x2 = x2;
      arc.y2 = y2;
      arc.life = 0.22;
      arc.maxLife = 0.22;
      arc.color = color;
      arc.seed = this.nextRand() * 100;
      return;
    }
  }

  private spawnSpeedStreaks(color: number, count: number): void {
    let spawned = 0;
    for (let i = 0; i < this.streaks.length && spawned < count; i += 1) {
      const st = this.streaks[i];
      if (!st || st.active) continue;
      st.active = true;
      st.angle = this.nextRand() * Math.PI * 2;
      st.innerR = 0.34 + this.nextRand() * 0.14;
      st.length = 0.16 + this.nextRand() * 0.22;
      st.maxLife = 0.22 + this.nextRand() * 0.14;
      st.life = st.maxLife;
      st.color = color;
      spawned += 1;
    }
  }

  private spawnFloatingText(
    x: number,
    y: number,
    text: string,
    color: number,
    fontSize: number,
    maxLife: number,
    vy: number,
  ): void {
    for (let i = 0; i < this.floatingTexts.length; i += 1) {
      const ft = this.floatingTexts[i];
      if (!ft || ft.active) continue;
      ft.active = true;
      ft.x = Math.round(x);
      ft.y = Math.round(y);
      ft.vy = vy;
      ft.life = maxLife;
      ft.maxLife = maxLife;
      ft.baseScale = fontSize / 16;
      ft.node.text = text;
      ft.node.style.fill = color;
      ft.node.alpha = 1;
      ft.node.position.set(ft.x, ft.y);
      ft.node.scale.set(ft.baseScale * 1.25);
      ft.node.visible = true;
      return;
    }
  }

  renderArena(
    arena: ArenaState | null,
    realDt: number,
    aimWorldX: number,
    aimWorldY: number,
    selectedSlot: number | null,
    ambientTime: number,
    previewCard: PreviewCardSpec | null = null,
    aspect: AspectId = "chronomancer",
  ): void {
    if (this.destroyed || !this.app) return;

    const now = performance.now();
    if (this.lastRenderPerfNow > 0) {
      const clampedMs = clamp(now - this.lastRenderPerfNow, 0.1, 250);
      this.frameTimesMs[this.frameSampleIdx] = clampedMs;
      this.frameSampleIdx = (this.frameSampleIdx + 1) % this.frameTimesMs.length;
      if (this.frameSampleCount < this.frameTimesMs.length) {
        this.frameSampleCount += 1;
      }
    }
    this.lastRenderPerfNow = now;

    const dt = clamp(realDt, 0, 0.05);
    this.updateViewportTransform();

    // Update smooth pointer parallax for ambient backdrop
    const targetPx = clamp((aimWorldX / ARENA_WIDTH - 0.5) * 2, -1, 1);
    const targetPy = clamp((aimWorldY / ARENA_HEIGHT - 0.5) * 2, -1, 1);
    this.parallaxX = expSmooth(this.parallaxX, targetPx, 5, dt);
    this.parallaxY = expSmooth(this.parallaxY, targetPy, 5, dt);

    // Decay trauma shake, flashes, recoil, and time-snap pulses on real time
    this.trauma = Math.max(0, this.trauma - 1.45 * dt);
    this.shakeClock += dt * 36;
    this.flashAlpha = Math.max(0, this.flashAlpha - 1.15 * dt);
    this.snapPulseAmber = Math.max(0, this.snapPulseAmber - 2.2 * dt);
    this.snapPulseCyan = Math.max(0, this.snapPulseCyan - 1.6 * dt);
    this.aberrationPulse = expSmooth(this.aberrationPulse, 0, 5.5, dt);
    if (this.aberrationPulse < 0.004) this.aberrationPulse = 0;
    this.bossPhasePulse = Math.max(0, this.bossPhasePulse - 1.15 * dt);
    this.playerScaleX = expSmooth(this.playerScaleX, 1, 14, dt);
    this.playerScaleY = expSmooth(this.playerScaleY, 1, 14, dt);
    if (Math.abs(this.playerScaleX - 1) < 0.005) this.playerScaleX = 1;
    if (Math.abs(this.playerScaleY - 1) < 0.005) this.playerScaleY = 1;

    const targetScale = arena ? arena.timeScale : TIME_SCALE_SLOW;
    this.smoothTimeScale = expSmooth(this.smoothTimeScale, targetScale, 11, dt);

    // Draw crisp dark void pixel backdrop behind arena or diorama
    this.drawBackdrop(ambientTime, dt, arena === null);

    if (!arena) {
      // Null arena: keep Title/Map razor sharp with zero post-FX filter cost
      if (this.worldRoot.filters !== null) {
        this.worldRoot.filters = null;
      }
      if (this.lastArenaRef !== null) {
        this.clearDecals();
        this.lastArenaRef = null;
        this.lastArenaElapsed = -1;
      }
      this.postFxActive = false;
      this.worldRoot.visible = false;
      this.reticleGfx.clear();
      this.drawTitlePrismPreview(ambientTime, aspect);
      this.drawOverlay(dt, ambientTime, false, null, 0, 0, null);
      this.app.render();
      return;
    }

    // Immediately hide title diorama when entering combat
    this.titleDioramaLayer.visible = false;
    this.worldRoot.visible = true;

    // Clear persistent scorch decals when starting a fresh room/reset
    if (arena !== this.lastArenaRef || arena.realElapsed < this.lastArenaElapsed) {
      this.clearDecals();
    }
    this.lastArenaRef = arena;
    this.lastArenaElapsed = arena.realElapsed;

    const shouldUsePostFx = this.postProcessingEnabled && this.postFilter !== null;
    if (shouldUsePostFx && this.postFilter) {
      if (this.worldRoot.filters === null || this.worldRoot.filters[0] !== this.postFilter) {
        this.worldRoot.filters = [this.postFilter];
      }
      const slowBlend = clamp(1 - (this.smoothTimeScale - TIME_SCALE_SLOW) / 0.95, 0, 1);
      this.postFilter.updateParams({
        slowBlend,
        aberration: this.reduceFlashes ? 0 : this.aberrationPulse,
        bloom: 0.42,
        bossPulse: this.reduceFlashes ? 0 : this.bossPhasePulse,
        time: Math.max(0, ambientTime) % 600,
      });
      this.postFxActive = true;
    } else {
      if (this.worldRoot.filters !== null) {
        this.worldRoot.filters = null;
      }
      this.postFxActive = false;
    }

    // Apply fit transform + trauma shake offset to worldRoot ONLY (never mutating entities or reticle!)
    const shake = this.trauma * this.trauma * this.screenShakeStrength;
    const shakeX = Math.round(shake * 12 * Math.sin(this.shakeClock * 1.7));
    const shakeY = Math.round(shake * 9 * Math.sin(this.shakeClock * 2.3));
    const shakeRot = shake * 0.01 * Math.sin(this.shakeClock * 1.1);
    this.worldRoot.position.set(
      Math.round(this.fitOffsetX) + shakeX,
      Math.round(this.fitOffsetY) + shakeY,
    );
    this.worldRoot.scale.set(this.fitScale);
    this.worldRoot.rotation = shakeRot;

    // Build/refresh cached static tiled pixel arena if act or tutorial mode changed
    const isTut = Boolean(arena.isTutorial);
    if (
      !this.arenaStaticBuilt ||
      this.arenaStaticAct !== arena.act ||
      this.arenaStaticIsTutorial !== isTut
    ) {
      this.rebuildStaticArena(arena.act, isTut);
      this.arenaStaticBuilt = true;
      this.arenaStaticAct = arena.act;
      this.arenaStaticIsTutorial = isTut;
    }

    this.drawArenaAnimatedFrame(arena, ambientTime);
    this.drawTelegraphsAndHazards(arena, ambientTime, aimWorldX, aimWorldY, previewCard);
    this.drawShadows(arena);
    this.drawPillars(arena.pillars, ambientTime);
    this.drawPickups(arena.pickups, ambientTime);
    this.drawEnemies(arena, ambientTime);
    this.drawPlayer(arena, dt, aimWorldX, aimWorldY, selectedSlot, ambientTime, aspect);
    this.drawProjectiles(arena.projectiles);
    this.updateAndDrawVfx(dt, arena.timeScale);
    this.updateCalloutQueue(dt);
    this.updateFloatingTexts(dt);

    // Screen-space reactive vignette, pixel dust motes, speed streaks, crisp pixel reticle
    this.drawOverlay(dt, ambientTime, true, arena, aimWorldX, aimWorldY, selectedSlot);

    this.app.render();
  }

  private drawBackdrop(time: number, dt: number, isTitle: boolean): void {
    const g = this.bgGfx;
    g.clear();
    const w = Math.round(this.viewWidth);
    const h = Math.round(this.viewHeight);

    // Subtle deep Void recessed base panel behind the arena/diorama
    g.rect(0, 0, w, h).fill({ color: PIXEL_VOID, alpha: isTitle ? 0.92 : 0.72 });

    // Subtle dungeon stone grid lines with gentle pointer parallax
    const spacing = 64;
    const ox = ((Math.round(this.parallaxX * -12) % spacing) + spacing) % spacing;
    const oy = ((Math.round(this.parallaxY * -10) % spacing) + spacing) % spacing;
    for (let x = ox - spacing; x <= w + spacing; x += spacing) {
      g.rect(x, 0, 1, h).fill({ color: PALETTE.obsidianLight, alpha: isTitle ? 0.24 : 0.16 });
    }
    for (let y = oy - spacing; y <= h + spacing; y += spacing) {
      g.rect(0, y, w, 1).fill({ color: PALETTE.obsidianLight, alpha: isTitle ? 0.24 : 0.16 });
    }

    if (isTitle) {
      // Dark Ink vignette bands framing the workshop diorama floor
      g.rect(0, 0, w, Math.round(h * 0.18)).fill({ color: PALETTE.obsidianDeep, alpha: 0.72 });
      g.rect(0, Math.round(h * 0.78), w, Math.round(h * 0.24)).fill({
        color: PALETTE.obsidianDeep,
        alpha: 0.65,
      });
    }

    // Drifting chunky pixel ambient motes/shards (axis-aligned squares only)
    const speedMult = isTitle ? 1.0 : lerp(0.18, 1.0, this.smoothTimeScale);
    for (let i = 0; i < this.ambientShards.length; i += 1) {
      const s = this.ambientShards[i];
      if (!s) continue;
      s.xNorm = (s.xNorm + s.speedX * dt * speedMult + 1) % 1;
      s.yNorm = (s.yNorm + s.speedY * dt * speedMult + 1) % 1;

      const sx = Math.round(s.xNorm * w - this.parallaxX * 20 * s.depth);
      const sy = Math.round(s.yNorm * h - this.parallaxY * 14 * s.depth);
      const sz = Math.max(2, Math.round(s.size));
      const blink = Math.floor(time * 2 + i) % 2 === 0 ? 1 : 0.7;
      g.rect(sx, sy, sz, sz).fill({
        color: s.color,
        alpha: s.alpha * blink * (isTitle ? 1.35 : 0.85),
      });
      if (sz >= 6) {
        g.rect(sx, sy, 2, 2).fill({
          color: PALETTE.violetBright,
          alpha: s.alpha * blink * 0.45,
        });
      }
    }
  }

  private drawTitlePrismPreview(time: number, aspect: AspectId): void {
    this.titleDioramaLayer.visible = true;

    const w = this.viewWidth;
    const h = this.viewHeight;
    const isWide = w >= 900;
    const scale = isWide ? Math.min(1, (w * 0.52) / 590, h / 460) : Math.min(1, w / 700, h / 460);
    const cx = Math.round((isWide ? w * 0.69 : w * 0.5) + this.parallaxX * 6);
    const cy = Math.round(h * 0.58 + this.parallaxY * 4);
    this.titleDioramaLayer.position.set(cx, cy);
    this.titleDioramaLayer.scale.set(scale);

    const halfW = DIORAMA_COLS * DIORAMA_TILE_PX * 0.5;
    const halfH = DIORAMA_ROWS * DIORAMA_TILE_PX * 0.5;

    // 1. Wide stone dais frame, beveled cliff edge, brass rivets, and fallback floor tiles
    const dg = this.titleDioramaGfx;
    dg.clear();

    // Crisp Ink hard drop shadow slab
    dg.rect(-halfW - 4, halfH + 8, halfW * 2 + 16, 26).fill({
      color: PALETTE.obsidianDeep,
      alpha: 0.75,
    });
    // Outer ink frame backing
    dg.rect(-halfW - 6, -halfH - 6, halfW * 2 + 12, halfH * 2 + 32).fill({
      color: PALETTE.obsidianDeep,
    });
    // Upper dark-stone trim lip
    dg.rect(-halfW - 4, -halfH - 4, halfW * 2 + 8, halfH * 2 + 6).fill({
      color: PALETTE.obsidianSurface,
    });
    dg.rect(-halfW - 4, -halfH - 4, halfW * 2 + 8, 3).fill({ color: PALETTE.borderOuter });

    // Side beveled stone cheeks
    dg.rect(-halfW - 4, -halfH, 4, halfH * 2 + 24).fill({ color: PIXEL_UI_ALT });
    dg.rect(halfW, -halfH, 4, halfH * 2 + 24).fill({ color: PALETTE.obsidianDeep });

    // Fallback stone tiles when atlas is unavailable
    if (!this.hasAtlas) {
      for (let row = 0; row < DIORAMA_ROWS; row += 1) {
        for (let col = 0; col < DIORAMA_COLS; col += 1) {
          const tx = -halfW + col * DIORAMA_TILE_PX;
          const ty = -halfH + row * DIORAMA_TILE_PX;
          dg.rect(tx, ty, DIORAMA_TILE_PX, DIORAMA_TILE_PX).fill({
            color: (col + row) % 2 === 0 ? PALETTE.obsidianMid : PALETTE.obsidianLight,
          });
          dg.rect(tx, ty, DIORAMA_TILE_PX, 2).fill({ color: PALETTE.borderOuter, alpha: 0.35 });
          dg.rect(tx, ty + DIORAMA_TILE_PX - 2, DIORAMA_TILE_PX, 2).fill({
            color: PALETTE.obsidianDeep,
            alpha: 0.65,
          });
        }
      }
    }

    // Chunky front cliff riser below tiled surface
    dg.rect(-halfW, halfH, halfW * 2, 22).fill({ color: PALETTE.obsidianSurface });
    dg.rect(-halfW, halfH, halfW * 2, 3).fill({ color: PALETTE.borderOuter });
    dg.rect(-halfW, halfH + 3, halfW * 2, 3).fill({ color: PIXEL_UI_ALT });
    dg.rect(-halfW, halfH + 19, halfW * 2, 3).fill({ color: PALETTE.obsidianDeep });

    // Mortar seams + brass rivets on front stone blocks
    for (let col = 0; col < DIORAMA_COLS; col += 1) {
      const bx = -halfW + col * DIORAMA_TILE_PX;
      if (col > 0) {
        dg.rect(bx - 1, halfH + 3, 2, 19).fill({ color: PALETTE.obsidianDeep });
      }
      if (col % 2 === 0) {
        const rx = bx + DIORAMA_TILE_PX * 0.5 - 3;
        const ry = halfH + 9;
        dg.rect(rx, ry, 6, 6).fill({ color: PALETTE.amberDeep });
        dg.rect(rx + 1, ry + 1, 4, 4).fill({ color: PALETTE.amberCore });
        dg.rect(rx + 1, ry + 1, 2, 2).fill({ color: PALETTE.amberBright });
      }
    }

    // 2. Subtle square warm pixel light tiles beneath the torches + pilot chrono floor seal
    const lg = this.titleLightGfx;
    lg.clear();
    const torchFrameL = Math.floor(time * 7) % 2;
    const torchFrameR = Math.floor(time * 7 + 1) % 2;

    const drawTorchPool = (tx: number, bright: boolean): void => {
      const ow = bright ? 136 : 124;
      const oh = bright ? 92 : 84;
      lg.rect(tx - ow * 0.5, 4 - oh * 0.5, ow, oh).fill({
        color: PIXEL_FIRE,
        alpha: bright ? 0.14 : 0.1,
      });
      const mw = bright ? 92 : 82;
      const mh = bright ? 62 : 56;
      lg.rect(tx - mw * 0.5, 4 - mh * 0.5, mw, mh).fill({
        color: PALETTE.amberCore,
        alpha: bright ? 0.18 : 0.13,
      });
      const iw = bright ? 52 : 44;
      const ih = bright ? 34 : 28;
      lg.rect(tx - iw * 0.5, 6 - ih * 0.5, iw, ih).fill({
        color: PALETTE.amberBright,
        alpha: bright ? 0.2 : 0.15,
      });
      // Ground contact shadow right under brazier base
      lg.rect(tx - 20, 8, 40, 10).fill({ color: PALETTE.obsidianDeep, alpha: 0.62 });
      lg.rect(tx - 14, 16, 28, 4).fill({ color: PALETTE.obsidianDeep, alpha: 0.45 });
    };
    drawTorchPool(-DIORAMA_TORCH_X, torchFrameL === 0);
    drawTorchPool(DIORAMA_TORCH_X, torchFrameR === 0);

    // Subtle inlaid chrono pixel seal beneath pilot
    const pulseStep = Math.floor(time * 2.5) % 2 === 0;
    const sealCol =
      aspect === "pyroclast"
        ? PIXEL_FIRE
        : aspect === "aegis"
          ? PALETTE.emeraldCore
          : PALETTE.cyanCore;
    const sealHi =
      aspect === "pyroclast"
        ? PALETTE.amberBright
        : aspect === "aegis"
          ? PALETTE.emeraldBright
          : PALETTE.cyanBright;
    lg.rect(-60, -14, 120, 56).stroke({ color: sealCol, width: 2, alpha: 0.36 });
    lg.rect(-46, -6, 92, 40).fill({ color: sealCol, alpha: pulseStep ? 0.1 : 0.06 });
    lg.rect(-60, -14, 8, 8).fill({ color: sealHi, alpha: 0.55 });
    lg.rect(52, -14, 8, 8).fill({ color: sealHi, alpha: 0.55 });
    lg.rect(-60, 34, 8, 8).fill({ color: sealHi, alpha: 0.55 });
    lg.rect(52, 34, 8, 8).fill({ color: sealHi, alpha: 0.55 });

    // Pilot pixel contact shadow
    lg.rect(-28, 12, 56, 12).fill({ color: PALETTE.obsidianDeep, alpha: 0.58 });
    lg.rect(-20, 22, 40, 4).fill({ color: PALETTE.obsidianDeep, alpha: 0.4 });

    // 3. Brazier torch sprites (3x) and selected pilot sprite (4x with gentle idle bob)
    const torchTexL = this.getAtlasTex(`prop_torch_${torchFrameL}`);
    const torchTexR = this.getAtlasTex(`prop_torch_${torchFrameR}`);
    if (this.titleTorchLeft) {
      if (torchTexL) {
        this.titleTorchLeft.texture = torchTexL;
        this.titleTorchLeft.scale.set(3);
        this.titleTorchLeft.position.set(-DIORAMA_TORCH_X, -22);
        this.titleTorchLeft.visible = true;
      } else {
        this.titleTorchLeft.visible = false;
      }
    }
    if (this.titleTorchRight) {
      if (torchTexR) {
        this.titleTorchRight.texture = torchTexR;
        this.titleTorchRight.scale.set(3);
        this.titleTorchRight.position.set(DIORAMA_TORCH_X, -22);
        this.titleTorchRight.visible = true;
      } else {
        this.titleTorchRight.visible = false;
      }
    }

    const pilotFrame = Math.floor(time * 2.5) % 2;
    const pilotTex =
      this.getAtlasTex(`player_${aspect}_${pilotFrame}`) ??
      this.getAtlasTex(`player_chronomancer_${pilotFrame}`);
    const pilotBob = Math.round(Math.sin(time * 3.0) * 3);
    if (this.titlePilotSprite) {
      if (pilotTex) {
        this.titlePilotSprite.texture = pilotTex;
        this.titlePilotSprite.scale.set(4);
        this.titlePilotSprite.position.set(0, -24 + pilotBob);
        this.titlePilotSprite.visible = true;
      } else {
        this.titlePilotSprite.visible = false;
      }
    }

    // Fallback blocky torches & pilot silhouette when atlas fails to load
    if (!this.hasAtlas) {
      for (const tx of [-DIORAMA_TORCH_X, DIORAMA_TORCH_X]) {
        lg.rect(tx - 16, -4, 32, 16).fill({ color: PALETTE.borderOuter });
        lg.rect(tx - 10, -34, 20, 30).fill({ color: PIXEL_FIRE });
        lg.rect(tx - 6, -42, 12, 18).fill({ color: PALETTE.amberBright });
      }
      lg.rect(-24, -64 + pilotBob, 48, 76).fill({ color: sealCol });
      lg.rect(-12, -52 + pilotBob, 24, 16).fill({ color: PALETTE.white });
    }

    // 4. Rising chunky orange campfire & cool ice pixel embers
    const eg = this.titleEmberGfx;
    eg.clear();
    for (let i = 0; i < this.titleEmbers.length; i += 1) {
      const em = this.titleEmbers[i];
      if (!em) continue;
      const progress = (time * em.speed + em.phase) % 1;
      const ex = Math.round(em.originX + Math.sin(time * 2.4 + em.phase * 6.28) * em.driftAmp);
      const ey = Math.round(em.originY - progress * em.riseHeight);
      const alpha = progress > 0.72 ? 0.5 : 0.94;
      const color = em.isIce
        ? progress < 0.35
          ? PALETTE.white
          : progress < 0.7
            ? PALETTE.cyanBright
            : PALETTE.cyanCore
        : progress < 0.3
          ? PALETTE.amberBright
          : progress < 0.65
            ? PALETTE.amberCore
            : PIXEL_FIRE;
      const sz = progress > 0.78 ? 2 : em.size;
      eg.rect(ex, ey, sz, sz).fill({ color, alpha });
    }
  }

  private rebuildStaticArena(act: number, isTutorial = false): void {
    // Clear scorch decals on act change or tutorial mode swap
    this.clearDecals();

    const actIndex = act === 2 ? 2 : act >= 3 ? 3 : 1;
    const accent = isTutorial
      ? PALETTE.cyanCore
      : actIndex === 2
        ? PALETTE.amberDeep
        : actIndex === 3
          ? PALETTE.violetCore
          : PALETTE.cyanDeep;
    const accentBright = isTutorial
      ? PALETTE.cyanBright
      : actIndex === 2
        ? PALETTE.amberCore
        : actIndex === 3
          ? PALETTE.violetCore
          : PALETTE.cyanCore;
    const floorFill = isTutorial
      ? PALETTE.obsidianSurface
      : actIndex === 2
        ? PALETTE.crimsonDeep
        : actIndex === 3
          ? PIXEL_VAULT
          : PALETTE.obsidianMid;
    const floorAlt = isTutorial
      ? PALETTE.obsidianLight
      : actIndex === 2
        ? PIXEL_KILN_ALT
        : actIndex === 3
          ? PIXEL_VAULT_ALT
          : PALETTE.obsidianLight;

    // 1. Base backing + hard pixel drop shadow
    const bg = this.arenaStaticGfx;
    bg.clear();
    bg.rect(-10, -8, ARENA_WIDTH + 30, ARENA_HEIGHT + 30).fill({
      color: PALETTE.obsidianDeep,
      alpha: 0.85,
    });
    bg.rect(0, 0, ARENA_WIDTH, ARENA_HEIGHT).fill({ color: floorFill });

    // 2. Populate 32x32 dungeon floor tile sprites in place (deterministic hash per cell)
    const tileTint = isTutorial ? PALETTE.cyanBright : 0xffffff;
    let idx = 0;
    for (let row = 0; row < ARENA_TILE_ROWS; row += 1) {
      for (let col = 0; col < ARENA_TILE_COLS; col += 1) {
        const sp = this.arenaTileSprites[idx];
        idx += 1;
        if (!sp) continue;
        if (!this.hasAtlas) {
          sp.visible = false;
          continue;
        }
        const variant = hashTileVariant(col, row, actIndex);
        const tex = this.getAtlasTex(`tile_act${actIndex}_${variant}`);
        if (tex) {
          sp.texture = tex;
          sp.tint = tileTint;
          sp.alpha = isTutorial ? 0.88 : 1;
          sp.visible = true;
        } else {
          sp.visible = false;
        }
      }
    }

    // Fallback pixel checkerboard grid when atlas is unavailable
    if (!this.hasAtlas) {
      for (let row = 0; row < ARENA_TILE_ROWS; row += 1) {
        for (let col = 0; col < ARENA_TILE_COLS; col += 1) {
          const x = col * TILE_SIZE;
          const y = row * TILE_SIZE;
          if ((row + col) % 2 === 1) {
            bg.rect(
              x,
              y,
              Math.min(TILE_SIZE, ARENA_WIDTH - x),
              Math.min(TILE_SIZE, ARENA_HEIGHT - y),
            ).fill({ color: floorAlt, alpha: 0.45 });
          }
          bg.rect(x, y, TILE_SIZE, 1).fill({ color: PALETTE.obsidianDeep, alpha: 0.35 });
          bg.rect(x, y, 1, TILE_SIZE).fill({ color: PALETTE.obsidianDeep, alpha: 0.35 });
        }
      }
    }

    // 3. Subtle pixel center inlay + crisp tutorial blueprint markers
    const ig = this.arenaFloorInlayGfx;
    ig.clear();
    const cx = Math.round(ARENA_WIDTH * 0.5);
    const cy = Math.round(ARENA_HEIGHT * 0.5);

    // Subtle square center sanctum floor inlay (pixelated corners, stays quiet under combat)
    ig.rect(cx - 128, cy - 128, 256, 256).stroke({
      color: accentBright,
      width: 2,
      alpha: isTutorial ? 0.24 : 0.14,
    });
    ig.rect(cx - 64, cy - 64, 128, 128).stroke({
      color: accentBright,
      width: 2,
      alpha: isTutorial ? 0.22 : 0.12,
    });
    // Center cross pixel ticks
    for (let d = -160; d <= 160; d += 16) {
      if (Math.abs(d) < 16) continue;
      ig.rect(cx + d - 2, cy - 1, 4, 2).fill({ color: accentBright, alpha: 0.16 });
      ig.rect(cx - 1, cy + d - 2, 2, 4).fill({ color: accentBright, alpha: 0.16 });
    }
    ig.rect(cx - 4, cy - 4, 8, 8).fill({ color: accentBright, alpha: 0.2 });

    if (isTutorial) {
      // Crisp blueprint pixel L-brackets at corners + edge ruler ticks
      const bLen = 36;
      const m = 20;
      const corners: readonly (readonly [number, number, number, number])[] = [
        [m, m, 1, 1],
        [ARENA_WIDTH - m, m, -1, 1],
        [m, ARENA_HEIGHT - m, 1, -1],
        [ARENA_WIDTH - m, ARENA_HEIGHT - m, -1, -1],
      ];
      for (const [bx, by, sx, sy] of corners) {
        const hx = sx > 0 ? bx : bx - bLen;
        const vy = sy > 0 ? by : by - bLen;
        ig.rect(hx, sy > 0 ? by : by - 4, bLen, 4).fill({ color: PALETTE.cyanBright, alpha: 0.52 });
        ig.rect(sx > 0 ? bx : bx - 4, vy, 4, bLen).fill({ color: PALETTE.cyanBright, alpha: 0.52 });
        ig.rect(bx - 2, by - 2, 4, 4).fill({ color: PALETTE.white, alpha: 0.72 });
      }
      for (let rx = 100; rx < ARENA_WIDTH; rx += 100) {
        ig.rect(rx - 1, 8, 2, 10).fill({ color: PALETTE.cyanCore, alpha: 0.42 });
        ig.rect(rx - 1, ARENA_HEIGHT - 18, 2, 10).fill({ color: PALETTE.cyanCore, alpha: 0.42 });
      }
      for (let ry = 100; ry < ARENA_HEIGHT; ry += 100) {
        ig.rect(8, ry - 1, 10, 2).fill({ color: PALETTE.cyanCore, alpha: 0.42 });
        ig.rect(ARENA_WIDTH - 18, ry - 1, 10, 2).fill({ color: PALETTE.cyanCore, alpha: 0.42 });
      }
    }

    // 4. Chunky beveled dark-stone & brass-rivet pixel perimeter wall border
    const wg = this.arenaBorderGfx;
    wg.clear();
    const w = ARENA_WIDTH;
    const h = ARENA_HEIGHT;
    const wallT = 16;

    // Outer 2px ink outline around entire frame
    wg.rect(-wallT - 2, -wallT - 2, w + wallT * 2 + 4, wallT + 2).fill({
      color: PALETTE.obsidianDeep,
    });
    wg.rect(-wallT - 2, h, w + wallT * 2 + 4, wallT + 2).fill({ color: PALETTE.obsidianDeep });
    wg.rect(-wallT - 2, 0, wallT + 2, h).fill({ color: PALETTE.obsidianDeep });
    wg.rect(w, 0, wallT + 2, h).fill({ color: PALETTE.obsidianDeep });

    // Stone slab body (UI Surface #1f1c29)
    wg.rect(-wallT, -wallT, w + wallT * 2, wallT).fill({ color: PALETTE.obsidianSurface });
    wg.rect(-wallT, h, w + wallT * 2, wallT).fill({ color: PALETTE.obsidianSurface });
    wg.rect(-wallT, 0, wallT, h).fill({ color: PALETTE.obsidianSurface });
    wg.rect(w, 0, wallT, h).fill({ color: PALETTE.obsidianSurface });

    // Beveled stone outer highlight (#48445c) on top & left, deep shadow (#110e17) on bottom & right
    wg.rect(-wallT, -wallT, w + wallT * 2, 3).fill({ color: PALETTE.borderOuter });
    wg.rect(-wallT, -wallT, 3, h + wallT * 2).fill({ color: PALETTE.borderOuter });
    wg.rect(-wallT, h + wallT - 3, w + wallT * 2, 3).fill({ color: PALETTE.obsidianDeep });
    wg.rect(w + wallT - 3, -wallT, 3, h + wallT * 2).fill({ color: PALETTE.obsidianDeep });

    // Inner stepped stone face + Act trim line
    wg.rect(-6, -6, w + 12, 6).fill({ color: PIXEL_UI_ALT });
    wg.rect(-6, h, w + 12, 6).fill({ color: PALETTE.obsidianDeep });
    wg.rect(-6, -6, 6, h + 12).fill({ color: PIXEL_UI_ALT });
    wg.rect(w, -6, 6, h + 12).fill({ color: PALETTE.obsidianDeep });
    wg.rect(-2, -2, w + 4, h + 4).stroke({ color: accent, width: 2 });

    // Stone brick mortar notches every 64px
    for (let x = 64; x < w; x += 64) {
      wg.rect(x - 1, -wallT + 3, 2, wallT - 5).fill({ color: PALETTE.obsidianDeep });
      wg.rect(x - 1, h + 2, 2, wallT - 5).fill({ color: PALETTE.obsidianDeep });
    }
    for (let y = 64; y < h; y += 64) {
      wg.rect(-wallT + 3, y - 1, wallT - 5, 2).fill({ color: PALETTE.obsidianDeep });
      wg.rect(w + 2, y - 1, wallT - 5, 2).fill({ color: PALETTE.obsidianDeep });
    }

    // Brass rivets (#9e5a1d base, #e69c2e core, #fae166 glint)
    const drawRivet = (rx: number, ry: number): void => {
      wg.rect(rx - 3, ry - 3, 6, 6).fill({ color: PALETTE.amberDeep });
      wg.rect(rx - 2, ry - 2, 4, 4).fill({ color: PALETTE.amberCore });
      wg.rect(rx - 2, ry - 2, 2, 2).fill({ color: PALETTE.amberBright });
    };
    for (let x = 96; x < w - 64; x += 128) {
      drawRivet(x, -9);
      drawRivet(x, h + 9);
    }
    for (let y = 96; y < h - 64; y += 128) {
      drawRivet(-9, y);
      drawRivet(w + 9, y);
    }
    // Chunky corner rivets
    drawRivet(-9, -9);
    drawRivet(w + 9, -9);
    drawRivet(-9, h + 9);
    drawRivet(w + 9, h + 9);
  }

  private drawArenaAnimatedFrame(arena: ArenaState, time: number): void {
    const g = this.arenaAnimGfx;
    g.clear();

    const slowBlend = clamp(1 - (this.smoothTimeScale - TIME_SCALE_SLOW) / 0.95, 0, 1);
    const borderCol = slowBlend > 0.5 ? PALETTE.cyanCore : PALETTE.amberCore;
    const pulseOn = Math.floor(time * (slowBlend > 0.5 ? 2.5 : 5.0)) % 2 === 0;

    // Crisp reactive pixel inner border accent tinted by time-dilation state
    g.rect(0, 0, ARENA_WIDTH, ARENA_HEIGHT).stroke({
      color: borderCol,
      width: 2,
      alpha: 0.3 + (pulseOn ? 0.25 : 0.08) + this.snapPulseAmber * 0.4,
    });

    // Crisp pixel corner beacon lamps (no soft blurred circles)
    for (let i = 0; i < ARENA_CORNERS.length; i += 1) {
      const c = ARENA_CORNERS[i];
      if (!c) continue;
      const [px, py] = c;
      const lampOn = Math.floor(time * 3 + i) % 2 === 0;
      g.rect(px - 6, py - 6, 12, 12).fill({ color: PALETTE.obsidianDeep });
      g.rect(px - 4, py - 4, 8, 8).fill({ color: PALETTE.obsidianLight });
      g.rect(px - 2, py - 2, 4, 4).fill({
        color: lampOn ? (slowBlend > 0.5 ? PALETTE.cyanBright : PALETTE.amberBright) : borderCol,
      });
    }

    // Subtle slow-motion pixel reticle brackets at center when time dilation engages
    if (slowBlend > 0.25) {
      const cx = Math.round(ARENA_WIDTH * 0.5);
      const cy = Math.round(ARENA_HEIGHT * 0.5);
      const d = 148 + (Math.floor(arena.realElapsed * 4) % 2) * 4;
      const len = 14;
      const a = slowBlend * 0.35;
      g.rect(cx - d, cy - d, len, 2).fill({ color: PALETTE.cyanBright, alpha: a });
      g.rect(cx - d, cy - d, 2, len).fill({ color: PALETTE.cyanBright, alpha: a });
      g.rect(cx + d - len, cy - d, len, 2).fill({ color: PALETTE.cyanBright, alpha: a });
      g.rect(cx + d - 2, cy - d, 2, len).fill({ color: PALETTE.cyanBright, alpha: a });
      g.rect(cx - d, cy + d - 2, len, 2).fill({ color: PALETTE.cyanBright, alpha: a });
      g.rect(cx - d, cy + d - len, 2, len).fill({ color: PALETTE.cyanBright, alpha: a });
      g.rect(cx + d - len, cy + d - 2, len, 2).fill({ color: PALETTE.cyanBright, alpha: a });
      g.rect(cx + d - 2, cy + d - len, 2, len).fill({ color: PALETTE.cyanBright, alpha: a });
    }
  }

  private drawTelegraphsAndHazards(
    arena: ArenaState,
    time: number,
    aimWorldX: number,
    aimWorldY: number,
    previewCard: PreviewCardSpec | null,
  ): void {
    const g = this.telegraphGfx;
    g.clear();

    // Tutorial Chrono Beacon & guide line
    if (arena.tutorialBeacon) {
      const b = arena.tutorialBeacon;
      const p = 0.5 + 0.5 * Math.sin(time * 4.5);
      // Guide chevron line from player to beacon
      g.moveTo(arena.player.x, arena.player.y)
        .lineTo(b.x, b.y)
        .stroke({ color: PALETTE.amberBright, width: 2, alpha: 0.25 + p * 0.16 });
      // Pulsing golden concentric rings
      g.circle(b.x, b.y, b.radius + 10 + p * 12).stroke({
        color: PALETTE.amberBright,
        width: 2.2,
        alpha: 0.3 + (1 - p) * 0.45,
      });
      g.circle(b.x, b.y, b.radius)
        .fill({ color: PALETTE.amberCore, alpha: 0.12 + p * 0.08 })
        .stroke({ color: PALETTE.amberBright, width: 3.2, alpha: 0.9 });
      g.poly(drawHex(b.x, b.y, b.radius * 0.65, time * 0.8), true).stroke({
        color: PALETTE.white,
        width: 1.6,
        alpha: 0.72,
      });
      drawDiamond(g, b.x, b.y, 12 + p * 3, -time * 1.1);
      g.fill({ color: PALETTE.amberBright, alpha: 0.92 }).stroke({
        color: PALETTE.white,
        width: 1.4,
      });
    }

    // Live translucent card aim shape preview when hovering/selecting a card
    if (previewCard) {
      const pl = arena.player;
      const aimAngle = Math.atan2(aimWorldY - pl.y, aimWorldX - pl.x);
      const col = getElementColor(previewCard.element);
      const c = Math.cos(aimAngle);
      const s = Math.sin(aimAngle);
      switch (previewCard.targetType) {
        case "nova": {
          const r = Math.max(80, previewCard.range);
          g.circle(pl.x, pl.y, r)
            .fill({ color: col, alpha: 0.08 })
            .stroke({ color: col, width: 2, alpha: 0.62 });
          break;
        }
        case "arc": {
          const r = Math.max(90, previewCard.range);
          const half = Math.max(0.35, previewCard.arcAngle * 0.5);
          g.moveTo(pl.x, pl.y)
            .arc(pl.x, pl.y, r, aimAngle - half, aimAngle + half)
            .lineTo(pl.x, pl.y)
            .fill({ color: col, alpha: 0.11 })
            .stroke({ color: col, width: 2, alpha: 0.68 });
          break;
        }
        case "beam": {
          const r = Math.max(240, previewCard.range);
          const hw = 14;
          const nx = -s * hw;
          const ny = c * hw;
          const ex = pl.x + c * r;
          const ey = pl.y + s * r;
          g.poly(
            [pl.x + nx, pl.y + ny, ex + nx, ey + ny, ex - nx, ey - ny, pl.x - nx, pl.y - ny],
            true,
          )
            .fill({ color: col, alpha: 0.1 })
            .stroke({ color: col, width: 1.8, alpha: 0.65 });
          break;
        }
        case "mine": {
          const dist = Math.min(
            previewCard.range || 160,
            Math.hypot(aimWorldX - pl.x, aimWorldY - pl.y),
          );
          const mx = pl.x + c * Math.max(55, dist);
          const my = pl.y + s * Math.max(55, dist);
          g.circle(mx, my, 92)
            .fill({ color: col, alpha: 0.09 })
            .stroke({ color: col, width: 2, alpha: 0.68 });
          break;
        }
        case "dash_strike": {
          const r = Math.max(120, previewCard.range + 40);
          g.moveTo(pl.x, pl.y)
            .lineTo(pl.x + c * r, pl.y + s * r)
            .stroke({ color: col, width: 4, alpha: 0.35 });
          g.circle(pl.x + c * r, pl.y + s * r, 30).stroke({ color: col, width: 2, alpha: 0.7 });
          break;
        }
        case "projectile": {
          const count = Math.max(1, previewCard.projectileCount);
          const len = Math.min(460, Math.max(220, previewCard.range));
          const spread = previewCard.spreadAngle || 0;
          for (let k = 0; k < count; k += 1) {
            const offset = count === 1 ? 0 : (k / (count - 1) - 0.5) * spread;
            const a = aimAngle + offset;
            g.moveTo(pl.x + Math.cos(a) * (pl.radius + 8), pl.y + Math.sin(a) * (pl.radius + 8))
              .lineTo(pl.x + Math.cos(a) * len, pl.y + Math.sin(a) * len)
              .stroke({ color: col, width: 1.6, alpha: 0.5 });
          }
          break;
        }
        case "self": {
          g.circle(pl.x, pl.y, pl.radius + 26)
            .fill({ color: col, alpha: 0.09 })
            .stroke({ color: col, width: 2.2, alpha: 0.72 });
          break;
        }
      }
    }

    // Ground Hazards first
    for (let i = 0; i < arena.hazards.length; i += 1) {
      const hz = arena.hazards[i];
      if (!hz) continue;
      this.drawHazard(g, hz, time);
    }

    // Active enemy telegraphs with crisp 0→1 fill progression
    for (let i = 0; i < arena.enemies.length; i += 1) {
      const enemy = arena.enemies[i];
      if (!enemy || enemy.aiState !== "telegraph" || enemy.telegraphDuration <= 0) continue;

      const progress = clamp(1 - enemy.telegraphTimer / enemy.telegraphDuration, 0, 1);
      const imminent = progress > 0.78;
      const locked = progress > 0.65;
      const hc = this.highContrastTelegraphs;
      const baseWarn =
        imminent || hc ? PALETTE.white : progress > 0.45 ? PALETTE.crimsonCore : PALETTE.amberCore;
      const pulse = 0.7 + 0.3 * Math.sin(time * (14 + progress * 22));

      switch (enemy.telegraphType) {
        case "ring": {
          const tx = enemy.telegraphX;
          const ty = enemy.telegraphY;
          const tr = enemy.telegraphRadius;
          if (hc) {
            g.circle(tx, ty, tr + 3).stroke({ color: PALETTE.white, width: 3, alpha: 0.95 });
          }
          g.circle(tx, ty, tr)
            .fill({ color: PALETTE.crimsonCore, alpha: (hc ? 0.16 : 0.08) + progress * 0.16 })
            .stroke({
              color: baseWarn,
              width: imminent || hc ? 3.2 : 2,
              alpha: 0.65 + progress * 0.32,
            });
          // Growing inner ring showing exact blast timing
          g.circle(tx, ty, Math.max(4, tr * progress))
            .fill({ color: PALETTE.amberCore, alpha: 0.12 + progress * 0.18 })
            .stroke({
              color: imminent ? PALETTE.white : PALETTE.amberBright,
              width: 1.5,
              alpha: 0.85,
            });
          break;
        }

        case "cone": {
          const arc = enemy.isBoss ? 1.15 : 0.85;
          const len = enemy.isBoss ? 250 : 195;
          const startA = enemy.telegraphAngle - arc * 0.5;
          const endA = enemy.telegraphAngle + arc * 0.5;
          // Outer wedge outline
          g.moveTo(enemy.x, enemy.y)
            .arc(enemy.x, enemy.y, len, startA, endA)
            .lineTo(enemy.x, enemy.y)
            .fill({ color: PALETTE.crimsonCore, alpha: 0.07 + progress * 0.12 })
            .stroke({ color: baseWarn, width: 2, alpha: 0.55 + progress * 0.35 });
          // Expanding inner sweep wedge
          g.moveTo(enemy.x, enemy.y)
            .arc(enemy.x, enemy.y, len * progress, startA, endA)
            .lineTo(enemy.x, enemy.y)
            .fill({ color: PALETTE.amberCore, alpha: 0.14 + progress * 0.18 });
          break;
        }

        case "line": {
          const len = 920;
          const ex = enemy.x + Math.cos(enemy.telegraphAngle) * len;
          const ey = enemy.y + Math.sin(enemy.telegraphAngle) * len;
          const w = locked ? 2.4 + (imminent ? 2 : 0) : 5 - progress * 2.5;
          g.moveTo(enemy.x, enemy.y)
            .lineTo(ex, ey)
            .stroke({
              color: locked ? PALETTE.crimsonCore : PALETTE.amberCore,
              width: w + 4,
              alpha: 0.22 * pulse,
            });
          g.moveTo(enemy.x, enemy.y)
            .lineTo(ex, ey)
            .stroke({
              color: imminent
                ? PALETTE.white
                : locked
                  ? PALETTE.crimsonBright
                  : PALETTE.amberBright,
              width: Math.max(1.2, w * 0.65),
              alpha: 0.75 + progress * 0.25,
            });
          break;
        }

        case "charge": {
          const len = enemy.isBoss ? 310 : 250;
          const halfW = enemy.radius * 0.95;
          const c = Math.cos(enemy.telegraphAngle);
          const s = Math.sin(enemy.telegraphAngle);
          const nx = -s * halfW;
          const ny = c * halfW;
          const tx = enemy.x + c * len;
          const ty = enemy.y + s * len;
          const fillTx = enemy.x + c * (len * progress);
          const fillTy = enemy.y + s * (len * progress);

          g.poly(
            [
              enemy.x + nx,
              enemy.y + ny,
              tx + nx,
              ty + ny,
              tx - nx,
              ty - ny,
              enemy.x - nx,
              enemy.y - ny,
            ],
            true,
          )
            .fill({ color: PALETTE.crimsonCore, alpha: 0.08 + progress * 0.1 })
            .stroke({ color: baseWarn, width: locked ? 2.4 : 1.6, alpha: 0.6 + progress * 0.35 });

          g.poly(
            [
              enemy.x + nx,
              enemy.y + ny,
              fillTx + nx,
              fillTy + ny,
              fillTx - nx,
              fillTy - ny,
              enemy.x - nx,
              enemy.y - ny,
            ],
            true,
          ).fill({ color: PALETTE.amberCore, alpha: 0.12 + progress * 0.16 });
          break;
        }

        case "orb_burst": {
          const r = enemy.radius + 14 + (1 - progress) * 18;
          g.circle(enemy.x, enemy.y, r).stroke({
            color: baseWarn,
            width: imminent ? 2.8 : 1.8,
            alpha: 0.55 + progress * 0.4,
          });
          // Directional preview ticks
          const count = enemy.isBoss ? 8 + (enemy.phase - 1) * 3 : enemy.isElite ? 6 : 3;
          for (let k = 0; k < count; k += 1) {
            const a = enemy.isBoss
              ? enemy.telegraphAngle + (k / count) * Math.PI * 2
              : enemy.telegraphAngle + (count === 1 ? 0 : (k / (count - 1) - 0.5) * 0.65);
            const sx = enemy.x + Math.cos(a) * (enemy.radius + 5);
            const sy = enemy.y + Math.sin(a) * (enemy.radius + 5);
            const ex = enemy.x + Math.cos(a) * (enemy.radius + 22 + progress * 14);
            const ey = enemy.y + Math.sin(a) * (enemy.radius + 22 + progress * 14);
            g.moveTo(sx, sy)
              .lineTo(ex, ey)
              .stroke({
                color: imminent ? PALETTE.white : PALETTE.amberBright,
                width: 2,
                alpha: 0.65 + progress * 0.3,
              });
          }
          break;
        }

        case "laser_sweep": {
          const beamCount = enemy.phase >= 3 ? 3 : enemy.phase === 2 ? 2 : 1;
          const sweepDir: 1 | -1 = enemy.laserSweepDir ?? 1;
          const sweepSpan = (enemy.phase >= 3 ? 0.95 : 0.72) * 1.45;
          const laserCol =
            hc || imminent
              ? PALETTE.white
              : enemy.archetypeId === "boss_singularity"
                ? PALETTE.violetCore
                : PALETTE.cyanCore;
          const fanLen = 460;
          const lineLen = 920;

          for (let b = 0; b < beamCount; b += 1) {
            const beamAngle = enemy.telegraphAngle + (b / beamCount) * Math.PI * 2;
            const endSweep = beamAngle + sweepSpan * sweepDir;
            const a0 = sweepDir === 1 ? beamAngle : endSweep;
            const a1 = sweepDir === 1 ? endSweep : beamAngle;

            // Translucent sweeping beam fan
            g.moveTo(enemy.x, enemy.y)
              .arc(enemy.x, enemy.y, fanLen, a0, a1)
              .lineTo(enemy.x, enemy.y)
              .fill({
                color: laserCol,
                alpha: (hc ? 0.14 : 0.08) + progress * 0.12,
              });

            // Sweep direction chevrons along two arcs
            for (const chevR of LASER_CHEVRON_RADII) {
              for (let c = 0; c < 3; c += 1) {
                const frac = 0.2 + c * 0.3;
                const ca = beamAngle + sweepSpan * sweepDir * frac;
                const tang = ca + (sweepDir === 1 ? Math.PI * 0.5 : -Math.PI * 0.5);
                const cx = enemy.x + Math.cos(ca) * chevR;
                const cy = enemy.y + Math.sin(ca) * chevR;
                const tipX = cx + Math.cos(tang) * 9;
                const tipY = cy + Math.sin(tang) * 9;
                const backX = cx - Math.cos(tang) * 4;
                const backY = cy - Math.sin(tang) * 4;
                const nx = -Math.sin(tang) * 6;
                const ny = Math.cos(tang) * 6;
                g.moveTo(backX + nx, backY + ny)
                  .lineTo(tipX, tipY)
                  .lineTo(backX - nx, backY - ny)
                  .stroke({
                    color: imminent ? PALETTE.white : laserCol,
                    width: 2.2,
                    alpha: 0.55 + progress * 0.4,
                  });
              }
            }

            // Full leading beam axis line
            const ex = enemy.x + Math.cos(beamAngle) * lineLen;
            const ey = enemy.y + Math.sin(beamAngle) * lineLen;
            g.moveTo(enemy.x, enemy.y)
              .lineTo(ex, ey)
              .stroke({
                color: laserCol,
                width: locked ? 6 : 4,
                alpha: 0.22 * pulse + progress * 0.18,
              });
            g.moveTo(enemy.x, enemy.y)
              .lineTo(ex, ey)
              .stroke({
                color: imminent ? PALETTE.white : PALETTE.amberBright,
                width: imminent ? 2.6 : 1.8,
                alpha: 0.72 + progress * 0.26,
              });
          }
          break;
        }

        case "lava_zone": {
          const count = enemy.phase >= 2 ? 3 : 2;
          const tr = enemy.telegraphRadius;
          const tx = enemy.telegraphX;
          const ty = enemy.telegraphY;

          // Subtle preview side rings matching furnace eruption positions
          for (let k = 1; k < count; k += 1) {
            const offsetAngle = enemy.telegraphAngle + (k === 1 ? 1 : -1) * 1.15;
            const lx = clamp(tx + Math.cos(offsetAngle) * 120, 85, arena.width - 85);
            const ly = clamp(ty + Math.sin(offsetAngle) * 120, 85, arena.height - 85);
            g.circle(lx, ly, tr)
              .fill({ color: PALETTE.crimsonCore, alpha: 0.05 + progress * 0.08 })
              .stroke({
                color: hc ? PALETTE.white : PALETTE.amberCore,
                width: hc ? 2.4 : 1.5,
                alpha: 0.42 + progress * 0.35,
              });
            g.circle(lx, ly, Math.max(4, tr * progress * 0.85)).stroke({
              color: PALETTE.crimsonBright,
              width: 1.2,
              alpha: 0.45 + progress * 0.25,
            });
          }

          // Primary bubbling amber-crimson target ring
          if (hc) {
            g.circle(tx, ty, tr + 3).stroke({ color: PALETTE.white, width: 3, alpha: 0.92 });
          }
          g.circle(tx, ty, tr)
            .fill({ color: PALETTE.crimsonCore, alpha: (hc ? 0.16 : 0.09) + progress * 0.16 })
            .stroke({
              color: imminent ? PALETTE.white : PALETTE.amberCore,
              width: imminent || hc ? 3.2 : 2.2,
              alpha: 0.72 + progress * 0.26,
            });
          g.circle(tx, ty, Math.max(5, tr * progress))
            .fill({ color: PALETTE.amberCore, alpha: 0.14 + progress * 0.18 })
            .stroke({
              color: imminent ? PALETTE.white : PALETTE.crimsonBright,
              width: 1.8,
              alpha: 0.85,
            });
          for (let b = 0; b < 4; b += 1) {
            const ba = time * 2.2 + b * 1.57;
            const br = tr * (0.28 + 0.34 * ((b * 0.37 + time * 0.6) % 1));
            const bubR = 4 + 3 * Math.sin(time * 9 + b * 2.1);
            g.circle(tx + Math.cos(ba) * br, ty + Math.sin(ba) * br, bubR).stroke({
              color: PALETTE.amberBright,
              width: 1.4,
              alpha: 0.45 + progress * 0.4,
            });
          }
          break;
        }

        case "gravity_well": {
          const tx = enemy.telegraphX;
          const ty = enemy.telegraphY;
          const tr = enemy.telegraphRadius;
          if (hc) {
            g.circle(tx, ty, tr + 3).stroke({ color: PALETTE.white, width: 3, alpha: 0.95 });
          }
          g.circle(tx, ty, tr)
            .fill({ color: PALETTE.violetCore, alpha: 0.06 + progress * 0.09 })
            .stroke({
              color: imminent ? PALETTE.white : PALETTE.violetBright,
              width: imminent || hc ? 2.8 : 2,
              alpha: 0.62 + progress * 0.34,
            });

          // Inward converging violet vortex rings
          for (let k = 0; k < 3; k += 1) {
            const phase = (time * 1.35 + k / 3) % 1;
            const vr = Math.max(8, tr * (1 - phase));
            const alpha = Math.sin(phase * Math.PI) * (0.45 + progress * 0.38);
            g.circle(tx, ty, vr).stroke({
              color: k % 2 === 0 ? PALETTE.violetCore : PALETTE.violetBright,
              width: 2,
              alpha,
            });
          }
          g.circle(tx, ty, Math.max(8, tr * (1 - progress))).stroke({
            color: imminent ? PALETTE.white : PALETTE.violetBright,
            width: 2.2,
            alpha: 0.85,
          });
          // Inward pull direction ticks
          for (let k = 0; k < 6; k += 1) {
            const a = -time * 1.2 + (k / 6) * Math.PI * 2;
            const rOut = tr - 10;
            const rIn = tr - 26;
            g.moveTo(tx + Math.cos(a) * rOut, ty + Math.sin(a) * rOut)
              .lineTo(tx + Math.cos(a) * rIn, ty + Math.sin(a) * rIn)
              .stroke({ color: PALETTE.violetBright, width: 1.8, alpha: 0.55 + progress * 0.3 });
          }
          break;
        }

        case "chrono_warp": {
          const tx = enemy.telegraphX;
          const ty = enemy.telegraphY;
          const tr = enemy.telegraphRadius;
          const warpCol = lerpColor(PALETTE.gold, PALETTE.crimsonCore, 0.35 + 0.35 * progress);
          if (hc) {
            g.circle(tx, ty, tr + 3).stroke({ color: PALETTE.white, width: 3, alpha: 0.95 });
          }
          g.circle(tx, ty, tr)
            .fill({ color: warpCol, alpha: 0.06 + progress * 0.1 })
            .stroke({
              color: imminent ? PALETTE.white : warpCol,
              width: imminent || hc ? 3 : 2,
              alpha: 0.65 + progress * 0.32,
            });
          // Warped inner counter-rotating hex dial
          g.poly(drawHex(tx, ty, tr * 0.72, -time * 0.9), true).stroke({
            color: PALETTE.gold,
            width: 1.6,
            alpha: 0.45 + progress * 0.32,
          });
          // 12 clock ticks
          for (let k = 0; k < 12; k += 1) {
            const a = (k / 12) * Math.PI * 2;
            const isMajor = k % 3 === 0;
            const r0 = tr * (isMajor ? 0.8 : 0.88);
            g.moveTo(tx + Math.cos(a) * r0, ty + Math.sin(a) * r0)
              .lineTo(tx + Math.cos(a) * tr, ty + Math.sin(a) * tr)
              .stroke({
                color: isMajor ? PALETTE.crimsonBright : PALETTE.amberBright,
                width: isMajor ? 2.4 : 1.3,
                alpha: 0.6 + progress * 0.35,
              });
          }
          // Accelerating clock hands
          const fastHand = -Math.PI * 0.5 + time * (3 + progress * 5);
          const slowHand = -Math.PI * 0.5 + progress * Math.PI * 2;
          g.moveTo(tx, ty)
            .lineTo(tx + Math.cos(fastHand) * (tr * 0.76), ty + Math.sin(fastHand) * (tr * 0.76))
            .stroke({ color: PALETTE.gold, width: 2.2, alpha: 0.86 });
          g.moveTo(tx, ty)
            .lineTo(tx + Math.cos(slowHand) * (tr * 0.48), ty + Math.sin(slowHand) * (tr * 0.48))
            .stroke({ color: PALETTE.crimsonBright, width: 3, alpha: 0.9 });
          break;
        }

        case "summon": {
          const summonR = enemy.radius + 32;
          const spin = time * (1.8 + progress * 2.2);
          // Outer violet summoning hex ring
          g.circle(enemy.x, enemy.y, summonR)
            .fill({ color: PALETTE.violetCore, alpha: 0.08 + progress * 0.12 })
            .stroke({
              color: hc || imminent ? PALETTE.white : PALETTE.violetBright,
              width: imminent || hc ? 2.8 : 1.8,
              alpha: 0.62 + progress * 0.35,
            });
          g.poly(drawHex(enemy.x, enemy.y, summonR * 0.94, spin), true).stroke({
            color: PALETTE.violetCore,
            width: 2,
            alpha: 0.72 + progress * 0.25,
          });
          g.poly(
            drawHex(enemy.x, enemy.y, Math.max(8, summonR * progress), -spin * 1.4),
            true,
          ).stroke({
            color: PALETTE.violetBright,
            width: 1.8,
            alpha: 0.86,
          });
          // Rotating rune ticks
          for (let k = 0; k < 8; k += 1) {
            const a = -spin + (k / 8) * Math.PI * 2;
            const r0 = summonR + 3;
            const r1 = summonR + 10 + progress * 4;
            g.moveTo(enemy.x + Math.cos(a) * r0, enemy.y + Math.sin(a) * r0)
              .lineTo(enemy.x + Math.cos(a) * r1, enemy.y + Math.sin(a) * r1)
              .stroke({ color: PALETTE.violetBright, width: 2, alpha: 0.75 });
          }
          // Spawn-node diamond hints matching shardling positions
          for (const side of SUMMON_NODE_OFFSETS) {
            const sa = enemy.telegraphAngle + side;
            drawDiamond(
              g,
              enemy.x + Math.cos(sa) * summonR,
              enemy.y + Math.sin(sa) * summonR,
              5 + progress * 3,
              sa,
            );
            g.fill({ color: PALETTE.violetBright, alpha: 0.55 + progress * 0.4 });
          }
          break;
        }
      }
    }
  }

  private drawHazard(g: Graphics, hz: Hazard, time: number): void {
    const col = this.resolveColor(hz.color, getElementColor(hz.element));
    const ratio = hz.maxLife > 0 ? clamp(hz.life / hz.maxLife, 0, 1) : 1;
    const pulse = 0.78 + 0.22 * Math.sin(time * 9 + hz.x * 0.05);

    switch (hz.kind) {
      case "beam_trace": {
        const ex = hz.endX ?? hz.x;
        const ey = hz.endY ?? hz.y;
        const w = (hz.radius * 0.9 + 6) * ratio;
        g.moveTo(hz.x, hz.y)
          .lineTo(ex, ey)
          .stroke({
            color: col,
            width: Math.max(2, w * 1.4),
            alpha: 0.38 * ratio,
          });
        g.moveTo(hz.x, hz.y)
          .lineTo(ex, ey)
          .stroke({
            color: PALETTE.white,
            width: Math.max(1.2, w * 0.48),
            alpha: 0.92 * ratio,
          });
        break;
      }

      case "laser_beam": {
        const ex = hz.endX ?? hz.x;
        const ey = hz.endY ?? hz.y;
        const fade = Math.min(1, ratio * 3.5);
        const beamPulse = 0.86 + 0.14 * Math.sin(time * 44);
        const outerW = Math.max(6, hz.radius * 2.2 * beamPulse);
        const midW = Math.max(4, hz.radius * 1.05 * beamPulse);
        const coreW = Math.max(2.6, hz.radius * 0.42);

        // Intense layered glowing beam
        g.moveTo(hz.x, hz.y)
          .lineTo(ex, ey)
          .stroke({ color: col, width: outerW, alpha: 0.22 * fade });
        g.moveTo(hz.x, hz.y)
          .lineTo(ex, ey)
          .stroke({ color: col, width: midW, alpha: 0.68 * fade });
        g.moveTo(hz.x, hz.y)
          .lineTo(ex, ey)
          .stroke({ color: PALETTE.white, width: coreW, alpha: 0.98 * fade });

        // Source muzzle flare
        g.circle(hz.x, hz.y, hz.radius * 1.05 * beamPulse).fill({
          color: col,
          alpha: 0.52 * fade,
        });
        g.circle(hz.x, hz.y, hz.radius * 0.5).fill({ color: PALETTE.white, alpha: 0.96 * fade });

        // Bright impact flare spark at raycast endpoint
        const flareR = hz.radius * (1.2 + 0.35 * Math.sin(time * 38));
        g.circle(ex, ey, flareR * 1.45).fill({ color: col, alpha: 0.34 * fade });
        g.circle(ex, ey, flareR * 0.65).fill({ color: PALETTE.white, alpha: 0.98 * fade });
        for (let k = 0; k < 4; k += 1) {
          const sa = time * 14 + (k / 4) * Math.PI * 2;
          g.moveTo(ex - Math.cos(sa) * flareR * 1.6, ey - Math.sin(sa) * flareR * 1.6)
            .lineTo(ex + Math.cos(sa) * flareR * 1.6, ey + Math.sin(sa) * flareR * 1.6)
            .stroke({ color: PALETTE.white, width: 2, alpha: 0.85 * fade });
        }
        break;
      }

      case "lava_pool": {
        const fade = Math.min(1, ratio * 3.0);
        const boil = 0.82 + 0.18 * Math.sin(time * 7.5 + hz.x * 0.08 + hz.y * 0.06);
        // Dark molten crust + bright amber-crimson magma core
        g.circle(hz.x, hz.y, hz.radius)
          .fill({ color: PALETTE.crimsonDeep, alpha: 0.36 * fade })
          .stroke({ color: PALETTE.crimsonCore, width: 2.8, alpha: 0.86 * fade * boil });
        g.circle(hz.x, hz.y, hz.radius * (0.76 + 0.04 * boil)).fill({
          color: PALETTE.amberCore,
          alpha: 0.28 * fade * boil,
        });
        g.circle(hz.x, hz.y, hz.radius + 3).stroke({
          color: PALETTE.amberBright,
          width: 1.2,
          alpha: 0.45 * fade * boil,
        });
        // Inner heat ripples
        for (let k = 0; k < 3; k += 1) {
          const phase = (time * 0.72 + k / 3 + hz.x * 0.01) % 1;
          const rr = hz.radius * (0.18 + phase * 0.68);
          g.circle(hz.x, hz.y, rr).stroke({
            color: k === 0 ? PALETTE.amberBright : PALETTE.crimsonBright,
            width: 1.6,
            alpha: (1 - phase) * 0.55 * fade,
          });
        }
        // Bubbling magma specks
        for (let k = 0; k < 5; k += 1) {
          const ba = k * 1.26 + hz.y * 0.02 + Math.sin(time * 1.5 + k) * 0.2;
          const br = hz.radius * (0.25 + ((k * 0.29) % 0.5));
          const rad = 2.6 + 2.2 * (0.5 + 0.5 * Math.sin(time * 8 + k * 1.9));
          g.circle(hz.x + Math.cos(ba) * br, hz.y + Math.sin(ba) * br, rad).fill({
            color: PALETTE.amberBright,
            alpha: 0.72 * fade,
          });
        }
        break;
      }

      case "gravity_well": {
        const fade = Math.min(1, ratio * 3.0);
        // Deep violet pull zone & perimeter ring
        g.circle(hz.x, hz.y, hz.radius)
          .fill({ color: 0x160829, alpha: 0.34 * fade })
          .stroke({ color: PALETTE.violetCore, width: 2.2, alpha: 0.76 * fade * pulse });

        // Converging spiral rings pulling toward the core
        for (let k = 0; k < 3; k += 1) {
          const phase = (time * 1.25 + k / 3) % 1;
          const sr = Math.max(12, hz.radius * (1 - phase));
          g.circle(hz.x, hz.y, sr).stroke({
            color: k % 2 === 0 ? PALETTE.violetCore : PALETTE.violetBright,
            width: 1.8,
            alpha: Math.sin(phase * Math.PI) * 0.5 * fade,
          });
        }

        // Rotating violet inward spiral arms
        const arms = 3;
        const segments = 10;
        for (let aIdx = 0; aIdx < arms; aIdx += 1) {
          const baseA = time * 2.6 + (aIdx / arms) * Math.PI * 2;
          for (let s = 0; s < segments; s += 1) {
            const t0 = s / segments;
            const t1 = (s + 1) / segments;
            const r0 = hz.radius * (0.94 - t0 * 0.8);
            const r1 = hz.radius * (0.94 - t1 * 0.8);
            const ang0 = baseA + t0 * 2.1;
            const ang1 = baseA + t1 * 2.1;
            g.moveTo(hz.x + Math.cos(ang0) * r0, hz.y + Math.sin(ang0) * r0)
              .lineTo(hz.x + Math.cos(ang1) * r1, hz.y + Math.sin(ang1) * r1)
              .stroke({
                color: PALETTE.violetBright,
                width: 1.2 + t1 * 1.8,
                alpha: (0.2 + 0.65 * t1) * fade,
              });
          }
        }

        // Dark-bright singularity core
        g.circle(hz.x, hz.y, 18 + 3 * pulse).fill({
          color: PALETTE.violetCore,
          alpha: 0.45 * fade,
        });
        g.circle(hz.x, hz.y, 12)
          .fill({ color: 0x05020b, alpha: 0.96 * fade })
          .stroke({ color: PALETTE.violetBright, width: 2.2, alpha: 0.95 * fade });
        g.circle(hz.x, hz.y, 4.5).fill({ color: PALETTE.white, alpha: 0.9 * fade });
        break;
      }

      case "chrono_warp": {
        const fade = Math.min(1, ratio * 3.0);
        const warpCol = lerpColor(
          PALETTE.gold,
          PALETTE.crimsonCore,
          0.35 + 0.25 * Math.sin(time * 5),
        );
        // Golden-crimson distorted field tint + warning perimeter ring
        g.circle(hz.x, hz.y, hz.radius)
          .fill({ color: warpCol, alpha: 0.13 * fade * pulse })
          .stroke({ color: PALETTE.gold, width: 2.4, alpha: 0.82 * fade });
        for (let k = 0; k < 4; k += 1) {
          const a0 = time * 1.5 + (k * Math.PI) / 2;
          g.moveTo(hz.x + Math.cos(a0) * (hz.radius + 4), hz.y + Math.sin(a0) * (hz.radius + 4))
            .arc(hz.x, hz.y, hz.radius + 4, a0, a0 + 0.55)
            .stroke({ color: PALETTE.crimsonCore, width: 2.6, alpha: 0.78 * fade });
        }

        // Clock dial ticks + warped counter-rotating inner hex
        for (let k = 0; k < 12; k += 1) {
          const a = (k / 12) * Math.PI * 2;
          const isMajor = k % 3 === 0;
          const r0 = hz.radius * (isMajor ? 0.8 : 0.88);
          g.moveTo(hz.x + Math.cos(a) * r0, hz.y + Math.sin(a) * r0)
            .lineTo(hz.x + Math.cos(a) * hz.radius, hz.y + Math.sin(a) * hz.radius)
            .stroke({
              color: isMajor ? PALETTE.crimsonBright : PALETTE.gold,
              width: isMajor ? 2.4 : 1.2,
              alpha: 0.75 * fade,
            });
        }
        g.poly(drawHex(hz.x, hz.y, hz.radius * 0.64, -time * 1.15), true).stroke({
          color: PALETTE.crimsonCore,
          width: 1.6,
          alpha: 0.5 * fade,
        });

        // Fast & slow distorted clock hands
        const fastA = -Math.PI * 0.5 + time * 4.2;
        const slowA = -Math.PI * 0.5 - time * 1.1;
        g.moveTo(hz.x, hz.y)
          .lineTo(
            hz.x + Math.cos(fastA) * (hz.radius * 0.78),
            hz.y + Math.sin(fastA) * (hz.radius * 0.78),
          )
          .stroke({ color: PALETTE.gold, width: 2.4, alpha: 0.92 * fade });
        g.moveTo(hz.x, hz.y)
          .lineTo(
            hz.x + Math.cos(slowA) * (hz.radius * 0.5),
            hz.y + Math.sin(slowA) * (hz.radius * 0.5),
          )
          .stroke({ color: PALETTE.crimsonBright, width: 3.2, alpha: 0.9 * fade });
        g.circle(hz.x, hz.y, 5.2).fill({ color: PALETTE.white, alpha: 0.92 * fade });
        break;
      }

      case "mortar_zone": {
        g.circle(hz.x, hz.y, hz.radius * (1.05 - ratio * 0.1))
          .fill({ color: col, alpha: 0.34 * ratio })
          .stroke({ color: PALETTE.amberBright, width: 3 * ratio, alpha: 0.88 * ratio });
        break;
      }

      case "fire_pool": {
        g.circle(hz.x, hz.y, hz.radius)
          .fill({ color: PALETTE.amberCore, alpha: 0.18 * pulse * Math.min(1, ratio * 2) })
          .stroke({ color: col, width: 1.8, alpha: 0.55 * pulse });
        break;
      }

      case "stasis_field": {
        g.poly(drawHex(hz.x, hz.y, hz.radius, time * 0.35), true)
          .fill({ color: PALETTE.cyanCore, alpha: 0.14 * pulse })
          .stroke({ color: PALETTE.cyanBright, width: 1.8, alpha: 0.65 * pulse });
        break;
      }

      case "mine": {
        const armPulse = hz.armed ? 0.65 + 0.35 * Math.sin(time * 16) : 0.35;
        g.circle(hz.x, hz.y, hz.radius * 0.72).stroke({
          color: col,
          width: 1.2,
          alpha: 0.25 * armPulse,
        });
        drawDiamond(g, hz.x, hz.y, 11, time * 2);
        g.fill({ color: PALETTE.obsidianLight }).stroke({
          color: hz.armed ? col : PALETTE.slateText,
          width: 2.2,
        });
        g.circle(hz.x, hz.y, 3.8).fill({
          color: hz.armed ? PALETTE.amberBright : PALETTE.slateText,
          alpha: 0.95,
        });
        break;
      }
    }
  }

  private drawShadows(arena: ArenaState): void {
    const g = this.shadowGfx;
    g.clear();

    const drawPixelShadow = (
      cx: number,
      cy: number,
      hw: number,
      hh: number,
      alpha: number,
    ): void => {
      const rx = Math.round(cx);
      const ry = Math.round(cy);
      const rw = Math.max(4, Math.round(hw));
      const rh = Math.max(2, Math.round(hh));
      g.rect(rx - rw, ry - rh + 2, rw * 2, Math.max(2, rh * 2 - 4)).fill({
        color: PALETTE.obsidianDeep,
        alpha,
      });
      g.rect(rx - Math.round(rw * 0.72), ry - rh, Math.round(rw * 1.44), rh * 2).fill({
        color: PALETTE.obsidianDeep,
        alpha: alpha * 0.85,
      });
    };

    // Stepped pixel contact shadows for pillars
    for (let i = 0; i < arena.pillars.length; i += 1) {
      const p = arena.pillars[i];
      if (!p) continue;
      drawPixelShadow(p.x + 2, p.y + 16, p.radius * 1.05, 8, 0.48);
    }
    // Pickup shadows
    for (let i = 0; i < arena.pickups.length; i += 1) {
      const pk = arena.pickups[i];
      if (!pk) continue;
      drawPixelShadow(pk.x, pk.y + 11, 8, 3, 0.42);
    }
    // Enemy shadows
    for (let i = 0; i < arena.enemies.length; i += 1) {
      const e = arena.enemies[i];
      if (!e) continue;
      drawPixelShadow(e.x, e.y + e.radius * 0.72, e.radius * 0.9, e.isBoss ? 10 : 5, 0.48);
    }
    // Player shadow
    const pl = arena.player;
    drawPixelShadow(pl.x, pl.y + 16, 16, 5, 0.5);
  }

  private drawPillars(pillars: Pillar[], time: number): void {
    const g = this.pillarGfx;
    g.clear();

    const poolLen = this.pillarSprites.length;
    for (let i = 0; i < poolLen; i += 1) {
      const sp = this.pillarSprites[i];
      if (!sp) continue;
      const p = i < pillars.length ? pillars[i] : undefined;
      if (!p) {
        sp.visible = false;
        continue;
      }

      const r = p.radius;
      const kind = p.kind ?? "obsidian";
      const flash = clamp((p.hitFlash ?? 0) * 7.2, 0, 1);
      const maxHp = p.maxHp ?? 0;
      const hp = p.hp ?? maxHp;
      const hpRatio = maxHp > 0 ? clamp(hp / maxHp, 0, 1) : 1;

      let key = "pillar_obsidian";
      if (kind === "crystal") {
        key =
          hpRatio > 0.66
            ? "pillar_crystal_0"
            : hpRatio > 0.33
              ? "pillar_crystal_1"
              : "pillar_crystal_2";
      } else if (kind === "heat_vent") {
        key = Math.floor(time * 6 + i) % 2 === 0 ? "pillar_vent_0" : "pillar_vent_1";
      }

      const tex = this.hasAtlas ? this.getAtlasTex(key) : null;
      if (tex) {
        sp.texture = tex;
        sp.scale.set(2);
        sp.position.set(Math.round(p.x), Math.round(p.y - 4));
        if (flash > 0.05) {
          sp.tint = PALETTE.white;
          sp.blendMode = this.reduceFlashes ? "normal" : "add";
          // Crisp cream hit-flash highlight edge
          g.rect(Math.round(p.x - 16), Math.round(p.y - 26), 32, 4).fill({
            color: PALETTE.white,
            alpha: 0.72,
          });
        } else {
          sp.tint = 0xffffff;
          sp.blendMode = "normal";
        }
        sp.visible = true;
      } else {
        sp.visible = false;
        // Clean pixel fallback when atlas fails to load
        const baseCol =
          kind === "crystal"
            ? PALETTE.cyanDeep
            : kind === "heat_vent"
              ? PALETTE.crimsonDeep
              : PALETTE.obsidianLight;
        const rimCol =
          kind === "crystal"
            ? PALETTE.cyanBright
            : kind === "heat_vent"
              ? PALETTE.amberCore
              : PALETTE.borderOuter;
        const rx = Math.round(p.x - r);
        const ry = Math.round(p.y - r);
        const sz = Math.round(r * 2);
        g.rect(rx - 2, ry - 2, sz + 4, sz + 4).fill({ color: PALETTE.obsidianDeep });
        g.rect(rx, ry, sz, sz).fill({ color: flash > 0.1 ? PALETTE.white : baseCol });
        g.rect(rx, ry, sz, 4).fill({ color: rimCol });
      }

      // Crisp 1px-ink-bordered pixel HP bar
      if (maxHp > 0 && (kind === "heat_vent" || hp < maxHp)) {
        const bw = Math.max(36, Math.round(r * 1.65));
        const bh = 5;
        const bx = Math.round(p.x - bw * 0.5);
        const by = Math.round(p.y + r + 8);
        const barAlpha = kind === "heat_vent" && hp >= maxHp ? 0.7 : 0.96;
        g.rect(bx - 1, by - 1, bw + 2, bh + 2).fill({
          color: PALETTE.obsidianDeep,
          alpha: barAlpha,
        });
        g.rect(bx, by, bw, bh).fill({ color: PALETTE.obsidianSurface, alpha: barAlpha });
        if (hpRatio > 0) {
          const fillW = Math.max(1, Math.round(bw * hpRatio));
          g.rect(bx, by, fillW, bh).fill({
            color: kind === "heat_vent" ? PIXEL_FIRE : PALETTE.cyanBright,
            alpha: barAlpha,
          });
          g.rect(bx, by, fillW, 1).fill({ color: PALETTE.white, alpha: 0.4 * barAlpha });
        }
      }
    }
  }

  private drawPickups(pickups: Pickup[], time: number): void {
    const g = this.pickupGfx;
    g.clear();

    const poolLen = this.pickupSprites.length;
    for (let i = 0; i < poolLen; i += 1) {
      const sp = this.pickupSprites[i];
      if (!sp) continue;
      const pk = i < pickups.length ? pickups[i] : undefined;
      if (!pk) {
        sp.visible = false;
        continue;
      }

      const bob = Math.round(Math.sin(time * 5 + i * 1.7) * 3);
      const px = Math.round(pk.x);
      const py = Math.round(pk.y + bob);
      const key =
        pk.kind === "gold_coin"
          ? "pickup_gold"
          : pk.kind === "repair_mote"
            ? "pickup_heal"
            : "pickup_flux";
      const tex = this.hasAtlas ? this.getAtlasTex(key) : null;
      if (tex) {
        sp.texture = tex;
        sp.scale.set(2);
        sp.position.set(px, py);
        sp.visible = true;
      } else {
        sp.visible = false;
        const col =
          pk.kind === "gold_coin"
            ? PALETTE.gold
            : pk.kind === "repair_mote"
              ? PALETTE.emeraldBright
              : PALETTE.cyanBright;
        g.rect(px - 7, py - 7, 14, 14).fill({ color: PALETTE.obsidianDeep });
        g.rect(px - 5, py - 5, 10, 10).fill({ color: col });
        g.rect(px - 2, py - 2, 4, 4).fill({ color: PALETTE.white });
      }
    }
  }

  private drawEnemies(arena: ArenaState, time: number): void {
    const g = this.enemyGfx;
    const hpG = this.enemyHpGfx;
    g.clear();
    hpG.clear();

    const enemies = arena.enemies;
    const poolLen = this.enemySprites.length;
    for (let i = 0; i < poolLen; i += 1) {
      const sp = this.enemySprites[i];
      if (!sp) continue;
      const enemy = i < enemies.length ? enemies[i] : undefined;
      if (!enemy) {
        sp.visible = false;
        continue;
      }

      const animHz = enemy.aiState === "telegraph" ? 10 : 5;
      const frame = Math.floor(time * animHz + enemy.moveSeed * 10) % 2;
      const tex = this.hasAtlas ? this.getAtlasTex(`enemy_${enemy.archetypeId}_${frame}`) : null;

      if (tex) {
        const facingX = Math.cos(enemy.facingAngle) < -0.001 ? -1 : 1;
        const baseScale = 2;
        const hitPop = enemy.hitFlash > 0.04 ? 0.16 : 0;
        sp.texture = tex;
        sp.position.set(Math.round(enemy.x), Math.round(enemy.y));
        sp.scale.set(facingX * (baseScale + hitPop), baseScale - hitPop * 0.5);

        if (enemy.hitFlash > 0.02) {
          sp.tint = PALETTE.white;
          sp.blendMode = this.reduceFlashes ? "normal" : "add";
        } else if (
          enemy.aiState === "telegraph" &&
          !this.reduceFlashes &&
          Math.floor(time * 16) % 2 === 0
        ) {
          sp.tint = PALETTE.crimsonBright;
          sp.blendMode = "normal";
        } else {
          sp.tint = 0xffffff;
          sp.blendMode = "normal";
        }
        sp.visible = true;
        drawEnemySpriteOverlay(g, hpG, enemy, time);
      } else {
        sp.visible = false;
        drawEnemyEntity(g, hpG, enemy, time);
      }
    }

    // Fallback draw if enemy count exceeds sprite pool capacity
    for (let i = poolLen; i < enemies.length; i += 1) {
      const enemy = enemies[i];
      if (!enemy) continue;
      drawEnemyEntity(g, hpG, enemy, time);
    }
  }

  private drawPlayer(
    arena: ArenaState,
    dt: number,
    aimWorldX: number,
    aimWorldY: number,
    selectedSlot: number | null,
    time: number,
    aspect: AspectId,
  ): void {
    const g = this.playerGfx;
    const og = this.playerOverGfx;
    g.clear();
    og.clear();

    const pl = arena.player;
    const angle = Math.atan2(aimWorldY - pl.y, aimWorldX - pl.x);
    const px = Math.round(pl.x);
    const py = Math.round(pl.y);

    // Determine horizontal aim facing without jittering at exact vertical aim
    const aimDx = aimWorldX - pl.x;
    if (aimDx < -2) {
      this.lastPlayerFacing = -1;
    } else if (aimDx > 2) {
      this.lastPlayerFacing = 1;
    }
    const facing = this.lastPlayerFacing;

    // Choose pixel sprite frame (dash / walk 0-1 / idle 0-1)
    const speed = Math.hypot(pl.vx, pl.vy);
    let key: string;
    if (pl.dashTimer > 0) {
      key = `player_${aspect}_dash`;
    } else {
      const frame = Math.floor(time * (speed > 12 ? 10 : 2.5)) % 2;
      key = `player_${aspect}_${frame}`;
    }
    const playerTex = this.hasAtlas
      ? (this.getAtlasTex(key) ?? this.getAtlasTex("player_chronomancer_0"))
      : null;

    // Spawn sprite dash afterimages while dashing
    if (pl.dashTimer > 0) {
      this.afterimageSpawnAccum += dt;
      if (this.afterimageSpawnAccum >= 0.025) {
        this.afterimageSpawnAccum = 0;
        this.spawnAfterimage(pl.x, pl.y, angle, PALETTE.cyanBright, facing, playerTex);
      }
    } else {
      this.afterimageSpawnAccum = 0.03;
    }

    // Subtle graze-zone pixel dot ring when slow-mo is active
    const slowBlend = clamp(1 - (this.smoothTimeScale - TIME_SCALE_SLOW) / 0.95, 0, 1);
    if (slowBlend > 0.2) {
      const gr = pl.radius + 36;
      const dots = 16;
      for (let i = 0; i < dots; i += 1) {
        const a = time * 0.4 + (i / dots) * Math.PI * 2;
        const dx = Math.round(px + Math.cos(a) * gr);
        const dy = Math.round(py + Math.sin(a) * gr);
        g.rect(dx - 1, dy - 1, 2, 2).fill({ color: PALETTE.cyanCore, alpha: slowBlend * 0.45 });
      }
    }

    // Combo pixel aura brackets
    if (pl.comboCount > 1) {
      const br = Math.round(pl.radius + 10 + Math.min(8, pl.comboCount));
      const col = pl.comboCount >= 5 ? PALETTE.amberCore : PALETTE.cyanCore;
      g.rect(px - br, py - br, 6, 2).fill({ color: col, alpha: 0.72 });
      g.rect(px - br, py - br, 2, 6).fill({ color: col, alpha: 0.72 });
      g.rect(px + br - 6, py + br - 2, 6, 2).fill({ color: col, alpha: 0.72 });
      g.rect(px + br - 2, py + br - 6, 2, 6).fill({ color: col, alpha: 0.72 });
    }

    // Crisp dashed pixel aim line in slow-mo (< 0.45) or when holding a selected card
    const slotColor =
      selectedSlot !== null
        ? (SLOT_COLORS[selectedSlot % SLOT_COLORS.length] ?? PALETTE.cyanBright)
        : PALETTE.cyanBright;
    if (selectedSlot !== null || arena.timeScale < 0.45 || slowBlend > 0.45) {
      const dist = Math.hypot(aimWorldX - pl.x, aimWorldY - pl.y);
      if (dist > pl.radius + 14) {
        const startDist = pl.radius + 16;
        const beamLen = Math.min(dist - 12, selectedSlot !== null ? 420 : 340);
        const ux = Math.cos(angle);
        const uy = Math.sin(angle);
        const beamAlpha = selectedSlot !== null ? 0.85 : Math.max(0.5, slowBlend * 0.7);
        const step = 18;
        const march = (time * 36) % step;
        for (let d = startDist; d < beamLen; d += step) {
          const distNow = d + march * 0.5;
          if (distNow >= beamLen) break;
          const sx = Math.round(pl.x + ux * distNow);
          const sy = Math.round(pl.y + uy * distNow);
          const sz = selectedSlot !== null ? 4 : 3;
          const fade = 1 - ((distNow - startDist) / Math.max(1, beamLen - startDist)) * 0.4;
          g.rect(sx - 2, sy - 2, sz + 2, sz + 2).fill({
            color: PALETTE.obsidianDeep,
            alpha: beamAlpha * fade * 0.8,
          });
          g.rect(sx - 1, sy - 1, sz, sz).fill({
            color: selectedSlot !== null ? PALETTE.white : slotColor,
            alpha: beamAlpha * fade,
          });
        }
      }
    }

    // Player pixel sprite (2x = 48x48) with squash/stretch, flip, and hit-blink
    const blinkSkip = pl.invulnTimer > 0 && Math.floor(time * 24) % 2 === 0;
    const bodyAlpha = blinkSkip ? 0.45 : 1;

    if (this.playerSprite && playerTex) {
      this.playerSprite.texture = playerTex;
      this.playerSprite.position.set(px, py);
      this.playerSprite.scale.set(facing * 2 * this.playerScaleX, 2 * this.playerScaleY);
      this.playerSprite.alpha = bodyAlpha;
      this.playerSprite.tint = pl.invulnTimer > 0 && blinkSkip ? PALETTE.crimsonBright : 0xffffff;
      this.playerSprite.visible = true;
    } else {
      if (this.playerSprite) this.playerSprite.visible = false;
      // Vector fallback when atlas fails to load
      const r = pl.radius;
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      const sx = this.playerScaleX;
      const sy = this.playerScaleY;
      const p0x = pl.x + r * 1.24 * sx * c;
      const p0y = pl.y + r * 1.24 * sx * s;
      const p1lx = PLAYER_WING_COS * r * 0.98 * sx;
      const p1ly = PLAYER_WING_SIN * r * 0.98 * sy;
      g.poly(
        [
          p0x,
          p0y,
          pl.x + p1lx * c - p1ly * s,
          pl.y + p1lx * s + p1ly * c,
          pl.x - r * 0.58 * sx * c,
          pl.y - r * 0.58 * sx * s,
          pl.x + p1lx * c + p1ly * s,
          pl.y + p1lx * s - p1ly * c,
        ],
        true,
      )
        .fill({ color: PALETTE.obsidianLight, alpha: 0.96 * bodyAlpha })
        .stroke({ color: PALETTE.cyanBright, width: 2.4, alpha: bodyAlpha });
      drawDiamond(g, pl.x, pl.y, r * 0.68 * ((sx + sy) * 0.5), angle);
      g.fill({ color: PALETTE.cyanCore, alpha: 0.94 * bodyAlpha });
    }

    // Orbiting tiny square pixel Flux dots (drawn over sprite)
    const shardCount = Math.min(6, Math.max(0, Math.floor(pl.flux / 20)));
    for (let i = 0; i < shardCount; i += 1) {
      const orbitA = time * 2.1 + (i / Math.max(1, shardCount)) * Math.PI * 2;
      const sx = Math.round(pl.x + Math.cos(orbitA) * (pl.radius + 17));
      const sy = Math.round(pl.y + Math.sin(orbitA) * (pl.radius + 17));
      og.rect(sx - 3, sy - 3, 6, 6).fill({ color: PALETTE.obsidianDeep });
      og.rect(sx - 2, sy - 2, 4, 4).fill({ color: PALETTE.cyanCore });
      og.rect(sx - 2, sy - 2, 2, 2).fill({ color: PALETTE.cyanBright });
    }

    // Crisp pixel Aegis hex ring when aegis > 0
    if (pl.aegis > 0) {
      const aegisAlpha = Math.floor(time * 5) % 2 === 0 ? 0.92 : 0.68;
      const hexPts = drawHex(px, py, pl.radius + 13, -time * 0.6);
      og.poly(hexPts, true).stroke({ color: PALETTE.obsidianDeep, width: 5, alpha: 0.72 });
      og.poly(hexPts, true).stroke({ color: PALETTE.emeraldCore, width: 3, alpha: aegisAlpha });
      og.poly(hexPts, true).stroke({ color: PALETTE.emeraldBright, width: 1.5, alpha: aegisAlpha });
    }
  }

  private drawProjectiles(projectiles: Projectile[]): void {
    const g = this.projGfx;
    g.clear();

    const poolLen = this.projSprites.length;
    for (let i = 0; i < poolLen; i += 1) {
      const sp = this.projSprites[i];
      if (!sp) continue;
      const p = i < projectiles.length ? projectiles[i] : undefined;
      if (!p) {
        sp.visible = false;
        continue;
      }

      const speed = Math.hypot(p.vx, p.vy);
      const dx = speed > 0.01 ? p.vx / speed : 1;
      const dy = speed > 0.01 ? p.vy / speed : 0;
      const ang = Math.atan2(dy, dx);
      const col = this.resolveColor(
        p.color,
        p.fromPlayer ? PALETTE.cyanBright : PALETTE.crimsonCore,
      );

      let key: string;
      if (p.fromPlayer) {
        key = `proj_${p.element}`;
      } else {
        key = p.radius >= 8 ? "proj_enemy_heavy" : "proj_enemy";
      }
      const tex = this.hasAtlas ? this.getAtlasTex(key) : null;

      // Crisp pixel wake lines behind fast player shots & enemy shots
      if (p.fromPlayer) {
        const wakeSteps = p.isCrit ? 5 : 4;
        for (let k = 1; k <= wakeSteps; k += 1) {
          const dist = k * 6;
          const tx = Math.round(p.x - dx * dist);
          const ty = Math.round(p.y - dy * dist);
          const sz = k <= 2 ? 4 : 2;
          g.rect(tx - sz * 0.5, ty - sz * 0.5, sz, sz).fill({
            color: k === 1 ? PALETTE.white : col,
            alpha: 1 - k * 0.17,
          });
        }
      } else {
        const tx = Math.round(p.x - dx * 10);
        const ty = Math.round(p.y - dy * 10);
        g.rect(tx - 2, ty - 2, 4, 4).fill({ color: col, alpha: 0.65 });
      }

      if (tex) {
        sp.texture = tex;
        sp.position.set(Math.round(p.x), Math.round(p.y));
        sp.rotation = ang;
        sp.scale.set(p.fromPlayer && p.isCrit ? 2.4 : 2);
        sp.tint = p.fromPlayer && p.isCrit ? PALETTE.amberBright : 0xffffff;
        sp.visible = true;
      } else {
        sp.visible = false;
        const rx = Math.round(p.x);
        const ry = Math.round(p.y);
        const half = Math.max(4, Math.round(p.radius));
        g.rect(rx - half - 1, ry - half - 1, half * 2 + 2, half * 2 + 2).fill({
          color: PALETTE.obsidianDeep,
        });
        g.rect(rx - half, ry - half, half * 2, half * 2).fill({
          color: p.fromPlayer && p.isCrit ? PALETTE.amberBright : col,
        });
        g.rect(rx - 2, ry - 2, 4, 4).fill({ color: PALETTE.white });
      }
    }
  }

  private updateAndDrawVfx(dt: number, timeScale: number): void {
    const g = this.vfxGfx;
    g.clear();

    // Sprite dash afterimages (fallback to pixel silhouette rect if atlas missing)
    for (let i = 0; i < this.afterimages.length; i += 1) {
      const a = this.afterimages[i];
      const sp = this.afterimageSprites[i];
      if (!a || !a.active) {
        if (sp) sp.visible = false;
        continue;
      }
      a.life -= dt;
      if (a.life <= 0) {
        a.active = false;
        a.tex = null;
        if (sp) sp.visible = false;
        continue;
      }
      const k = a.life / a.maxLife;
      if (sp && a.tex) {
        sp.texture = a.tex;
        sp.position.set(Math.round(a.x), Math.round(a.y));
        sp.scale.set(a.facing * 2, 2);
        sp.tint = a.color;
        sp.alpha = 0.45 * k;
        sp.visible = true;
      } else {
        if (sp) sp.visible = false;
        const ax = Math.round(a.x);
        const ay = Math.round(a.y);
        g.rect(ax - 10, ay - 14, 20, 28).fill({ color: a.color, alpha: 0.36 * k });
      }
    }

    // Shockwave rings (pixel-crisp strokes)
    for (let i = 0; i < this.shockwaves.length; i += 1) {
      const sw = this.shockwaves[i];
      if (!sw || !sw.active) continue;
      sw.life -= dt;
      if (sw.life <= 0) {
        sw.active = false;
        continue;
      }
      sw.rotation += sw.spin * dt;
      const t = 1 - sw.life / sw.maxLife;
      const eased = 1 - (1 - t) * (1 - t) * (1 - t);
      const r = Math.max(4, Math.round(sw.maxRadius * eased));
      const strokeStyle = {
        color: sw.color,
        width: Math.max(2, Math.round(sw.width * (1 - t))),
        alpha: (1 - t) * 0.85,
      };
      if (sw.sides === 6) {
        g.poly(drawHex(Math.round(sw.x), Math.round(sw.y), r, sw.rotation), true).stroke(
          strokeStyle,
        );
      } else {
        g.circle(Math.round(sw.x), Math.round(sw.y), r).stroke(strokeStyle);
      }
    }

    // Graze lightning arcs
    for (let i = 0; i < this.arcs.length; i += 1) {
      const arc = this.arcs[i];
      if (!arc || !arc.active) continue;
      arc.life -= dt;
      if (arc.life <= 0) {
        arc.active = false;
        continue;
      }
      const k = arc.life / arc.maxLife;
      const mx = Math.round((arc.x1 + arc.x2) * 0.5 + Math.sin(arc.seed + k * 20) * 14);
      const my = Math.round((arc.y1 + arc.y2) * 0.5 + Math.cos(arc.seed + k * 20) * 14);
      g.moveTo(Math.round(arc.x1), Math.round(arc.y1))
        .lineTo(mx, my)
        .lineTo(Math.round(arc.x2), Math.round(arc.y2))
        .stroke({ color: arc.color, width: Math.max(2, Math.round(3 * k)), alpha: 0.92 * k });
    }

    // Chunky crisp pixel square particles (no soft circles)
    const pDt = dt * lerp(0.45, 1.0, timeScale);
    for (let i = 0; i < this.particles.length; i += 1) {
      const p = this.particles[i];
      if (!p || !p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      p.x += p.vx * pDt;
      p.y += p.vy * pDt;
      p.vx *= 0.92;
      p.vy *= 0.92;
      const k = p.life / p.maxLife;
      const sz = Math.max(2, Math.round((p.size * (0.4 + 0.6 * k)) / 2) * 2);
      const px = Math.round(p.x - sz * 0.5);
      const py = Math.round(p.y - sz * 0.5);
      const alpha = k > 0.3 ? 0.95 : 0.6;
      if (p.shape === "spark") {
        // Chunky pixel spark core with Cream hot dot
        g.rect(px - 1, py - 1, sz + 2, sz + 2).fill({ color: PALETTE.obsidianDeep, alpha });
        g.rect(px, py, sz, sz).fill({ color: p.color, alpha });
        if (sz >= 4) {
          g.rect(px + 1, py + 1, 2, 2).fill({ color: PALETTE.white, alpha });
        }
      } else {
        g.rect(px, py, sz, sz).fill({ color: p.color, alpha });
        if (sz >= 6) {
          g.rect(px, py, 2, 2).fill({ color: PALETTE.white, alpha: alpha * 0.8 });
        }
      }
    }
  }

  private updateCalloutQueue(dt: number): void {
    for (let i = this.calloutQueue.length - 1; i >= 0; i -= 1) {
      const q = this.calloutQueue[i];
      if (!q) continue;
      q.delay -= dt;
      if (q.delay <= 0) {
        this.spawnFloatingText(q.x, q.y, q.text, q.color, q.size, q.maxLife, q.vy);
        this.calloutQueue.splice(i, 1);
      }
    }
  }

  private updateFloatingTexts(dt: number): void {
    for (let i = 0; i < this.floatingTexts.length; i += 1) {
      const ft = this.floatingTexts[i];
      if (!ft || !ft.active) continue;
      ft.life -= dt;
      if (ft.life <= 0) {
        ft.active = false;
        ft.node.visible = false;
        continue;
      }
      const progress = 1 - ft.life / ft.maxLife;
      ft.y += ft.vy * dt * (1 - progress * 0.55);
      ft.node.position.set(Math.round(ft.x), Math.round(ft.y));
      // Ease-out pop scale overshoot
      const pop =
        progress < 0.16 ? lerp(1.32, 1.0, progress / 0.16) : 1.0 - (progress - 0.16) * 0.16;
      ft.node.scale.set(ft.baseScale * pop);
      ft.node.alpha = progress > 0.65 ? (1 - progress) / 0.35 : 1;
    }
  }

  private drawOverlay(
    dt: number,
    time: number,
    inCombat: boolean,
    _arena: ArenaState | null,
    aimWorldX: number,
    aimWorldY: number,
    selectedSlot: number | null,
  ): void {
    const g = this.overlayGfx;
    const rg = this.reticleGfx;
    g.clear();
    rg.clear();

    const w = this.viewWidth;
    const h = this.viewHeight;
    const slowBlend = inCombat
      ? clamp(1 - (this.smoothTimeScale - TIME_SCALE_SLOW) / 0.95, 0, 1)
      : 0;

    // Stepped pixel time-dilation edge frame
    if (inCombat) {
      const edgeColor =
        this.snapPulseAmber > 0.05
          ? lerpColor(PALETTE.cyanCore, PALETTE.amberBright, clamp(this.snapPulseAmber, 0, 1))
          : PALETTE.cyanCore;
      const edgeAlpha = slowBlend * 0.16 + this.snapPulseAmber * 0.24 + this.snapPulseCyan * 0.18;

      if (edgeAlpha > 0.01) {
        const bands = 6;
        const maxDepth = Math.min(w, h) * 0.12;
        for (let b = 0; b < bands; b += 1) {
          const t0 = b / bands;
          const t1 = (b + 1) / bands;
          const falloff = (1 - t0) * (1 - t0);
          const bandAlpha = edgeAlpha * falloff * 0.2;
          const d0 = Math.round(maxDepth * t0);
          const thick = Math.max(2, Math.round(maxDepth * (t1 - t0)) + 1);

          g.rect(0, d0, w, thick).fill({ color: edgeColor, alpha: bandAlpha });
          g.rect(0, h - d0 - thick, w, thick).fill({ color: edgeColor, alpha: bandAlpha });
          g.rect(d0, 0, thick, h).fill({ color: edgeColor, alpha: bandAlpha * 0.9 });
          g.rect(w - d0 - thick, 0, thick, h).fill({ color: edgeColor, alpha: bandAlpha * 0.9 });
        }
        g.rect(1, 1, w - 2, h - 2).stroke({
          color: edgeColor,
          width: 2,
          alpha: Math.min(0.55, edgeAlpha * 1.9),
        });
      }
    }

    // Suspended square pixel dust motes (slow & crystalline in 0.05 slow-mo)
    const moteSpeed = inCombat ? lerp(0.16, 1.15, this.smoothTimeScale) : 0.4;
    for (let i = 0; i < this.dustMotes.length; i += 1) {
      const m = this.dustMotes[i];
      if (!m) continue;
      m.xNorm = (m.xNorm + m.vx * dt * moteSpeed + 1) % 1;
      m.yNorm = (m.yNorm + m.vy * dt * moteSpeed + 1) % 1;
      const twinkle = Math.floor(time * 2.5 + m.phase) % 2 === 0 ? 1 : 0.48;
      const baseAlpha = inCombat ? lerp(0.3, 0.1, this.smoothTimeScale) : 0.22;
      const sz = Math.max(2, Math.round(m.radius));
      g.rect(Math.round(m.xNorm * w), Math.round(m.yNorm * h), sz, sz).fill({
        color: m.isAmber ? PALETTE.amberBright : PALETTE.cyanBright,
        alpha: baseAlpha * twinkle,
      });
    }

    // Radiating kinetic speed streaks on time snap
    const cx = w * 0.5;
    const cy = h * 0.5;
    const maxR = Math.hypot(cx, cy);
    for (let i = 0; i < this.streaks.length; i += 1) {
      const st = this.streaks[i];
      if (!st || !st.active) continue;
      st.life -= dt;
      if (st.life <= 0) {
        st.active = false;
        continue;
      }
      const k = st.life / st.maxLife;
      const r0 = maxR * (st.innerR + (1 - k) * 0.16);
      const r1 = r0 + maxR * st.length;
      g.moveTo(cx + Math.cos(st.angle) * r0, cy + Math.sin(st.angle) * r0)
        .lineTo(cx + Math.cos(st.angle) * r1, cy + Math.sin(st.angle) * r1)
        .stroke({ color: st.color, width: Math.max(2, Math.round(3 * k)), alpha: 0.58 * k });
    }

    // Subtle peak flash accent (hit-stop / player hurt / boss phase)
    if (this.flashAlpha > 0.005) {
      g.rect(0, 0, w, h).fill({ color: this.flashColor, alpha: this.flashAlpha });
    }

    // Crisp un-shaken pixel crosshair aim reticle in combat
    if (inCombat) {
      const rx = Math.round(this.fitOffsetX + aimWorldX * this.fitScale);
      const ry = Math.round(this.fitOffsetY + aimWorldY * this.fitScale);
      const col =
        selectedSlot !== null
          ? (SLOT_COLORS[selectedSlot % SLOT_COLORS.length] ?? PALETTE.cyanBright)
          : slowBlend > 0.5
            ? PALETTE.cyanBright
            : PALETTE.amberBright;
      const gap = selectedSlot !== null ? 7 : 5;
      const arm = selectedSlot !== null ? 8 : 6;

      // Optional pulsing pixel corner brackets in slow-mo or card aim mode
      if (slowBlend > 0.35 || selectedSlot !== null) {
        const b = gap + arm + 3 + (Math.floor(time * 4) % 2) * 2;
        rg.rect(rx - b, ry - b, 5, 2).fill({ color: col, alpha: 0.72 });
        rg.rect(rx - b, ry - b, 2, 5).fill({ color: col, alpha: 0.72 });
        rg.rect(rx + b - 5, ry - b, 5, 2).fill({ color: col, alpha: 0.72 });
        rg.rect(rx + b - 2, ry - b, 2, 5).fill({ color: col, alpha: 0.72 });
        rg.rect(rx - b, ry + b - 2, 5, 2).fill({ color: col, alpha: 0.72 });
        rg.rect(rx - b, ry + b - 5, 2, 5).fill({ color: col, alpha: 0.72 });
        rg.rect(rx + b - 5, ry + b - 2, 5, 2).fill({ color: col, alpha: 0.72 });
        rg.rect(rx + b - 2, ry + b - 5, 2, 5).fill({ color: col, alpha: 0.72 });
      }

      // Ink-backed chunky cardinal pixel ticks
      const drawTick = (tx: number, ty: number, tw: number, th: number): void => {
        rg.rect(tx - 1, ty - 1, tw + 2, th + 2).fill({ color: PALETTE.obsidianDeep });
        rg.rect(tx, ty, tw, th).fill({ color: col });
      };
      drawTick(rx - gap - arm, ry - 1, arm, 2);
      drawTick(rx + gap, ry - 1, arm, 2);
      drawTick(rx - 1, ry - gap - arm, 2, arm);
      drawTick(rx - 1, ry + gap, 2, arm);

      // Ink-framed Cream center pixel dot
      rg.rect(rx - 3, ry - 3, 6, 6).fill({ color: PALETTE.obsidianDeep });
      rg.rect(rx - 2, ry - 2, 4, 4).fill({ color: PALETTE.white });
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.calloutQueue.length = 0;
    this.frameSampleIdx = 0;
    this.frameSampleCount = 0;
    this.lastRenderPerfNow = 0;
    this.hexColorCache.clear();
    this.worldRoot.filters = null;
    this.postFxActive = false;
    this.lastArenaRef = null;
    this.lastArenaElapsed = -1;

    if (this.postFilter) {
      try {
        this.postFilter.destroy();
      } catch {
        // Ignore teardown errors during HMR or headless shutdown
      }
      this.postFilter = null;
    }

    if (this.app) {
      try {
        // Leave Assets-managed atlas textures intact while destroying all display nodes cleanly
        this.app.destroy(
          { removeView: true, releaseGlobalResources: true },
          { children: true, texture: false, textureSource: false },
        );
      } catch {
        // Ignore teardown errors during HMR or headless shutdown
      }
      this.app = null;
    }

    this.atlasTextures = {};
    this.hasAtlas = false;
    this.arenaTileSprites.length = 0;
    this.decalSprites.length = 0;
    this.decalCursor = 0;
    this.pillarSprites.length = 0;
    this.pickupSprites.length = 0;
    this.enemySprites.length = 0;
    this.projSprites.length = 0;
    this.afterimageSprites.length = 0;
    this.titleTileSprites.length = 0;
    this.titleEmbers.length = 0;
    this.titleTorchLeft = null;
    this.titleTorchRight = null;
    this.titlePilotSprite = null;
    this.playerSprite = null;
    this.floatingTexts.length = 0;
  }
}
