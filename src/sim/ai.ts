import { getEnemyDef } from "./content/enemies";
import type { ArenaState, EnemyEntity, Pillar, TelegraphType } from "./types";

const MAX_ARENA_ENEMIES = 10;
const MAX_MINIONS_PER_CONDUIT = 2;

const ARCHON_PATTERNS: Record<number, readonly TelegraphType[]> = {
  1: ["orb_burst", "laser_sweep", "line"],
  2: ["laser_sweep", "cone", "orb_burst", "line"],
  3: ["laser_sweep", "orb_burst", "laser_sweep", "line"],
};

const COLOSSUS_PATTERNS: Record<number, readonly TelegraphType[]> = {
  1: ["lava_zone", "charge", "ring"],
  2: ["lava_zone", "ring", "charge", "cone"],
  3: ["lava_zone", "lava_zone", "charge", "ring"],
};

const SINGULARITY_PATTERNS: Record<number, readonly TelegraphType[]> = {
  1: ["gravity_well", "orb_burst", "line"],
  2: ["chrono_warp", "gravity_well", "cone", "orb_burst"],
  3: ["gravity_well", "chrono_warp", "laser_sweep", "orb_burst"],
};

function clampVecLength(
  x: number,
  y: number,
  maxLen: number,
): { x: number; y: number; mag: number } {
  const mag = Math.hypot(x, y);
  if (mag <= maxLen || mag < 0.0001) {
    return { x, y, mag };
  }
  const scale = maxLen / mag;
  return { x: x * scale, y: y * scale, mag: maxLen };
}

/**
 * Priority-truncated steering around pillars, arena bounds, and neighboring enemies.
 * Higher-priority avoidance layers consume the steering budget before pursuit/orbit so
 * agents curve smoothly around pillars instead of stalling straight into them.
 */
