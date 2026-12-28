import { Application, Container, Graphics, Rectangle, Sprite, Text, Texture } from "pixi.js";
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  type ArenaState,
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
import { drawEnemyEntity } from "./enemyDraw";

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
const VENT_GRATE_OFFSETS: readonly number[] = [-0.32, 0, 0.32];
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

function createRadialGlowTexture(
  rgb: string,
  stops: readonly (readonly [number, number])[],
  size = 256,
): Texture {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const half = size * 0.5;
    const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
    for (let i = 0; i < stops.length; i += 1) {
      const stop = stops[i];
      if (!stop) continue;
      grad.addColorStop(stop[0], `rgba(${rgb}, ${stop[1]})`);
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  return Texture.from(canvas);
}

export class PixiRenderer {
  private app: Application | null = null;
  private backend = "none";
  private destroyed = false;

  // Container hierarchy
  private bgLayer = new Container();
  private worldRoot = new Container();
  private arenaLayer = new Container();
  private telegraphLayer = new Container();
  private shadowLayer = new Container();
  private entityLayer = new Container();
  private vfxLayer = new Container();
  private floatingTextLayer = new Container();
  private hudOverlayLayer = new Container();

  // Reusable Graphics nodes
  private bgGfx = new Graphics();
  private arenaStaticGfx = new Graphics();
  private arenaAnimGfx = new Graphics();
  private arenaCornerMask = new Graphics();
  private arenaCornerGlowLayer = new Container();
  private telegraphGfx = new Graphics();
  private shadowGfx = new Graphics();
  private pillarGfx = new Graphics();
  private pickupGfx = new Graphics();
  private enemyGfx = new Graphics();
  private enemyHpGfx = new Graphics();
  private playerGfx = new Graphics();
  private projGfx = new Graphics();
  private vfxGfx = new Graphics();
  private overlayGfx = new Graphics();
  private reticleGfx = new Graphics();

  // Smooth cached radial gradient textures & sprites (destroyed cleanly on teardown)
  private glowTexSlate: Texture | null = null;
  private glowTexCyan: Texture | null = null;
  private glowTexAmber: Texture | null = null;
  private glowTexViolet: Texture | null = null;
  private bgGlowCenter: Sprite | null = null;
  private bgGlowCyan: Sprite | null = null;
  private bgGlowAmber: Sprite | null = null;
  private titleHaloCyan: Sprite | null = null;
  private titleHaloAmber: Sprite | null = null;
  private cornerSprites: Sprite[] = [];

  // Cached static arena state
  private arenaStaticAct = -1;
  private arenaStaticIsTutorial = false;
  private arenaStaticBuilt = false;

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
  private arcs: LightningArc[] = [];
  private streaks: SpeedStreak[] = [];
  private floatingTexts: FloatingTextItem[] = [];
  private calloutQueue: QueuedCallout[] = [];
  private ambientShards: AmbientShard[] = [];
  private dustMotes: DustMote[] = [];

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
    for (let i = 0; i < 28; i += 1) {
      const isAmber = i % 3 === 0;
      this.ambientShards.push({
        xNorm: this.nextRand(),
        yNorm: this.nextRand(),
        size: 6 + this.nextRand() * 20,
        speedX: (this.nextRand() - 0.5) * 0.018,
        speedY: -0.008 - this.nextRand() * 0.014,
        angle: this.nextRand() * Math.PI * 2,
        spin: (this.nextRand() - 0.5) * 0.6,
        depth: 0.35 + this.nextRand() * 0.65,
        color: isAmber
          ? PALETTE.amberCore
          : i % 2 === 0
            ? PALETTE.cyanCore
            : PALETTE.borderGlowCyan,
        alpha: 0.08 + this.nextRand() * 0.14,
      });
    }
    for (let i = 0; i < 42; i += 1) {
      this.dustMotes.push({
        xNorm: this.nextRand(),
        yNorm: this.nextRand(),
        vx: (this.nextRand() - 0.5) * 0.015,
        vy: -0.005 - this.nextRand() * 0.016,
        radius: 1 + this.nextRand() * 2.2,
        phase: this.nextRand() * Math.PI * 2,
        isAmber: i % 4 === 0,
      });
    }
  }

  async init(container: HTMLElement): Promise<{ backend: string }> {
    const resolution = Math.min(window.devicePixelRatio || 1, 2);
    const commonOpts = {
      antialias: true,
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

    const canvas = app.canvas;
    canvas.style.display = "block";
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    container.appendChild(canvas);

    this.buildDisplayList(app);
    this.updateViewportTransform();

    return { backend: this.backend };
  }

  private buildDisplayList(app: Application): void {
    // Build smooth offscreen Canvas2D radial-gradient textures once (zero banding!)
    const glowStops: readonly (readonly [number, number])[] = [
      [0, 0.22],
      [0.35, 0.1],
      [0.7, 0.03],
      [1, 0],
    ];
    this.glowTexSlate = createRadialGlowTexture(
      "13, 21, 38",
      [
        [0, 0.9],
        [0.5, 0.52],
        [0.82, 0.16],
        [1, 0],
      ],
      256,
    );
    this.glowTexCyan = createRadialGlowTexture("34, 211, 238", glowStops, 256);
    this.glowTexAmber = createRadialGlowTexture("245, 158, 11", glowStops, 256);
    this.glowTexViolet = createRadialGlowTexture("168, 85, 247", glowStops, 256);

    const makeGlowSprite = (tex: Texture): Sprite => {
      const s = new Sprite(tex);
      s.anchor.set(0.5);
      return s;
    };

    this.bgGlowCenter = makeGlowSprite(this.glowTexSlate);
    this.bgGlowCyan = makeGlowSprite(this.glowTexCyan);
    this.bgGlowAmber = makeGlowSprite(this.glowTexAmber);
    this.titleHaloCyan = makeGlowSprite(this.glowTexCyan);
    this.titleHaloAmber = makeGlowSprite(this.glowTexAmber);
    this.titleHaloCyan.visible = false;
    this.titleHaloAmber.visible = false;

    this.bgLayer.addChild(
      this.bgGlowCenter,
      this.bgGlowCyan,
      this.bgGlowAmber,
      this.titleHaloCyan,
      this.titleHaloAmber,
      this.bgGfx,
    );

    // Arena corner radial glow sprites clipped cleanly to the obsidian glass slab
    this.arenaCornerMask.clear();
    this.arenaCornerMask.roundRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT, 12).fill({ color: 0xffffff });
    this.arenaCornerGlowLayer.mask = this.arenaCornerMask;

    this.cornerSprites = [
      makeGlowSprite(this.glowTexCyan),
      makeGlowSprite(this.glowTexAmber),
      makeGlowSprite(this.glowTexAmber),
      makeGlowSprite(this.glowTexCyan),
    ];
    const corners: readonly (readonly [number, number])[] = [
      [0, 0],
      [ARENA_WIDTH, 0],
      [0, ARENA_HEIGHT],
      [ARENA_WIDTH, ARENA_HEIGHT],
    ];
    for (let i = 0; i < this.cornerSprites.length; i += 1) {
      const sp = this.cornerSprites[i];
      const pt = corners[i];
      if (!sp || !pt) continue;
      sp.position.set(pt[0], pt[1]);
      sp.width = 520;
      sp.height = 520;
      sp.alpha = 0.34;
      this.arenaCornerGlowLayer.addChild(sp);
    }

    this.arenaLayer.addChild(
      this.arenaStaticGfx,
      this.arenaCornerMask,
      this.arenaCornerGlowLayer,
      this.arenaAnimGfx,
    );
    this.telegraphLayer.addChild(this.telegraphGfx);
    this.shadowLayer.addChild(this.shadowGfx);
    this.entityLayer.addChild(
      this.pillarGfx,
      this.pickupGfx,
      this.enemyGfx,
      this.enemyHpGfx,
      this.playerGfx,
      this.projGfx,
    );
    this.vfxLayer.addChild(this.vfxGfx);

    // Build floating text pool lazily here once app exists
    this.floatingTexts = [];
    for (let i = 0; i < MAX_FLOATING_TEXTS; i += 1) {
      const node = new Text({
        text: "",
        style: {
          fontFamily: "'Space Grotesk', 'JetBrains Mono', system-ui, sans-serif",
          fontSize: 18,
          fontWeight: "700",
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
          break;
        }

        case "dash": {
          this.spawnAfterimage(ev.x, ev.y, Math.atan2(ev.dirY, ev.dirX), PALETTE.cyanBright);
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
    for (const a of this.afterimages) a.active = false;
    for (const arc of this.arcs) arc.active = false;
    for (const st of this.streaks) st.active = false;
    for (const ft of this.floatingTexts) {
      ft.active = false;
      ft.life = 0;
      ft.node.visible = false;
    }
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
      p.size = 2.6 + this.nextRand() * 4.2;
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

  private spawnAfterimage(x: number, y: number, angle: number, color: number): void {
    for (let i = 0; i < this.afterimages.length; i += 1) {
      const a = this.afterimages[i];
      if (!a || a.active) continue;
      a.active = true;
      a.x = x;
      a.y = y;
      a.angle = angle;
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
      ft.x = x;
      ft.y = y;
      ft.vy = vy;
      ft.life = maxLife;
      ft.maxLife = maxLife;
      ft.baseScale = fontSize / 18;
      ft.node.text = text;
      ft.node.style.fill = color;
      ft.node.alpha = 1;
      ft.node.position.set(x, y);
      ft.node.scale.set(ft.baseScale * 1.3);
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

    // Always draw lush atmospheric obsidian & prism backdrop
    this.drawBackdrop(ambientTime, dt, arena === null);

    if (!arena) {
      // Null arena: keep Title/Map razor sharp with zero post-FX filter cost
      if (this.worldRoot.filters !== null) {
        this.worldRoot.filters = null;
      }
      this.postFxActive = false;
      this.worldRoot.visible = false;
      this.reticleGfx.clear();
      this.drawTitlePrismPreview(ambientTime);
      this.drawOverlay(dt, ambientTime, false, null, 0, 0, null);
      this.app.render();
      return;
    }

    this.worldRoot.visible = true;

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
    const shakeX = shake * 12 * Math.sin(this.shakeClock * 1.7);
    const shakeY = shake * 9 * Math.sin(this.shakeClock * 2.3);
    const shakeRot = shake * 0.012 * Math.sin(this.shakeClock * 1.1);
    this.worldRoot.position.set(this.fitOffsetX + shakeX, this.fitOffsetY + shakeY);
    this.worldRoot.scale.set(this.fitScale);
    this.worldRoot.rotation = shakeRot;

    // Build/refresh cached static obsidian arena slab if act or tutorial mode changed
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
    this.drawPlayer(arena, dt, aimWorldX, aimWorldY, selectedSlot, ambientTime);
    this.drawProjectiles(arena.projectiles);
    this.updateAndDrawVfx(dt, arena.timeScale);
    this.updateCalloutQueue(dt);
    this.updateFloatingTexts(dt);

    // Screen-space reactive vignette, suspended dust motes, speed streaks, crisp reticle
    this.drawOverlay(dt, ambientTime, true, arena, aimWorldX, aimWorldY, selectedSlot);

    this.app.render();
  }

  private drawBackdrop(time: number, dt: number, isTitle: boolean): void {
    const g = this.bgGfx;
    g.clear();
    const w = this.viewWidth;
    const h = this.viewHeight;

    // Solid base cleared cleanly by app backgroundColor; position smooth radial-gradient sprites
    const cx = w * 0.5 + this.parallaxX * 26;
    const cy = h * 0.48 + this.parallaxY * 18;
    const maxDim = Math.max(w, h);

    if (this.bgGlowCenter) {
      this.bgGlowCenter.position.set(cx, cy);
      this.bgGlowCenter.width = maxDim * 1.55;
      this.bgGlowCenter.height = maxDim * 1.35;
      this.bgGlowCenter.alpha = 0.92;
    }
    if (this.bgGlowCyan) {
      this.bgGlowCyan.position.set(cx - maxDim * 0.25, cy - maxDim * 0.16);
      this.bgGlowCyan.width = maxDim * 1.05;
      this.bgGlowCyan.height = maxDim * 1.05;
      this.bgGlowCyan.alpha = isTitle ? 0.95 : 0.65;
    }
    if (this.bgGlowAmber) {
      this.bgGlowAmber.position.set(cx + maxDim * 0.27, cy + maxDim * 0.22);
      this.bgGlowAmber.width = maxDim * 1.0;
      this.bgGlowAmber.height = maxDim * 1.0;
      this.bgGlowAmber.alpha = isTitle ? 0.85 : 0.58;
    }
    if (!isTitle) {
      if (this.titleHaloCyan) this.titleHaloCyan.visible = false;
      if (this.titleHaloAmber) this.titleHaloAmber.visible = false;
    }

    // Subtle full-viewport perspective grid lines behind arena
    const spacing = 74;
    const ox = (((this.parallaxX * -18) % spacing) + spacing) % spacing;
    const oy = (((this.parallaxY * -14) % spacing) + spacing) % spacing;
    for (let x = ox - spacing; x <= w + spacing; x += spacing) {
      g.moveTo(x, 0)
        .lineTo(x, h)
        .stroke({ color: PALETTE.borderOuter, width: 1, alpha: isTitle ? 0.2 : 0.14 });
    }
    for (let y = oy - spacing; y <= h + spacing; y += spacing) {
      g.moveTo(0, y)
        .lineTo(w, y)
        .stroke({ color: PALETTE.borderOuter, width: 1, alpha: isTitle ? 0.2 : 0.14 });
    }

    // Drifting ambient crystalline shards
    const speedMult = isTitle ? 1.0 : lerp(0.18, 1.0, this.smoothTimeScale);
    for (let i = 0; i < this.ambientShards.length; i += 1) {
      const s = this.ambientShards[i];
      if (!s) continue;
      s.xNorm = (s.xNorm + s.speedX * dt * speedMult + 1) % 1;
      s.yNorm = (s.yNorm + s.speedY * dt * speedMult + 1) % 1;
      s.angle += s.spin * dt * speedMult;

      const sx = s.xNorm * w - this.parallaxX * 38 * s.depth;
      const sy = s.yNorm * h - this.parallaxY * 26 * s.depth;
      const pulse = 0.78 + 0.22 * Math.sin(time * 1.4 + i);
      drawDiamond(g, sx, sy, s.size * pulse, s.angle);
      g.fill({ color: s.color, alpha: s.alpha * (isTitle ? 1.55 : 0.55) }).stroke({
        color: s.color,
        width: isTitle ? 1.3 : 1,
        alpha: s.alpha * (isTitle ? 1.95 : 1.3),
      });
    }
  }

  private drawTitlePrismPreview(time: number): void {
    const g = this.bgGfx;
    const cx = this.viewWidth * 0.5 + this.parallaxX * 14;
    const cy = this.viewHeight * 0.5 + this.parallaxY * 10;
    const r = Math.min(this.viewWidth, this.viewHeight) * 0.31;

    // Smooth radial prism halo blooms behind the center chronoshard
    if (this.titleHaloCyan) {
      this.titleHaloCyan.visible = true;
      this.titleHaloCyan.position.set(cx, cy);
      this.titleHaloCyan.width = r * 2.9;
      this.titleHaloCyan.height = r * 2.9;
      this.titleHaloCyan.alpha = 0.65;
    }
    if (this.titleHaloAmber) {
      this.titleHaloAmber.visible = true;
      this.titleHaloAmber.position.set(cx, cy);
      this.titleHaloAmber.width = r * 2.0;
      this.titleHaloAmber.height = r * 2.0;
      this.titleHaloAmber.alpha = 0.55;
    }

    // Outer slow rotating prism arcs / hex rings
    g.poly(drawHex(cx, cy, r * 1.32, time * 0.08), true).stroke({
      color: PALETTE.cyanBright,
      width: 2.0,
      alpha: 0.42,
    });
    g.poly(drawHex(cx, cy, r * 1.08, -time * 0.12), true).stroke({
      color: PALETTE.amberBright,
      width: 1.7,
      alpha: 0.36,
    });
    g.circle(cx, cy, r * 0.92).stroke({ color: PALETTE.borderGlowCyan, width: 1.2, alpha: 0.28 });

    // Subtle segmented orbital arcs
    for (let i = 0; i < 4; i += 1) {
      const a0 = time * 0.16 + (i * Math.PI) / 2;
      g.arc(cx, cy, r * 1.2, a0, a0 + 0.62).stroke({
        color: i % 2 === 0 ? PALETTE.cyanBright : PALETTE.amberBright,
        width: 2.2,
        alpha: 0.38,
      });
    }

    // Orbiting shard nodes around the title prism
    for (let i = 0; i < 6; i += 1) {
      const a = time * 0.28 + (i / 6) * Math.PI * 2;
      const ox = cx + Math.cos(a) * r * 1.08;
      const oy = cy + Math.sin(a) * r * 1.08;
      drawDiamond(g, ox, oy, 8.5 + (i % 2) * 3.5, a);
      g.fill({ color: i % 2 === 0 ? PALETTE.cyanBright : PALETTE.amberBright, alpha: 0.85 }).stroke(
        {
          color: PALETTE.white,
          width: 1,
          alpha: 0.55,
        },
      );
    }

    // Center translucent faceted obsidian chronoshard
    const coreR = r * 0.44;
    drawDiamond(g, cx, cy, coreR, Math.PI * 0.5 + Math.sin(time * 0.7) * 0.08);
    g.fill({ color: PALETTE.obsidianSurface, alpha: 0.76 }).stroke({
      color: PALETTE.cyanBright,
      width: 2.6,
      alpha: 0.72,
    });
    drawDiamond(g, cx, cy, coreR * 0.56, Math.PI * 0.5 - time * 0.22);
    g.fill({ color: PALETTE.cyanCore, alpha: 0.24 }).stroke({
      color: PALETTE.amberBright,
      width: 1.8,
      alpha: 0.62,
    });
  }

  private rebuildStaticArena(act: number, isTutorial = false): void {
    const g = this.arenaStaticGfx;
    g.clear();

    const accent = isTutorial
      ? PALETTE.cyanBright
      : act === 2
        ? PALETTE.amberCore
        : act >= 3
          ? PALETTE.violetCore
          : PALETTE.cyanCore;
    const floorFill = isTutorial
      ? 0x07131d
      : act === 2
        ? 0x160e0b
        : act >= 3
          ? 0x0d0818
          : PALETTE.obsidianMid;

    // Soft outer drop shadow halo around the glass slab
    g.roundRect(-14, -14, ARENA_WIDTH + 28, ARENA_HEIGHT + 28, 22).fill({
      color: 0x03050a,
      alpha: 0.72,
    });
    g.roundRect(-5, -5, ARENA_WIDTH + 10, ARENA_HEIGHT + 10, 16).stroke({
      color: accent,
      width: 2,
      alpha: 0.34,
    });

    // Main arena floor
    g.roundRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT, 12)
      .fill({ color: floorFill, alpha: 0.96 })
      .stroke({ color: isTutorial ? PALETTE.cyanCore : PALETTE.borderOuter, width: 2.4 });

    // Swap smooth radial-gradient corner glow textures to match current Act
    const actGlowTex = isTutorial
      ? this.glowTexCyan
      : act === 2
        ? this.glowTexAmber
        : act >= 3
          ? this.glowTexViolet
          : this.glowTexCyan;
    const pairTex = act === 2 ? this.glowTexCyan : this.glowTexAmber;
    if (actGlowTex && pairTex) {
      const s0 = this.cornerSprites[0];
      const s1 = this.cornerSprites[1];
      const s2 = this.cornerSprites[2];
      const s3 = this.cornerSprites[3];
      if (s0) s0.texture = actGlowTex;
      if (s1) s1.texture = pairTex;
      if (s2) s2.texture = pairTex;
      if (s3) s3.texture = actGlowTex;
    }

    // Inner recessed bevel highlight
    g.roundRect(8, 8, ARENA_WIDTH - 16, ARENA_HEIGHT - 16, 8).stroke({
      color: PALETTE.white,
      width: 1,
      alpha: 0.08,
    });

    // Subtle floor grid tinted by Act theme (crisp blueprint grid in Tutorial)
    const step = isTutorial ? 50 : 55;
    const gridColor = isTutorial
      ? PALETTE.cyanCore
      : act === 2
        ? PALETTE.amberCore
        : act >= 3
          ? PALETTE.violetCore
          : PALETTE.borderOuter;
    const gridAlpha = isTutorial ? 0.16 : act === 2 ? 0.1 : act >= 3 ? 0.12 : 0.24;
    for (let x = step; x < ARENA_WIDTH; x += step) {
      g.moveTo(x, 12)
        .lineTo(x, ARENA_HEIGHT - 12)
        .stroke({ color: gridColor, width: 1, alpha: gridAlpha });
    }
    for (let y = step; y < ARENA_HEIGHT; y += step) {
      g.moveTo(12, y)
        .lineTo(ARENA_WIDTH - 12, y)
        .stroke({ color: gridColor, width: 1, alpha: gridAlpha });
    }

    // Tutorial blueprint corner calibrator brackets
    if (isTutorial) {
      const b = 34;
      const m = 22;
      const pts: [number, number, number, number][] = [
        [m, m, 1, 1],
        [ARENA_WIDTH - m, m, -1, 1],
        [m, ARENA_HEIGHT - m, 1, -1],
        [ARENA_WIDTH - m, ARENA_HEIGHT - m, -1, -1],
      ];
      for (const [bx, by, sx, sy] of pts) {
        g.moveTo(bx, by + sy * b)
          .lineTo(bx, by)
          .lineTo(bx + sx * b, by)
          .stroke({ color: PALETTE.cyanBright, width: 2.2, alpha: 0.45 });
      }
    }

    // Center geometric prism floor inlay + compass tick ring
    const cx = ARENA_WIDTH * 0.5;
    const cy = ARENA_HEIGHT * 0.5;
    g.circle(cx, cy, 180).stroke({ color: accent, width: 1.4, alpha: 0.19 });
    g.circle(cx, cy, 166).stroke({ color: accent, width: 1, alpha: 0.1 });
    g.circle(cx, cy, 90).stroke({ color: accent, width: 1.1, alpha: 0.2 });

    if (act === 2 && !isTutorial) {
      // Molten Foundry glowing conduit channels
      g.moveTo(24, cy)
        .lineTo(cx - 180, cy)
        .stroke({ color: PALETTE.amberCore, width: 3, alpha: 0.22 });
      g.moveTo(cx + 180, cy)
        .lineTo(ARENA_WIDTH - 24, cy)
        .stroke({ color: PALETTE.amberCore, width: 3, alpha: 0.22 });
      g.circle(cx, cy, 250).stroke({ color: PALETTE.amberCore, width: 1.6, alpha: 0.14 });
    } else if (act >= 3 && !isTutorial) {
      // Singularity Horizon fractured gravity rings
      g.circle(cx, cy, 260).stroke({ color: PALETTE.gold, width: 1.4, alpha: 0.16 });
      g.circle(cx, cy, 310).stroke({ color: PALETTE.violetCore, width: 1.2, alpha: 0.14 });
    }

    for (let i = 0; i < 24; i += 1) {
      const a = (i / 24) * Math.PI * 2;
      const isMajor = i % 6 === 0;
      const r0 = isMajor ? 156 : 168;
      const r1 = isMajor ? 186 : 180;
      g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0)
        .lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1)
        .stroke({
          color: isMajor ? PALETTE.amberBright : accent,
          width: isMajor ? 1.8 : 1,
          alpha: isMajor ? 0.3 : 0.16,
        });
    }
    g.poly(drawHex(cx, cy, 138, 0), true).stroke({
      color: act >= 3 && !isTutorial ? PALETTE.gold : PALETTE.amberCore,
      width: 1.2,
      alpha: 0.16,
    });
    g.moveTo(cx - 216, cy)
      .lineTo(cx + 216, cy)
      .stroke({ color: accent, width: 1, alpha: 0.11 });
    g.moveTo(cx, cy - 172)
      .lineTo(cx, cy + 172)
      .stroke({ color: accent, width: 1, alpha: 0.11 });
  }

  private drawArenaAnimatedFrame(arena: ArenaState, time: number): void {
    const g = this.arenaAnimGfx;
    g.clear();

    const slowBlend = clamp(1 - (this.smoothTimeScale - TIME_SCALE_SLOW) / 0.95, 0, 1);
    const borderCol = lerpColor(PALETTE.amberCore, PALETTE.cyanCore, slowBlend);
    const pulse = 0.55 + 0.45 * Math.sin(time * (slowBlend > 0.5 ? 2.1 : 5.2));

    // Reactive border rim glow tinted by time-dilation state
    g.roundRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT, 12).stroke({
      color: borderCol,
      width: 2.2,
      alpha: 0.25 + pulse * 0.22 + this.snapPulseAmber * 0.35,
    });

    // Pulsing corner prism pylons
    for (let i = 0; i < ARENA_CORNERS.length; i += 1) {
      const c = ARENA_CORNERS[i];
      if (!c) continue;
      const [px, py] = c;
      g.circle(px, py, 14 + pulse * 3).fill({ color: borderCol, alpha: 0.12 });
      drawDiamond(g, px, py, 8, time * 0.8 + i * 0.5);
      g.fill({ color: PALETTE.obsidianLight }).stroke({ color: borderCol, width: 2, alpha: 0.85 });
      g.circle(px, py, 2.8).fill({ color: PALETTE.white, alpha: 0.95 });
    }

    // Subtle slow-motion rotating chrono dial at center floor
    if (slowBlend > 0.12) {
      const cx = ARENA_WIDTH * 0.5;
      const cy = ARENA_HEIGHT * 0.5;
      g.poly(drawHex(cx, cy, 182, arena.realElapsed * 0.18), true).stroke({
        color: PALETTE.cyanBright,
        width: 1.2,
        alpha: slowBlend * 0.18,
      });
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

    // Angled soft contact shadows for pillars
    for (let i = 0; i < arena.pillars.length; i += 1) {
      const p = arena.pillars[i];
      if (!p) continue;
      g.ellipse(p.x + 8, p.y + 10, p.radius * 1.08, p.radius * 0.85).fill({
        color: 0x02040a,
        alpha: 0.48,
      });
    }
    // Pickup shadows
    for (let i = 0; i < arena.pickups.length; i += 1) {
      const pk = arena.pickups[i];
      if (!pk) continue;
      g.ellipse(pk.x + 2, pk.y + 8, 6, 3).fill({ color: 0x02040a, alpha: 0.36 });
    }
    // Enemy shadows
    for (let i = 0; i < arena.enemies.length; i += 1) {
      const e = arena.enemies[i];
      if (!e) continue;
      g.ellipse(e.x + 4, e.y + e.radius * 0.62, e.radius * 0.92, e.radius * 0.48).fill({
        color: 0x02040a,
        alpha: 0.44,
      });
    }
    // Player shadow
    const pl = arena.player;
    g.ellipse(pl.x + 3, pl.y + pl.radius * 0.66, pl.radius * 0.88, pl.radius * 0.44).fill({
      color: 0x02040a,
      alpha: 0.48,
    });
  }

  private drawPillars(pillars: Pillar[], time: number): void {
    const g = this.pillarGfx;
    g.clear();

    for (let i = 0; i < pillars.length; i += 1) {
      const p = pillars[i];
      if (!p) continue;
      const r = p.radius;
      const kind = p.kind ?? "obsidian";
      const flash = clamp((p.hitFlash ?? 0) * 7.2, 0, 1);
      const maxHp = p.maxHp ?? 0;
      const hp = p.hp ?? maxHp;
      const hpRatio = maxHp > 0 ? clamp(hp / maxHp, 0, 1) : 1;

      if (kind === "crystal") {
        const pulse = 0.78 + 0.22 * Math.sin(time * 2.8 + i * 1.1);
        const topY = p.y - Math.min(12, p.height * 0.24);
        const baseFill = lerpColor(0x0b394f, PALETTE.white, flash * 0.78);
        const crownFill = lerpColor(PALETTE.cyanCore, PALETTE.white, flash * 0.72);
        const rimCol = lerpColor(PALETTE.cyanBright, PALETTE.white, flash);

        // Translucent cyan ambient aura
        g.circle(p.x, p.y, r + 6 + pulse * 2).fill({
          color: PALETTE.cyanCore,
          alpha: 0.14 + flash * 0.16,
        });

        // Base faceted crystal prism
        const basePts = drawHex(p.x, p.y, r, Math.PI / 6);
        g.poly(basePts, true)
          .fill({ color: baseFill, alpha: 0.74 + flash * 0.22 })
          .stroke({ color: rimCol, width: 2.2, alpha: 0.9 });

        // Elevated crown + facet ridge seams
        const crownPts = drawHex(p.x, topY, r * 0.72, Math.PI / 6);
        g.poly(crownPts, true)
          .fill({ color: crownFill, alpha: 0.56 + flash * 0.34 })
          .stroke({ color: PALETTE.white, width: 1.3, alpha: 0.78 });

        for (let k = 0; k < 6; k += 1) {
          const bx = basePts[k * 2];
          const by = basePts[k * 2 + 1];
          const cx = crownPts[k * 2];
          const cy = crownPts[k * 2 + 1];
          if (bx !== undefined && by !== undefined && cx !== undefined && cy !== undefined) {
            g.moveTo(bx, by)
              .lineTo(cx, cy)
              .stroke({ color: PALETTE.cyanBright, width: 1.1, alpha: 0.48 });
          }
        }

        // Glint highlight diamond
        drawDiamond(g, p.x - r * 0.12, topY - r * 0.14, r * 0.34, Math.PI * 0.25);
        g.fill({ color: PALETTE.white, alpha: 0.32 * pulse + flash * 0.45 });

        // Progressive fracture crack lines when damaged
        if (hpRatio < 0.85) {
          g.moveTo(p.x - r * 0.45, topY - r * 0.2)
            .lineTo(p.x - r * 0.08, topY + r * 0.08)
            .lineTo(p.x + r * 0.18, topY - r * 0.18)
            .stroke({ color: PALETTE.white, width: 1.6, alpha: 0.9 });
        }
        if (hpRatio < 0.55) {
          g.moveTo(p.x - r * 0.08, topY + r * 0.08)
            .lineTo(p.x + r * 0.48, topY + r * 0.36)
            .moveTo(p.x - r * 0.08, topY + r * 0.08)
            .lineTo(p.x - r * 0.26, topY + r * 0.56)
            .stroke({ color: PALETTE.white, width: 1.7, alpha: 0.95 });
        }
        if (hpRatio < 0.3) {
          g.moveTo(p.x + r * 0.18, topY - r * 0.18)
            .lineTo(p.x + r * 0.54, topY - r * 0.42)
            .stroke({ color: PALETTE.cyanBright, width: 1.8, alpha: 0.95 });
        }

        // Compact HP bar when damaged
        if (maxHp > 0 && hp < maxHp) {
          const bw = Math.max(30, r * 1.45);
          const bh = 4;
          const bx = p.x - bw * 0.5;
          const by = p.y + r + 7;
          g.roundRect(bx - 1, by - 1, bw + 2, bh + 2, 2).fill({
            color: PALETTE.obsidianDeep,
            alpha: 0.88,
          });
          if (hpRatio > 0) {
            g.roundRect(bx, by, bw * hpRatio, bh, 1.5).fill({
              color: PALETTE.cyanBright,
              alpha: 0.95,
            });
          }
        }
        continue;
      }

      if (kind === "heat_vent") {
        const heatPulse = 0.5 + 0.5 * Math.sin(time * 5.2 + i * 1.9);
        const topY = p.y - Math.min(8, p.height * 0.16);
        const housingPts: number[] = [];
        for (let k = 0; k < 8; k += 1) {
          const a = Math.PI / 8 + (k / 8) * Math.PI * 2;
          housingPts.push(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r);
        }
        const rimCol = lerpColor(PALETTE.amberCore, PALETTE.white, flash);
        const coreCol = lerpColor(
          lerpColor(PALETTE.crimsonCore, PALETTE.amberBright, 0.28 + heatPulse * 0.48),
          PALETTE.white,
          flash * 0.72,
        );

        // Pulsing furnace under-glow
        g.circle(p.x, p.y, r + 9 + heatPulse * 4).fill({
          color: PALETTE.crimsonCore,
          alpha: 0.16 + heatPulse * 0.08 + flash * 0.18,
        });

        // Heavy octagonal industrial housing
        g.poly(housingPts, true)
          .fill({ color: lerpColor(0x281617, PALETTE.white, flash * 0.35), alpha: 0.98 })
          .stroke({ color: rimCol, width: 2.6, alpha: 0.92 });

        // Recessed molten heat vent core
        g.circle(p.x, topY, r * 0.66)
          .fill({ color: coreCol, alpha: 0.92 })
          .stroke({ color: PALETTE.crimsonDeep, width: 2 });
        g.circle(p.x, topY, r * (0.34 + heatPulse * 0.1)).fill({
          color: PALETTE.amberBright,
          alpha: 0.88,
        });

        // Industrial dark metallic vent grate bars
        const grateHalf = r * 0.62;
        for (const offset of VENT_GRATE_OFFSETS) {
          const gy = topY + r * offset;
          const chord = Math.sqrt(Math.max(0, grateHalf * grateHalf - (r * offset) ** 2));
          g.moveTo(p.x - chord, gy)
            .lineTo(p.x + chord, gy)
            .stroke({ color: PALETTE.obsidianDeep, width: 2.8, alpha: 0.88 });
        }
        g.circle(p.x, topY, r * 0.66).stroke({
          color: PALETTE.obsidianDeep,
          width: 2.2,
          alpha: 0.9,
        });

        // Rivet highlights around housing
        for (let k = 0; k < 4; k += 1) {
          const ra = (k / 4) * Math.PI * 2 + Math.PI * 0.25;
          g.circle(p.x + Math.cos(ra) * (r * 0.84), p.y + Math.sin(ra) * (r * 0.84), 2.1).fill({
            color: PALETTE.amberBright,
            alpha: 0.72,
          });
        }

        // Progressive glowing rupture cracks when damaged
        if (hpRatio < 0.85) {
          g.moveTo(p.x - r * 0.56, topY - r * 0.18)
            .lineTo(p.x - r * 0.08, topY + r * 0.05)
            .lineTo(p.x + r * 0.28, topY - r * 0.3)
            .stroke({ color: PALETTE.white, width: 1.8, alpha: 0.9 });
        }
        if (hpRatio < 0.5) {
          g.moveTo(p.x - r * 0.08, topY + r * 0.05)
            .lineTo(p.x + r * 0.52, topY + r * 0.42)
            .moveTo(p.x - r * 0.08, topY + r * 0.05)
            .lineTo(p.x - r * 0.42, topY + r * 0.48)
            .stroke({ color: PALETTE.amberBright, width: 2, alpha: 0.96 });
        }

        // Always subtly visible HP bar so players spot Heat Vents as priority targets
        if (maxHp > 0) {
          const bw = Math.max(36, r * 1.65);
          const bh = 4.5;
          const bx = p.x - bw * 0.5;
          const by = p.y + r + 7;
          const barAlpha = hp < maxHp ? 0.96 : 0.65;
          g.roundRect(bx - 1, by - 1, bw + 2, bh + 2, 2).fill({
            color: PALETTE.obsidianDeep,
            alpha: hp < maxHp ? 0.92 : 0.68,
          });
          if (hpRatio > 0) {
            g.roundRect(bx, by, bw * hpRatio, bh, 1.5).fill({
              color: lerpColor(PALETTE.crimsonCore, PALETTE.amberBright, 0.45),
              alpha: barAlpha,
            });
          }
        }
        continue;
      }

      // Default "obsidian" pillar
      g.poly(drawHex(p.x, p.y, r, Math.PI / 6), true)
        .fill({ color: PALETTE.obsidianLight, alpha: 0.96 })
        .stroke({ color: PALETTE.borderGlowCyan, width: 1.8, alpha: 0.42 });

      // Elevated beveled top facet shifted slightly upward for subtle isometric height
      const topY = p.y - Math.min(10, p.height * 0.22);
      g.poly(drawHex(p.x, topY, r * 0.78, Math.PI / 6), true)
        .fill({ color: 0x203252, alpha: 0.96 })
        .stroke({ color: PALETTE.cyanBright, width: 1.2, alpha: 0.36 });

      // Glint facet highlight
      const pulse = 0.25 + 0.12 * Math.sin(time * 1.8 + i);
      g.poly(
        [
          p.x,
          topY - r * 0.6,
          p.x + r * 0.42,
          topY - r * 0.2,
          p.x,
          topY + r * 0.08,
          p.x - r * 0.42,
          topY - r * 0.2,
        ],
        true,
      ).fill({ color: PALETTE.cyanBright, alpha: pulse * 0.55 });
    }
  }

  private drawPickups(pickups: Pickup[], time: number): void {
    const g = this.pickupGfx;
    g.clear();

    for (let i = 0; i < pickups.length; i += 1) {
      const pk = pickups[i];
      if (!pk) continue;
      const bob = Math.sin(time * 5 + i * 1.7) * 2.5;
      const px = pk.x;
      const py = pk.y + bob;

      if (pk.kind === "flux_shard") {
        g.circle(px, py, 10).fill({ color: PALETTE.cyanCore, alpha: 0.2 });
        drawDiamond(g, px, py, 7, Math.PI * 0.5 + time * 1.5);
        g.fill({ color: PALETTE.cyanBright }).stroke({ color: PALETTE.white, width: 1.2 });
      } else if (pk.kind === "repair_mote") {
        g.circle(px, py, 11).fill({ color: PALETTE.emeraldCore, alpha: 0.24 });
        g.poly(
          [
            px - 2.5,
            py - 7,
            px + 2.5,
            py - 7,
            px + 2.5,
            py - 2.5,
            px + 7,
            py - 2.5,
            px + 7,
            py + 2.5,
            px + 2.5,
            py + 2.5,
            px + 2.5,
            py + 7,
            px - 2.5,
            py + 7,
            px - 2.5,
            py + 2.5,
            px - 7,
            py + 2.5,
            px - 7,
            py - 2.5,
            px - 2.5,
            py - 2.5,
          ],
          true,
        )
          .fill({ color: PALETTE.emeraldBright })
          .stroke({ color: PALETTE.white, width: 1 });
      } else {
        g.circle(px, py, 9).fill({ color: PALETTE.gold, alpha: 0.2 });
        g.poly(drawHex(px, py, 6.2, time * 2), true)
          .fill({ color: PALETTE.amberBright })
          .stroke({ color: PALETTE.amberDeep, width: 1.4 });
      }
    }
  }

  private drawEnemies(arena: ArenaState, time: number): void {
    const g = this.enemyGfx;
    const hpG = this.enemyHpGfx;
    g.clear();
    hpG.clear();

    for (let i = 0; i < arena.enemies.length; i += 1) {
      const enemy = arena.enemies[i];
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
  ): void {
    const g = this.playerGfx;
    g.clear();
    const pl = arena.player;
    const angle = Math.atan2(aimWorldY - pl.y, aimWorldX - pl.x);

    // Spawn translucent dash afterimages while dashing
    if (pl.dashTimer > 0) {
      this.afterimageSpawnAccum += dt;
      if (this.afterimageSpawnAccum >= 0.025) {
        this.afterimageSpawnAccum = 0;
        this.spawnAfterimage(pl.x, pl.y, angle, PALETTE.cyanBright);
      }
    } else {
      this.afterimageSpawnAccum = 0.03;
    }

    // Subtle graze-zone aura ring when slow-mo is active so dodging risk/reward is clear
    const slowBlend = clamp(1 - (this.smoothTimeScale - TIME_SCALE_SLOW) / 0.95, 0, 1);
    if (slowBlend > 0.2) {
      g.circle(pl.x, pl.y, pl.radius + 36).stroke({
        color: PALETTE.cyanCore,
        width: 1,
        alpha: slowBlend * 0.16,
      });
    }

    // Combo glow halo
    if (pl.comboCount > 1) {
      const glowR = pl.radius + 8 + Math.min(12, pl.comboCount * 1.4);
      g.circle(pl.x, pl.y, glowR).fill({
        color: pl.comboCount >= 5 ? PALETTE.amberCore : PALETTE.cyanCore,
        alpha: 0.12 + 0.06 * Math.sin(time * 8),
      });
    }

    // Crisp dashed tactical aim sightline in slow-mo (< 0.45) or when holding a selected card
    const slotColor =
      selectedSlot !== null
        ? (SLOT_COLORS[selectedSlot % SLOT_COLORS.length] ?? PALETTE.cyanBright)
        : PALETTE.cyanBright;
    if (selectedSlot !== null || arena.timeScale < 0.45 || slowBlend > 0.45) {
      const dist = Math.hypot(aimWorldX - pl.x, aimWorldY - pl.y);
      if (dist > pl.radius + 14) {
        const startDist = pl.radius + 10;
        const beamLen = Math.min(dist - 12, selectedSlot !== null ? 420 : 340);
        const ux = Math.cos(angle);
        const uy = Math.sin(angle);
        const beamAlpha = selectedSlot !== null ? 0.78 : Math.max(0.42, slowBlend * 0.62);

        // Soft continuous cyan glow under tactical beam
        g.moveTo(pl.x + ux * startDist, pl.y + uy * startDist)
          .lineTo(pl.x + ux * beamLen, pl.y + uy * beamLen)
          .stroke({
            color: slotColor,
            width: selectedSlot !== null ? 5 : 4,
            alpha: beamAlpha * 0.22,
          });

        // High-contrast crisp dashed segments
        const dash = 14;
        const gap = 10;
        const march = (time * 36) % (dash + gap);
        for (let d = startDist; d < beamLen; d += dash + gap) {
          const d0 = Math.max(startDist, d + march * 0.35);
          const d1 = Math.min(beamLen, d0 + dash);
          if (d1 <= d0) continue;
          const fade = 1 - ((d0 - startDist) / Math.max(1, beamLen - startDist)) * 0.45;
          g.moveTo(pl.x + ux * d0, pl.y + uy * d0)
            .lineTo(pl.x + ux * d1, pl.y + uy * d1)
            .stroke({
              color: selectedSlot !== null ? PALETTE.white : slotColor,
              width: selectedSlot !== null ? 2.2 : 1.7,
              alpha: beamAlpha * fade,
            });
        }
      }
    }

    // Orbiting micro-shards reflecting current Flux count!
    const shardCount = Math.min(6, Math.max(0, Math.floor(pl.flux / 20)));
    for (let i = 0; i < shardCount; i += 1) {
      const orbitA = time * 2.1 + (i / Math.max(1, shardCount)) * Math.PI * 2;
      const sx = pl.x + Math.cos(orbitA) * (pl.radius + 14);
      const sy = pl.y + Math.sin(orbitA) * (pl.radius + 14);
      drawDiamond(g, sx, sy, 4.2, orbitA + Math.PI * 0.5);
      g.fill({ color: PALETTE.cyanBright, alpha: 0.92 }).stroke({
        color: PALETTE.white,
        width: 0.8,
      });
    }

    // Aegis hex barrier ring when aegis > 0
    if (pl.aegis > 0) {
      const aegisPulse = 0.72 + 0.28 * Math.sin(time * 6);
      g.poly(drawHex(pl.x, pl.y, pl.radius + 9, -time * 0.6), true)
        .fill({ color: PALETTE.emeraldCore, alpha: 0.08 })
        .stroke({ color: PALETTE.emeraldBright, width: 2.2, alpha: 0.72 * aegisPulse });
    }

    // Player body: faceted cyan/white diamond shard-weaver with directional visor
    const blinkSkip = pl.invulnTimer > 0 && Math.floor(time * 24) % 2 === 0;
    const bodyAlpha = blinkSkip ? 0.55 : 1;
    const r = pl.radius;

    // Outer wings / obsidian chassis (visual-only squash/stretch along aim axis)
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const sx = this.playerScaleX;
    const sy = this.playerScaleY;
    const p0lx = r * 1.24 * sx;
    const p0x = pl.x + p0lx * c;
    const p0y = pl.y + p0lx * s;
    const p1lx = PLAYER_WING_COS * r * 0.98 * sx;
    const p1ly = PLAYER_WING_SIN * r * 0.98 * sy;
    const p1x = pl.x + p1lx * c - p1ly * s;
    const p1y = pl.y + p1lx * s + p1ly * c;
    const p2lx = -r * 0.58 * sx;
    const p2x = pl.x + p2lx * c;
    const p2y = pl.y + p2lx * s;
    const p3x = pl.x + p1lx * c + p1ly * s;
    const p3y = pl.y + p1lx * s - p1ly * c;
    g.poly([p0x, p0y, p1x, p1y, p2x, p2y, p3x, p3y], true)
      .fill({ color: PALETTE.obsidianLight, alpha: 0.96 * bodyAlpha })
      .stroke({ color: PALETTE.cyanBright, width: 2.4, alpha: bodyAlpha });

    // Glowing inner crystal core
    drawDiamond(g, pl.x, pl.y, r * 0.68 * ((sx + sy) * 0.5), angle);
    g.fill({ color: PALETTE.cyanCore, alpha: 0.94 * bodyAlpha });

    // Bright directional visor
    const visorLx = r * 0.56 * sx;
    drawDiamond(g, pl.x + visorLx * c, pl.y + visorLx * s, r * 0.3, angle);
    g.fill({ color: PALETTE.white, alpha: bodyAlpha });
  }

  private drawProjectiles(projectiles: Projectile[]): void {
    const g = this.projGfx;
    g.clear();

    for (let i = 0; i < projectiles.length; i += 1) {
      const p = projectiles[i];
      if (!p) continue;
      const speed = Math.hypot(p.vx, p.vy);
      const dx = speed > 0.01 ? p.vx / speed : 1;
      const dy = speed > 0.01 ? p.vy / speed : 0;
      const col = this.resolveColor(
        p.color,
        p.fromPlayer ? PALETTE.cyanBright : PALETTE.crimsonCore,
      );

      if (p.fromPlayer) {
        const tailLen = p.isCrit ? 28 : 20;
        // Luminous directional wake tail
        g.moveTo(p.x, p.y)
          .lineTo(p.x - dx * tailLen, p.y - dy * tailLen)
          .stroke({ color: col, width: p.radius * 1.15, alpha: 0.42 });
        g.moveTo(p.x, p.y)
          .lineTo(p.x - dx * tailLen * 0.65, p.y - dy * tailLen * 0.65)
          .stroke({ color: PALETTE.white, width: Math.max(2, p.radius * 0.45), alpha: 0.85 });

        drawDiamond(g, p.x, p.y, p.radius * (p.isCrit ? 1.38 : 1.15), Math.atan2(dy, dx));
        g.fill({ color: p.isCrit ? PALETTE.amberBright : col }).stroke({
          color: PALETTE.white,
          width: 1.4,
        });
      } else {
        // Enemy bullet: unmistakable dark obsidian rim + vibrant color + crisp white inner dot + wake tail
        const tailLen = 18;
        g.moveTo(p.x, p.y)
          .lineTo(p.x - dx * tailLen, p.y - dy * tailLen)
          .stroke({ color: col, width: p.radius * 0.9, alpha: 0.35 });
        g.circle(p.x, p.y, p.radius + 2.2).fill({ color: PALETTE.obsidianDeep, alpha: 0.9 });
        g.circle(p.x, p.y, p.radius).fill({ color: col, alpha: 0.96 });
        g.circle(p.x + dx * 1.2, p.y + dy * 1.2, Math.max(2.2, p.radius * 0.42)).fill({
          color: PALETTE.white,
          alpha: 0.96,
        });
      }
    }
  }

  private updateAndDrawVfx(dt: number, timeScale: number): void {
    const g = this.vfxGfx;
    g.clear();

    // Afterimages
    for (let i = 0; i < this.afterimages.length; i += 1) {
      const a = this.afterimages[i];
      if (!a || !a.active) continue;
      a.life -= dt;
      if (a.life <= 0) {
        a.active = false;
        continue;
      }
      const k = a.life / a.maxLife;
      drawDiamond(g, a.x, a.y, 14 + (1 - k) * 4, a.angle);
      g.fill({ color: a.color, alpha: 0.34 * k }).stroke({
        color: PALETTE.white,
        width: 1.2,
        alpha: 0.25 * k,
      });
    }

    // Shockwave rings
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
      const r = Math.max(4, sw.maxRadius * eased);
      const strokeStyle = {
        color: sw.color,
        width: Math.max(0.8, sw.width * (1 - t)),
        alpha: (1 - t) * 0.85,
      };
      if (sw.sides === 6) {
        g.poly(drawHex(sw.x, sw.y, r, sw.rotation), true).stroke(strokeStyle);
      } else {
        g.circle(sw.x, sw.y, r).stroke(strokeStyle);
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
      const mx = (arc.x1 + arc.x2) * 0.5 + Math.sin(arc.seed + k * 20) * 14;
      const my = (arc.y1 + arc.y2) * 0.5 + Math.cos(arc.seed + k * 20) * 14;
      g.moveTo(arc.x1, arc.y1)
        .lineTo(mx, my)
        .lineTo(arc.x2, arc.y2)
        .stroke({ color: arc.color, width: 2.4 * k, alpha: 0.9 * k });
    }

    // Particles (gentle slowdown feel in slow-mo while still sparkling!)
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
      p.angle += p.spin * pDt;
      const k = p.life / p.maxLife;
      const s = p.size * (0.4 + 0.6 * k);
      if (p.shape === "diamond") {
        drawDiamond(g, p.x, p.y, s, p.angle);
        g.fill({ color: p.color, alpha: 0.95 * k });
      } else if (p.shape === "spark") {
        const len = s * 2.4;
        const dx = Math.cos(p.angle) * len;
        const dy = Math.sin(p.angle) * len;
        g.moveTo(p.x - dx, p.y - dy)
          .lineTo(p.x + dx, p.y + dy)
          .stroke({ color: p.color, width: Math.max(1, s * 0.45), alpha: 0.92 * k });
      } else {
        g.circle(p.x, p.y, s).fill({ color: p.color, alpha: 0.85 * k });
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
      ft.node.position.set(ft.x, ft.y);
      // Ease-out pop scale overshoot
      const pop =
        progress < 0.16 ? lerp(1.38, 1.0, progress / 0.16) : 1.0 - (progress - 0.16) * 0.18;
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

    // Seamless feathered kinetic time-dilation edge vignette (no hard vertical/horizontal seams!)
    if (inCombat) {
      const edgeColor =
        this.snapPulseAmber > 0.05
          ? lerpColor(PALETTE.cyanCore, PALETTE.amberBright, clamp(this.snapPulseAmber, 0, 1))
          : PALETTE.cyanCore;
      const edgeAlpha = slowBlend * 0.16 + this.snapPulseAmber * 0.24 + this.snapPulseCyan * 0.18;

      if (edgeAlpha > 0.01) {
        const bands = 10;
        const maxDepth = Math.min(w, h) * 0.16;
        for (let b = 0; b < bands; b += 1) {
          const t0 = b / bands;
          const t1 = (b + 1) / bands;
          const falloff = (1 - t0) * (1 - t0);
          const bandAlpha = edgeAlpha * falloff * 0.16;
          const d0 = maxDepth * t0;
          const thick = Math.max(1, maxDepth * (t1 - t0) + 1);

          // Top & bottom full-width seamless bands
          g.rect(0, d0, w, thick).fill({ color: edgeColor, alpha: bandAlpha });
          g.rect(0, h - d0 - thick, w, thick).fill({ color: edgeColor, alpha: bandAlpha });
          // Left & right full-height seamless bands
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

    // Suspended drifting dust motes (slow & crystalline in 0.05 slow-mo)
    const moteSpeed = inCombat ? lerp(0.16, 1.15, this.smoothTimeScale) : 0.4;
    for (let i = 0; i < this.dustMotes.length; i += 1) {
      const m = this.dustMotes[i];
      if (!m) continue;
      m.xNorm = (m.xNorm + m.vx * dt * moteSpeed + 1) % 1;
      m.yNorm = (m.yNorm + m.vy * dt * moteSpeed + 1) % 1;
      const twinkle = 0.45 + 0.55 * Math.sin(time * 2.2 + m.phase);
      const baseAlpha = inCombat ? lerp(0.28, 0.08, this.smoothTimeScale) : 0.18;
      g.circle(m.xNorm * w, m.yNorm * h, m.radius).fill({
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
        .stroke({ color: st.color, width: 2 * k, alpha: 0.55 * k });
    }

    // Subtle peak flash accent (hit-stop / player hurt / boss phase)
    if (this.flashAlpha > 0.005) {
      g.rect(0, 0, w, h).fill({ color: this.flashColor, alpha: this.flashAlpha });
    }

    // Crisp un-shaken geometric aim reticle in combat
    if (inCombat) {
      const rx = this.fitOffsetX + aimWorldX * this.fitScale;
      const ry = this.fitOffsetY + aimWorldY * this.fitScale;
      const col =
        selectedSlot !== null
          ? (SLOT_COLORS[selectedSlot % SLOT_COLORS.length] ?? PALETTE.cyanBright)
          : slowBlend > 0.5
            ? PALETTE.cyanBright
            : PALETTE.amberBright;
      const size = selectedSlot !== null ? 13 : 10;

      // Outer pulsing slow-mo tactical ring
      if (slowBlend > 0.35 || selectedSlot !== null) {
        const pulseR = size + 6 + Math.sin(time * 5.2) * 2.2;
        rg.circle(rx, ry, pulseR).stroke({
          color: col,
          width: 1.2,
          alpha: (selectedSlot !== null ? 0.55 : slowBlend * 0.38) * 0.85,
        });
      }

      // Crisp geometric reticle ticks
      rg.circle(rx, ry, size + 2).stroke({ color: PALETTE.obsidianDeep, width: 2.6, alpha: 0.65 });
      rg.circle(rx, ry, size).stroke({ color: col, width: 1.8, alpha: 0.94 });
      rg.moveTo(rx - size - 7, ry)
        .lineTo(rx - size + 3, ry)
        .stroke({ color: col, width: 1.8 });
      rg.moveTo(rx + size - 3, ry)
        .lineTo(rx + size + 7, ry)
        .stroke({ color: col, width: 1.8 });
      rg.moveTo(rx, ry - size - 7)
        .lineTo(rx, ry - size + 3)
        .stroke({ color: col, width: 1.8 });
      rg.moveTo(rx, ry + size - 3)
        .lineTo(rx, ry + size + 7)
        .stroke({ color: col, width: 1.8 });
      rg.circle(rx, ry, 2.2).fill({ color: PALETTE.white, alpha: 1 });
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
        this.app.destroy(
          { removeView: true, releaseGlobalResources: true },
          { children: true, texture: true, textureSource: true },
        );
      } catch {
        // Ignore teardown errors during HMR or headless shutdown
      }
      this.app = null;
    }

    // Explicitly release offscreen radial-gradient textures if still allocated
    for (const tex of [
      this.glowTexSlate,
      this.glowTexCyan,
      this.glowTexAmber,
      this.glowTexViolet,
    ]) {
      if (tex && !tex.destroyed) {
        tex.destroy(true);
      }
    }
    this.glowTexSlate = null;
    this.glowTexCyan = null;
    this.glowTexAmber = null;
    this.glowTexViolet = null;
    this.bgGlowCenter = null;
    this.bgGlowCyan = null;
    this.bgGlowAmber = null;
    this.titleHaloCyan = null;
    this.titleHaloAmber = null;
    this.cornerSprites.length = 0;
    this.floatingTexts.length = 0;
  }
}