export function computeSteeredVelocity(
  enemy: EnemyEntity,
  arena: ArenaState,
): { vx: number; vy: number } {
  const def = getEnemyDef(enemy.archetypeId);
  const player = arena.player;
  const dx = player.x - enemy.x;
  const dy = player.y - enemy.y;
  const dist = Math.hypot(dx, dy);
  const toPlayer = Math.atan2(dy, dx);

  const budget = 1.65;
  let remaining = budget;
  let steerX = 0;
  let steerY = 0;

  // Priority 1: Pillar avoidance (radial repulsion + consistent tangent bypass)
  let pAvoidX = 0;
  let pAvoidY = 0;
  const lookAheadMargin = 62;
  for (const pillar of arena.pillars) {
    const px = enemy.x - pillar.x;
    const py = enemy.y - pillar.y;
    const pDist = Math.hypot(px, py);
    const avoidR = enemy.radius + pillar.radius + lookAheadMargin;
    if (pDist < avoidR) {
      const safeDist = Math.max(0.001, pDist);
      const nx = px / safeDist;
      const ny = py / safeDist;
      const urgency = 1 - pDist / avoidR;
      const weight =
        urgency * urgency * 2.6 + (pDist < enemy.radius + pillar.radius + 14 ? 1.0 : 0);
      // Radial push away from pillar center
      pAvoidX += nx * weight;
      pAvoidY += ny * weight;
      // Tangent glide in consistent orbitDir so agent smoothly routes around obstacle
      const tx = -ny * enemy.orbitDir;
      const ty = nx * enemy.orbitDir;
      pAvoidX += tx * (weight * 1.15);
      pAvoidY += ty * (weight * 1.15);
    }
  }
  const pClamped = clampVecLength(pAvoidX, pAvoidY, remaining);
  steerX += pClamped.x;
  steerY += pClamped.y;
  remaining = Math.max(0, remaining - pClamped.mag);

  // Priority 2: Arena wall avoidance (soft inward cushion within 54px)
  if (remaining > 0.05) {
    const pad = enemy.radius + 42;
    let wAvoidX = 0;
    let wAvoidY = 0;
    if (enemy.x < pad) wAvoidX += (pad - enemy.x) / pad;
    if (enemy.x > arena.width - pad) wAvoidX -= (enemy.x - (arena.width - pad)) / pad;
    if (enemy.y < pad) wAvoidY += (pad - enemy.y) / pad;
    if (enemy.y > arena.height - pad) wAvoidY -= (enemy.y - (arena.height - pad)) / pad;
    const wClamped = clampVecLength(wAvoidX * 2.0, wAvoidY * 2.0, remaining);
    steerX += wClamped.x;
    steerY += wClamped.y;
    remaining = Math.max(0, remaining - wClamped.mag);
  }

  // Priority 3: Soft separation from nearby enemies
  if (remaining > 0.05) {
    let sepX = 0;
    let sepY = 0;
    for (const other of arena.enemies) {
      if (other === enemy || other.hp <= 0) continue;
      const ox = enemy.x - other.x;
      const oy = enemy.y - other.y;
      const od = Math.hypot(ox, oy);
      const minD = enemy.radius + other.radius + 26;
      if (od > 0.01 && od < minD) {
        const strength = (minD - od) / minD;
        sepX += (ox / od) * strength * 1.1;
        sepY += (oy / od) * strength * 1.1;
      }
    }
    const sClamped = clampVecLength(sepX, sepY, Math.min(remaining, 0.85));
    steerX += sClamped.x;
    steerY += sClamped.y;
    remaining = Math.max(0, remaining - sClamped.mag);
  }

  // Priority 4: Unstuck tangent escape boost OR role seek/kite/orbit
  if (remaining > 0.05) {
    let goalX = 0;
    let goalY = 0;
    const unstuckActive = (enemy.unstuckBoostTimer ?? 0) > 0;
    if (unstuckActive) {
      const tangent = toPlayer + (Math.PI / 2) * enemy.orbitDir;
      goalX = Math.cos(tangent) * 1.1;
      goalY = Math.sin(tangent) * 1.1;
    } else {
      const rangeDiff = dist - def.preferredRange;
      if (rangeDiff > 36) {
        goalX += Math.cos(toPlayer) * 0.9;
        goalY += Math.sin(toPlayer) * 0.9;
      } else if (rangeDiff < -42) {
        goalX -= Math.cos(toPlayer) * 0.72;
        goalY -= Math.sin(toPlayer) * 0.72;
      }
      const perp = toPlayer + (Math.PI / 2) * enemy.orbitDir;
      const orbitWeight = enemy.archetypeId === "bulwark" ? 0.35 : 0.65;
      goalX += Math.cos(perp) * orbitWeight;
      goalY += Math.sin(perp) * orbitWeight;
    }
    const gClamped = clampVecLength(goalX, goalY, remaining);
    steerX += gClamped.x;
    steerY += gClamped.y;
  }

  const finalMag = Math.hypot(steerX, steerY);
  if (finalMag < 0.02) {
    const fallbackAngle = toPlayer + (Math.PI / 2) * enemy.orbitDir;
    return {
      vx: Math.cos(fallbackAngle) * enemy.speed * 0.65,
      vy: Math.sin(fallbackAngle) * enemy.speed * 0.65,
    };
  }
  const speedScale = (enemy.unstuckBoostTimer ?? 0) > 0 ? 1.15 : 1.0;
  return {
    vx: (steerX / finalMag) * enemy.speed * speedScale,
    vy: (steerY / finalMag) * enemy.speed * speedScale,
  };
}

/**
 * Detect pinned agents while in `"move"` (ignoring Stasis) and flip orbitDir to escape cleanly.
 */
export function updateStuckDetector(enemy: EnemyEntity, enemyDt: number): void {
  if ((enemy.unstuckBoostTimer ?? 0) > 0) {
    enemy.unstuckBoostTimer = Math.max(0, (enemy.unstuckBoostTimer ?? 0) - enemyDt);
  }
  if (enemy.aiState !== "move" || enemy.statuses.stasis > 0) {
    enemy.stuckTimer = 0;
    enemy.lastCheckX = enemy.x;
    enemy.lastCheckY = enemy.y;
    return;
  }

  if (enemy.lastCheckX === undefined || enemy.lastCheckY === undefined) {
    enemy.lastCheckX = enemy.x;
    enemy.lastCheckY = enemy.y;
    enemy.stuckTimer = 0;
    return;
  }

  enemy.stuckTimer = (enemy.stuckTimer ?? 0) + enemyDt;
  if (enemy.stuckTimer >= 0.6) {
    const moved = Math.hypot(enemy.x - enemy.lastCheckX, enemy.y - enemy.lastCheckY);
    if (moved < 14) {
      enemy.orbitDir = enemy.orbitDir === 1 ? -1 : 1;
      enemy.unstuckBoostTimer = 0.45;
    }
    enemy.stuckTimer = 0;
    enemy.lastCheckX = enemy.x;
    enemy.lastCheckY = enemy.y;
  }
}

/**
 * Select the next deterministic attack telegraph for bespoke bosses, Conduit, and standard foes.
 */
export function chooseEnemyTelegraph(enemy: EnemyEntity, arena: ArenaState): TelegraphType {
  const def = getEnemyDef(enemy.archetypeId);
  const phase = Math.max(1, Math.min(3, enemy.phase));

  if (enemy.archetypeId === "boss_archon") {
    const seq = ARCHON_PATTERNS[phase] ?? ARCHON_PATTERNS[1] ?? ["orb_burst"];
    const idx = enemy.bossPatternIndex ?? 0;
    enemy.bossPatternIndex = idx + 1;
    return seq[idx % seq.length] ?? "orb_burst";
  }

  if (enemy.archetypeId === "boss_colossus") {
    const seq = COLOSSUS_PATTERNS[phase] ?? COLOSSUS_PATTERNS[1] ?? ["lava_zone"];
    const idx = enemy.bossPatternIndex ?? 0;
    enemy.bossPatternIndex = idx + 1;
    return seq[idx % seq.length] ?? "lava_zone";
  }

  if (enemy.archetypeId === "boss_singularity") {
    const seq = SINGULARITY_PATTERNS[phase] ?? SINGULARITY_PATTERNS[1] ?? ["gravity_well"];
    const idx = enemy.bossPatternIndex ?? 0;
    enemy.bossPatternIndex = idx + 1;
    return seq[idx % seq.length] ?? "gravity_well";
  }

  if (enemy.archetypeId === "conduit") {
    const liveMinions = arena.enemies.filter((e) => e.hp > 0 && e.summonerId === enemy.id).length;
    const totalAlive = arena.enemies.filter((e) => e.hp > 0).length;
    if (liveMinions < MAX_MINIONS_PER_CONDUIT && totalAlive < MAX_ARENA_ENEMIES) {
      return "summon";
    }
    return "orb_burst";
  }

  return def.telegraphType;
}

/**
 * Ray-vs-circle intersection against arena pillars so sweeping lasers are cleanly blocked by cover.
 */
export function raycastToPillars(
  ox: number,
  oy: number,
  angle: number,
  maxLen: number,
  pillars: readonly Pillar[],
): { endX: number; endY: number; dist: number; hitPillar: Pillar | null } {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  let bestT = maxLen;
  let hitPillar: Pillar | null = null;

  for (const pillar of pillars) {
    const fx = ox - pillar.x;
    const fy = oy - pillar.y;
    const b = 2 * (fx * dx + fy * dy);
    const c = fx * fx + fy * fy - pillar.radius * pillar.radius;
    const disc = b * b - 4 * c;
    if (disc < 0) continue;
    const sqrtDisc = Math.sqrt(disc);
    const t1 = (-b - sqrtDisc) * 0.5;
    if (t1 >= 0 && t1 < bestT) {
      bestT = t1;
      hitPillar = pillar;
    }
  }

  return {
    endX: ox + dx * bestT,
    endY: oy + dy * bestT,
    dist: bestT,
    hitPillar,
  };
}
