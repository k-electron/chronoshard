import type { Graphics } from "pixi.js";
import { getEnemyDef } from "../sim/content/enemies";
import type { EnemyEntity } from "../sim/types";
import { PALETTE, lerpColor, parseHexColor } from "./color";

function regularPolygon(
  cx: number,
  cy: number,
  radius: number,
  sides: number,
  angleOffset: number,
): number[] {
  const pts: number[] = [];
  for (let i = 0; i < sides; i += 1) {
    const a = angleOffset + (i / sides) * Math.PI * 2;
    pts.push(cx + Math.cos(a) * radius, cy + Math.sin(a) * radius);
  }
  return pts;
}

export function drawEnemyEntity(
  g: Graphics,
  hpG: Graphics,
  enemy: EnemyEntity,
  time: number,
): void {
  const def = getEnemyDef(enemy.archetypeId);
  const baseColor = parseHexColor(def.color, PALETTE.crimsonCore);
  const accentColor = parseHexColor(def.accentColor, PALETTE.white);
  const flash = Math.min(1, Math.max(0, enemy.hitFlash * 5));
  const fillColor = lerpColor(baseColor, PALETTE.white, flash);
  const rimColor = lerpColor(accentColor, PALETTE.white, flash);
  const { x, y, radius: r, facingAngle: ang } = enemy;
  const isTelegraphing = enemy.aiState === "telegraph";
  const telegraphPulse = isTelegraphing ? 0.5 + 0.5 * Math.sin(time * 26) : 0;

  // Elite golden spiked halo
  if (enemy.isElite) {
    const spin = time * 1.4;
    const outerPts: number[] = [];
    const spikes = 8;
    for (let i = 0; i < spikes * 2; i += 1) {
      const sr = i % 2 === 0 ? r + 11 : r + 4;
      const sa = spin + (i / (spikes * 2)) * Math.PI * 2;
      outerPts.push(x + Math.cos(sa) * sr, y + Math.sin(sa) * sr);
    }
    g.poly(outerPts, true).stroke({ color: PALETTE.gold, width: 1.8, alpha: 0.78 });
    g.circle(x, y, r + 6).fill({ color: PALETTE.gold, alpha: 0.08 });
  }

  // Subtle ambient glow under enemy silhouette
  g.circle(x, y, r + 5 + telegraphPulse * 4).fill({
    color: isTelegraphing ? PALETTE.crimsonCore : baseColor,
    alpha: isTelegraphing ? 0.22 + telegraphPulse * 0.14 : 0.14,
  });

  // Distinct geometric silhouettes for all 12 regular archetypes + 3 bosses
  switch (enemy.archetypeId) {
    case "acolyte": {
      const pts = [
        x + Math.cos(ang) * (r * 1.18),
        y + Math.sin(ang) * (r * 1.18),
        x + Math.cos(ang + Math.PI * 0.5) * (r * 0.85),
        y + Math.sin(ang + Math.PI * 0.5) * (r * 0.85),
        x + Math.cos(ang + Math.PI) * (r * 1.0),
        y + Math.sin(ang + Math.PI) * (r * 1.0),
        x + Math.cos(ang - Math.PI * 0.5) * (r * 0.85),
        y + Math.sin(ang - Math.PI * 0.5) * (r * 0.85),
      ];
      g.poly(pts, true)
        .fill({ color: PALETTE.obsidianMid, alpha: 0.94 })
        .stroke({ color: rimColor, width: 2.2 });
      g.poly(regularPolygon(x, y, r * 0.62, 4, ang), true).fill({
        color: fillColor,
        alpha: 0.9,
      });
      g.circle(x + Math.cos(ang) * (r * 0.22), y + Math.sin(ang) * (r * 0.22), r * 0.22).fill({
        color: PALETTE.white,
        alpha: 0.95,
      });
      break;
    }

    case "sniper": {
      const nose = r * 1.38;
      const tail = r * 0.85;
      const wing = r * 0.82;
      const pts = [
        x + Math.cos(ang) * nose,
        y + Math.sin(ang) * nose,
        x + Math.cos(ang + 2.15) * wing,
        y + Math.sin(ang + 2.15) * wing,
        x + Math.cos(ang + Math.PI) * (tail * 0.45),
        y + Math.sin(ang + Math.PI) * (tail * 0.45),
        x + Math.cos(ang - 2.15) * wing,
        y + Math.sin(ang - 2.15) * wing,
      ];
      g.poly(pts, true)
        .fill({ color: fillColor, alpha: 0.92 })
        .stroke({ color: rimColor, width: 2 });
      // Railgun spine + optic core
      g.moveTo(x - Math.cos(ang) * r * 0.5, y - Math.sin(ang) * r * 0.5)
        .lineTo(x + Math.cos(ang) * (r * 1.25), y + Math.sin(ang) * (r * 1.25))
        .stroke({ color: PALETTE.white, width: 2.2, alpha: 0.9 });
      g.circle(x + Math.cos(ang) * (r * 0.2), y + Math.sin(ang) * (r * 0.2), 3.6).fill({
        color: isTelegraphing ? PALETTE.crimsonBright : PALETTE.white,
        alpha: 1,
      });
      break;
    }

    case "charger": {
      const pts = [
        x + Math.cos(ang) * (r * 1.35),
        y + Math.sin(ang) * (r * 1.35),
        x + Math.cos(ang + 1.05) * (r * 1.08),
        y + Math.sin(ang + 1.05) * (r * 1.08),
        x + Math.cos(ang + 2.55) * (r * 0.92),
        y + Math.sin(ang + 2.55) * (r * 0.92),
        x + Math.cos(ang + Math.PI) * (r * 0.5),
        y + Math.sin(ang + Math.PI) * (r * 0.5),
        x + Math.cos(ang - 2.55) * (r * 0.92),
        y + Math.sin(ang - 2.55) * (r * 0.92),
        x + Math.cos(ang - 1.05) * (r * 1.08),
        y + Math.sin(ang - 1.05) * (r * 1.08),
      ];
      g.poly(pts, true)
        .fill({ color: fillColor, alpha: 0.95 })
        .stroke({ color: rimColor, width: 2.2 });
      // Armored front chevron blade
      g.moveTo(x + Math.cos(ang + 0.9) * (r * 0.85), y + Math.sin(ang + 0.9) * (r * 0.85))
        .lineTo(x + Math.cos(ang) * (r * 1.4), y + Math.sin(ang) * (r * 1.4))
        .lineTo(x + Math.cos(ang - 0.9) * (r * 0.85), y + Math.sin(ang - 0.9) * (r * 0.85))
        .stroke({ color: isTelegraphing ? PALETTE.amberBright : PALETTE.white, width: 2.8 });
      break;
    }

    case "mortar": {
      const oct = regularPolygon(x, y, r, 8, Math.PI / 8);
      g.poly(oct, true)
        .fill({ color: PALETTE.obsidianMid, alpha: 0.96 })
        .stroke({ color: rimColor, width: 2.4 });
      g.poly(regularPolygon(x, y, r * 0.68, 8, -time * 0.6), true)
        .fill({ color: fillColor, alpha: 0.88 })
        .stroke({ color: PALETTE.obsidianDeep, width: 1.5 });
      g.circle(x, y, r * (0.28 + telegraphPulse * 0.14)).fill({
        color: isTelegraphing ? PALETTE.amberBright : rimColor,
        alpha: 0.95,
      });
      break;
    }

    case "prism": {
      const hex = regularPolygon(x, y, r * 1.04, 6, time * 0.5);
      g.poly(hex, true)
        .fill({ color: PALETTE.obsidianMid, alpha: 0.92 })
        .stroke({ color: rimColor, width: 2.4 });
      const triA = regularPolygon(x, y, r * 0.72, 3, ang);
      const triB = regularPolygon(x, y, r * 0.72, 3, ang + Math.PI);
      g.poly(triA, true).fill({ color: fillColor, alpha: 0.72 });
      g.poly(triB, true).stroke({ color: PALETTE.white, width: 1.6, alpha: 0.85 });
      g.circle(x, y, r * 0.24).fill({ color: PALETTE.white, alpha: 0.95 });
      break;
    }

    case "stalker": {
      const pts = [
        x + Math.cos(ang) * (r * 1.32),
        y + Math.sin(ang) * (r * 1.32),
        x + Math.cos(ang + 1.45) * (r * 1.18),
        y + Math.sin(ang + 1.45) * (r * 1.18),
        x + Math.cos(ang + 2.4) * (r * 0.42),
        y + Math.sin(ang + 2.4) * (r * 0.42),
        x + Math.cos(ang + Math.PI) * (r * 1.0),
        y + Math.sin(ang + Math.PI) * (r * 1.0),
        x + Math.cos(ang - 2.4) * (r * 0.42),
        y + Math.sin(ang - 2.4) * (r * 0.42),
        x + Math.cos(ang - 1.45) * (r * 1.18),
        y + Math.sin(ang - 1.45) * (r * 1.18),
      ];
      g.poly(pts, true)
        .fill({ color: fillColor, alpha: 0.92 })
        .stroke({ color: rimColor, width: 2 });
      g.circle(x + Math.cos(ang) * (r * 0.3), y + Math.sin(ang) * (r * 0.3), 3.4).fill({
        color: PALETTE.white,
        alpha: 0.95,
      });
      break;
    }

    case "weaver": {
      const spin = time * 1.2;
      const starPts: number[] = [];
      for (let i = 0; i < 8; i += 1) {
        const sr = i % 2 === 0 ? r * 1.14 : r * 0.48;
        const sa = spin + (i / 8) * Math.PI * 2;
        starPts.push(x + Math.cos(sa) * sr, y + Math.sin(sa) * sr);
      }
      g.poly(starPts, true)
        .fill({ color: fillColor, alpha: 0.9 })
        .stroke({ color: rimColor, width: 2 });
      for (let i = 0; i < 4; i += 1) {
        const a = -spin * 1.4 + (i / 4) * Math.PI * 2;
        g.circle(x + Math.cos(a) * (r * 0.95), y + Math.sin(a) * (r * 0.95), 3).fill({
          color: rimColor,
          alpha: 0.95,
        });
      }
      g.circle(x, y, r * 0.28).fill({ color: PALETTE.white, alpha: 0.92 });
      break;
    }

    case "leech": {
      const pts: number[] = [];
      for (let i = 0; i <= 5; i += 1) {
        const t = i / 5;
        const a = ang + (t - 0.5) * 2.5;
        pts.push(x + Math.cos(a) * (r * 1.1), y + Math.sin(a) * (r * 1.1));
      }
      for (let i = 5; i >= 0; i -= 1) {
        const t = i / 5;
        const a = ang + (t - 0.5) * 2.1;
        pts.push(
          x + Math.cos(a) * (r * 0.42) - Math.cos(ang) * (r * 0.2),
          y + Math.sin(a) * (r * 0.42) - Math.sin(ang) * (r * 0.2),
        );
      }
      g.poly(pts, true)
        .fill({ color: fillColor, alpha: 0.92 })
        .stroke({ color: rimColor, width: 2 });
      g.circle(x + Math.cos(ang) * (r * 0.62), y + Math.sin(ang) * (r * 0.62), 4).fill({
        color: PALETTE.white,
        alpha: 0.95,
      });
      break;
    }

    case "bulwark": {
      // Heavy hexagonal emerald-obsidian armored sentinel
      g.poly(regularPolygon(x, y, r * 1.06, 6, ang), true)
        .fill({ color: PALETTE.obsidianMid, alpha: 0.96 })
        .stroke({ color: rimColor, width: 2.8 });
      g.poly(regularPolygon(x, y, r * 0.72, 6, ang), true)
        .fill({ color: fillColor, alpha: 0.9 })
        .stroke({ color: PALETTE.obsidianDeep, width: 1.6 });

      // Subtle exposed rear core indicator inviting flanking attacks
      const rearX = x + Math.cos(ang + Math.PI) * (r * 0.66);
      const rearY = y + Math.sin(ang + Math.PI) * (r * 0.66);
      g.poly(regularPolygon(rearX, rearY, 4.6, 4, ang + Math.PI), true).fill({
        color: PALETTE.amberBright,
        alpha: 0.85,
      });
      g.circle(x, y, r * 0.24).fill({ color: PALETTE.emeraldBright, alpha: 0.92 });

      // Bright glowing directional frontal shield arc
      const shieldArc = enemy.frontShieldArc ?? 1.45;
      const startA = ang - shieldArc * 0.5;
      const endA = ang + shieldArc * 0.5;
      const shieldR = r + 9;
      const rimWhite = lerpColor(
        PALETTE.emeraldBright,
        PALETTE.white,
        0.58 + telegraphPulse * 0.25,
      );

      g.moveTo(x + Math.cos(startA) * (shieldR - 1), y + Math.sin(startA) * (shieldR - 1))
        .arc(x, y, shieldR - 1, startA, endA)
        .stroke({
          color: PALETTE.emeraldCore,
          width: 9,
          alpha: 0.24 + 0.08 * Math.sin(time * 5.2),
        });
      g.moveTo(x + Math.cos(startA) * shieldR, y + Math.sin(startA) * shieldR)
        .arc(x, y, shieldR, startA, endA)
        .stroke({
          color: PALETTE.emeraldCore,
          width: 4.4,
          alpha: 0.92,
        });
      g.moveTo(x + Math.cos(startA) * (shieldR + 2), y + Math.sin(startA) * (shieldR + 2))
        .arc(x, y, shieldR + 2, startA, endA)
        .stroke({
          color: rimWhite,
          width: 2.2,
          alpha: 0.98,
        });

      // Shield end-cap facets for crisp arc silhouette
      for (const edgeA of [startA, endA]) {
        g.moveTo(x + Math.cos(edgeA) * (r + 3), y + Math.sin(edgeA) * (r + 3))
          .lineTo(x + Math.cos(edgeA) * (shieldR + 4.5), y + Math.sin(edgeA) * (shieldR + 4.5))
          .stroke({ color: PALETTE.white, width: 2, alpha: 0.9 });
      }
      break;
    }

    case "conduit": {
      // Floating violet triple-ring summoning obelisk with orbiting rift runes
      const spin = time * (isTelegraphing ? 2.4 : 0.95);
      g.poly(regularPolygon(x, y, r * 1.18, 6, spin), true).stroke({
        color: rimColor,
        width: 1.6,
        alpha: 0.56 + telegraphPulse * 0.28,
      });
      g.poly(regularPolygon(x, y, r * 0.92, 6, -spin * 1.3), true).stroke({
        color: fillColor,
        width: 2.2,
        alpha: 0.85,
      });
      g.poly(regularPolygon(x, y, r * 0.66, 3, spin * 1.7), true).stroke({
        color: PALETTE.white,
        width: 1.4,
        alpha: 0.72,
      });

      // Central faceted obelisk spire
      const bob = Math.sin(time * 3.8) * 1.8;
      const oy = y + bob;
      const spirePts = [x, oy - r * 0.78, x + r * 0.42, oy, x, oy + r * 0.72, x - r * 0.42, oy];
      g.poly(spirePts, true)
        .fill({ color: PALETTE.obsidianMid, alpha: 0.96 })
        .stroke({ color: rimColor, width: 2.2 });
      g.poly([x, oy - r * 0.48, x + r * 0.24, oy, x, oy + r * 0.44, x - r * 0.24, oy], true).fill({
        color: fillColor,
        alpha: 0.92,
      });
      g.circle(x, oy - r * 0.08, r * (0.16 + telegraphPulse * 0.08)).fill({
        color: PALETTE.white,
        alpha: 0.98,
      });

      // Orbiting rift runes
      const runeCount = 4;
      const runeR = r * 1.12 + telegraphPulse * 4;
      for (let i = 0; i < runeCount; i += 1) {
        const a = -spin * 1.2 + (i / runeCount) * Math.PI * 2;
        const rx = x + Math.cos(a) * runeR;
        const ry = y + Math.sin(a) * runeR;
        g.poly(regularPolygon(rx, ry, 4.2, 4, a), true)
          .fill({ color: i % 2 === 0 ? PALETTE.violetBright : fillColor, alpha: 0.95 })
          .stroke({ color: PALETTE.white, width: 0.9, alpha: 0.85 });
      }
      break;
    }

    case "splitter": {
      // Twin-core cyan crystalline prism visibly bisected along a fracture seam
      const hpRatio = enemy.maxHp > 0 ? Math.max(0, Math.min(1, enemy.hp / enemy.maxHp)) : 1;
      const seamAngle = ang + Math.PI * 0.5;
      const sx = Math.cos(seamAngle);
      const sy = Math.sin(seamAngle);
      const fx = Math.cos(ang);
      const fy = Math.sin(ang);
      const gap = 2.4 + (1 - hpRatio) * 1.8 + telegraphPulse * 1.4;

      // Left crystal half
      const leftPts = [
        x - sx * gap + fx * (r * 1.12),
        y - sy * gap + fy * (r * 1.12),
        x - sx * (gap + r * 0.96) + fx * (r * 0.16),
        y - sy * (gap + r * 0.96) + fy * (r * 0.16),
        x - sx * (gap + r * 0.72) - fx * (r * 0.88),
        y - sy * (gap + r * 0.72) - fy * (r * 0.88),
        x - sx * gap - fx * (r * 1.04),
        y - sy * gap - fy * (r * 1.04),
      ];
      g.poly(leftPts, true)
        .fill({ color: PALETTE.obsidianMid, alpha: 0.94 })
        .stroke({ color: rimColor, width: 2.2 });

      // Right crystal half
      const rightPts = [
        x + sx * gap + fx * (r * 1.12),
        y + sy * gap + fy * (r * 1.12),
        x + sx * (gap + r * 0.96) + fx * (r * 0.16),
        y + sy * (gap + r * 0.96) + fy * (r * 0.16),
        x + sx * (gap + r * 0.72) - fx * (r * 0.88),
        y + sy * (gap + r * 0.72) - fy * (r * 0.88),
        x + sx * gap - fx * (r * 1.04),
        y + sy * gap - fy * (r * 1.04),
      ];
      g.poly(rightPts, true)
        .fill({ color: PALETTE.obsidianMid, alpha: 0.94 })
        .stroke({ color: rimColor, width: 2.2 });

      // Twin glowing cores foreshadowing split
      for (const side of [-1, 1]) {
        const cx = x + sx * side * (gap + r * 0.42);
        const cy = y + sy * side * (gap + r * 0.42);
        g.poly(regularPolygon(cx, cy, r * 0.34, 4, ang), true).fill({
          color: fillColor,
          alpha: 0.92,
        });
        g.circle(cx, cy, r * 0.16).fill({ color: PALETTE.white, alpha: 0.96 });
      }

      // Jagged bright fracture seam down the middle
      const z = r * 0.12;
      g.moveTo(x - fx * (r * 1.05), y - fy * (r * 1.05))
        .lineTo(x + sx * z - fx * (r * 0.35), y + sy * z - fy * (r * 0.35))
        .lineTo(x - sx * z + fx * (r * 0.25), y - sy * z + fy * (r * 0.25))
        .lineTo(x + fx * (r * 1.12), y + fy * (r * 1.12))
        .stroke({ color: PALETTE.white, width: 1.8 + telegraphPulse * 0.8, alpha: 0.95 });
      break;
    }

    case "shardling": {
      // Sleek, fast miniature cyan crystal dart
      const nose = r * 1.48;
      const fin = r * 0.92;
      const pts = [
        x + Math.cos(ang) * nose,
        y + Math.sin(ang) * nose,
        x + Math.cos(ang + 2.32) * fin,
        y + Math.sin(ang + 2.32) * fin,
        x + Math.cos(ang + Math.PI) * (r * 0.42),
        y + Math.sin(ang + Math.PI) * (r * 0.42),
        x + Math.cos(ang - 2.32) * fin,
        y + Math.sin(ang - 2.32) * fin,
      ];
      g.poly(pts, true)
        .fill({ color: fillColor, alpha: 0.94 })
        .stroke({ color: rimColor, width: 1.6 });
      g.moveTo(x - Math.cos(ang) * (r * 0.2), y - Math.sin(ang) * (r * 0.2))
        .lineTo(x + Math.cos(ang) * (r * 1.08), y + Math.sin(ang) * (r * 1.08))
        .stroke({ color: PALETTE.white, width: 1.5, alpha: 0.95 });
      break;
    }

    case "boss_archon": {
      // Counter-rotating prism halo rings
      g.poly(regularPolygon(x, y, r + 18, 6, time * 0.6), true).stroke({
        color: rimColor,
        width: 2,
        alpha: 0.55,
      });
      g.poly(regularPolygon(x, y, r + 10, 6, -time * 0.9), true).stroke({
        color: fillColor,
        width: 1.8,
        alpha: 0.72,
      });
      // Main faceted glass archon body
      g.poly(regularPolygon(x, y, r, 8, Math.PI / 8 + time * 0.2), true)
        .fill({ color: PALETTE.obsidianMid, alpha: 0.95 })
        .stroke({ color: rimColor, width: 3 });
      g.poly(regularPolygon(x, y, r * 0.68, 4, ang), true)
        .fill({ color: fillColor, alpha: 0.92 })
        .stroke({ color: PALETTE.white, width: 1.8 });
      // Orbiting prism satellites (scale with phase)
      const sats = 3 + enemy.phase;
      for (let i = 0; i < sats; i += 1) {
        const a = time * 1.4 + (i / sats) * Math.PI * 2;
        const sx = x + Math.cos(a) * (r + 18);
        const sy = y + Math.sin(a) * (r + 18);
        g.poly(regularPolygon(sx, sy, 6, 4, a), true).fill({
          color: PALETTE.white,
          alpha: 0.95,
        });
      }
      g.circle(x, y, r * (0.24 + telegraphPulse * 0.08)).fill({ color: PALETTE.white, alpha: 1 });
      break;
    }

    case "boss_colossus": {
      // Heavy outer furnace fortress
      g.poly(regularPolygon(x, y, r + 14, 12, -time * 0.25), true).stroke({
        color: PALETTE.amberCore,
        width: 2.4,
        alpha: 0.6,
      });
      // Piston armor plates
      for (let i = 0; i < 6; i += 1) {
        const a = time * 0.35 + (i / 6) * Math.PI * 2;
        const px = x + Math.cos(a) * (r * 0.92);
        const py = y + Math.sin(a) * (r * 0.92);
        g.circle(px, py, 9).fill({ color: PALETTE.obsidianLight }).stroke({
          color: rimColor,
          width: 2,
        });
      }
      g.poly(regularPolygon(x, y, r * 0.92, 8, Math.PI / 8), true)
        .fill({ color: PALETTE.obsidianMid, alpha: 0.96 })
        .stroke({ color: rimColor, width: 3.2 });
      g.poly(regularPolygon(x, y, r * 0.62, 6, -time * 0.7), true).fill({
        color: fillColor,
        alpha: 0.94,
      });
      g.circle(x, y, r * (0.34 + telegraphPulse * 0.08)).fill({
        color: PALETTE.amberBright,
        alpha: 0.98,
      });
      break;
    }

    case "boss_singularity": {
      // Warped accretion halo
      g.ellipse(x, y, r + 26, r * 0.68).stroke({ color: fillColor, width: 2.4, alpha: 0.65 });
      g.circle(x, y, r + 16).stroke({
        color: rimColor,
        width: 1.5,
        alpha: 0.45,
      });
      // Abyssal event horizon core
      g.circle(x, y, r)
        .fill({ color: 0x05020b, alpha: 0.98 })
        .stroke({ color: rimColor, width: 3.4 });
      g.circle(x, y, r * (0.76 + telegraphPulse * 0.06)).stroke({
        color: PALETTE.white,
        width: 1.8,
        alpha: 0.92,
      });
      // Orbiting lensing shards
      const shards = 4 + enemy.phase;
      for (let i = 0; i < shards; i += 1) {
        const a = time * (1.2 + enemy.phase * 0.2) + (i / shards) * Math.PI * 2;
        const sx = x + Math.cos(a) * (r + 18);
        const sy = y + Math.sin(a) * (r + 14);
        g.poly(regularPolygon(sx, sy, 7, 3, a + Math.PI * 0.5), true).fill({
          color: i % 2 === 0 ? PALETTE.cyanBright : rimColor,
          alpha: 0.95,
        });
      }
      g.circle(x, y, r * 0.28).fill({ color: fillColor, alpha: 0.85 });
      break;
    }
  }

  // Boss or enemy shield ring
  if (enemy.shield > 0) {
    g.poly(regularPolygon(x, y, r + 7, 6, -time * 0.8), true).stroke({
      color: PALETTE.cyanBright,
      width: 2.2,
      alpha: 0.78,
    });
  }

  // Status badges: Fracture (cracked violet ring), Scorch (amber ember pips), Stasis (frozen cyan hex)
  if (enemy.statuses.fracture > 0) {
    const fr = r + 5;
    const pts: number[] = [];
    for (let i = 0; i < 10; i += 1) {
      const a = (i / 10) * Math.PI * 2;
      const rad = i % 2 === 0 ? fr + 3 : fr - 2;
      pts.push(x + Math.cos(a) * rad, y + Math.sin(a) * rad);
    }
    g.poly(pts, true).stroke({ color: PALETTE.violetCore, width: 1.8, alpha: 0.9 });
  }

  if (enemy.statuses.stasis > 0) {
    g.poly(regularPolygon(x, y, r + 9, 6, 0), true)
      .fill({ color: PALETTE.cyanBright, alpha: 0.14 })
      .stroke({ color: PALETTE.cyanBright, width: 2, alpha: 0.92 });
  }

  if (enemy.statuses.scorch > 0) {
    const count = Math.min(6, Math.max(1, enemy.statuses.scorchStacks));
    for (let i = 0; i < count; i += 1) {
      const a = time * 3.8 + (i / count) * Math.PI * 2;
      const ex = x + Math.cos(a) * (r + 4);
      const ey = y + Math.sin(a) * (r + 4) - ((time * 18 + i * 5) % 8);
      g.circle(ex, ey, 2.7).fill({ color: PALETTE.amberCore, alpha: 0.95 });
    }
  }

  // Health bar + boss phase pips
  const barW = enemy.isBoss ? Math.max(96, r * 2.4) : Math.max(34, r * 1.9);
  const barH = enemy.isBoss ? 7 : 4.5;
  const bx = x - barW * 0.5;
  const by = y - r - (enemy.isBoss ? 28 : 16);
  const ratio = enemy.maxHp > 0 ? Math.max(0, Math.min(1, enemy.hp / enemy.maxHp)) : 0;

  hpG.roundRect(bx - 1, by - 1, barW + 2, barH + 2, 2.5).fill({
    color: PALETTE.obsidianDeep,
    alpha: 0.85,
  });
  if (ratio > 0) {
    hpG.roundRect(bx, by, barW * ratio, barH, 2).fill({
      color: enemy.isBoss ? rimColor : enemy.isElite ? PALETTE.gold : baseColor,
      alpha: 0.95,
    });
  }
  if (enemy.shield > 0) {
    const shieldRatio = Math.min(1, enemy.shield / Math.max(1, enemy.maxHp * 0.4));
    hpG.roundRect(bx, by - 3.5, barW * shieldRatio, 2.2, 1).fill({
      color: PALETTE.cyanBright,
      alpha: 0.92,
    });
  }

  if (enemy.isBoss) {
    const maxPhases = 3;
    for (let i = 0; i < maxPhases; i += 1) {
      const px = bx + barW * 0.5 + (i - 1) * 12;
      const py = by - 9;
      const active = i < 4 - enemy.phase;
      hpG
        .poly([px, py - 4, px + 4, py, px, py + 4, px - 4, py], true)
        .fill({ color: active ? PALETTE.amberBright : PALETTE.obsidianLight, alpha: 0.95 })
        .stroke({ color: active ? PALETTE.white : PALETTE.slateText, width: 1 });
    }
  }
}

const PIXEL_FIRE = 0xe05828;

/**
 * Crisp 16-bit pixel overlay drawn over pooled enemy/boss sprites.
 * Keeps HP/shield bars, elite brackets, status badges, and Bulwark shield arc razor-sharp.
 */
export function drawEnemySpriteOverlay(
  g: Graphics,
  hpG: Graphics,
  enemy: EnemyEntity,
  time: number,
): void {
  const { radius: r, facingAngle: ang } = enemy;
  const x = Math.round(enemy.x);
  const y = Math.round(enemy.y);
  const isTelegraphing = enemy.aiState === "telegraph";
  const blinkStep = Math.floor(time * 8) % 2;

  // Elite golden pixel corner brackets
  if (enemy.isElite) {
    const br = Math.round(r + 6 + (Math.floor(time * 4) % 2));
    const arm = 7;
    const drawBracket = (sx: number, sy: number): void => {
      const cx = x + sx * br;
      const cy = y + sy * br;
      const hx = sx > 0 ? cx - arm : cx;
      const vx = sx > 0 ? cx - 2 : cx;
      const hy = sy > 0 ? cy - 2 : cy;
      const vy = sy > 0 ? cy - arm : cy;
      // 1px ink outline backing
      g.rect(hx - 1, hy - 1, arm + 2, 4).fill({ color: PALETTE.obsidianDeep });
      g.rect(vx - 1, vy - 1, 4, arm + 2).fill({ color: PALETTE.obsidianDeep });
      // Gold pixel arms
      g.rect(hx, hy, arm, 2).fill({ color: PALETTE.gold });
      g.rect(vx, vy, 2, arm).fill({ color: PALETTE.gold });
    };
    drawBracket(-1, -1);
    drawBracket(1, -1);
    drawBracket(-1, 1);
    drawBracket(1, 1);
  }

  // Hit-flash crisp cream spark cross
  if (enemy.hitFlash > 0.04) {
    const fr = Math.round(r * 0.65);
    g.rect(x - 2, y - fr, 4, fr * 2).fill({ color: PALETTE.white, alpha: 0.72 });
    g.rect(x - fr, y - 2, fr * 2, 4).fill({ color: PALETTE.white, alpha: 0.72 });
  }

  // Bulwark directional green riot shield arc + exposed rear flank pip
  if (enemy.archetypeId === "bulwark") {
    const shieldArc = enemy.frontShieldArc ?? 1.45;
    const startA = ang - shieldArc * 0.5;
    const endA = ang + shieldArc * 0.5;
    const shieldR = Math.round(r + 10);

    // Ink backing arc
    g.moveTo(x + Math.cos(startA) * shieldR, y + Math.sin(startA) * shieldR)
      .arc(x, y, shieldR, startA, endA)
      .stroke({ color: PALETTE.obsidianDeep, width: 9, alpha: 0.95 });
    // Iron core arc
    g.moveTo(x + Math.cos(startA) * shieldR, y + Math.sin(startA) * shieldR)
      .arc(x, y, shieldR, startA, endA)
      .stroke({ color: PALETTE.emeraldCore, width: 5, alpha: 0.96 });
    // Bright emerald rim highlight
    g.moveTo(x + Math.cos(startA) * (shieldR + 1), y + Math.sin(startA) * (shieldR + 1))
      .arc(x, y, shieldR + 1, startA, endA)
      .stroke({ color: PALETTE.emeraldBright, width: 2, alpha: 1 });

    // Chunky square end-caps
    for (const edgeA of [startA, endA]) {
      const ex = Math.round(x + Math.cos(edgeA) * shieldR);
      const ey = Math.round(y + Math.sin(edgeA) * shieldR);
      g.rect(ex - 4, ey - 4, 8, 8).fill({ color: PALETTE.obsidianDeep });
      g.rect(ex - 3, ey - 3, 6, 6).fill({ color: PALETTE.white });
    }

    // Rear flank weakspot pixel marker
    const rearX = Math.round(x + Math.cos(ang + Math.PI) * (r + 5));
    const rearY = Math.round(y + Math.sin(ang + Math.PI) * (r + 5));
    g.rect(rearX - 4, rearY - 4, 8, 8).fill({ color: PALETTE.obsidianDeep });
    g.rect(rearX - 3, rearY - 3, 6, 6).fill({ color: PALETTE.amberBright });
  }

  // Enemy shield barrier ring
  if (enemy.shield > 0) {
    const sr = Math.round(r + 8);
    g.poly(regularPolygon(x, y, sr, 8, Math.PI / 8), true).stroke({
      color: PALETTE.obsidianDeep,
      width: 4,
      alpha: 0.75,
    });
    g.poly(regularPolygon(x, y, sr, 8, Math.PI / 8), true).stroke({
      color: PALETTE.cyanCore,
      width: 2,
      alpha: 0.9,
    });
    g.poly(regularPolygon(x, y, sr - 1, 8, Math.PI / 8), true).stroke({
      color: PALETTE.cyanBright,
      width: 1,
      alpha: 0.85,
    });
  }

  // Status overlays around sprite body
  if (enemy.statuses.fracture > 0) {
    const fr = Math.round(r + 4);
    for (let i = 0; i < 4; i += 1) {
      const sx = i % 2 === 0 ? -1 : 1;
      const sy = i < 2 ? -1 : 1;
      const px = x + sx * fr;
      const py = y + sy * fr;
      g.rect(px - 3, py - 3, 6, 6).fill({ color: PALETTE.obsidianDeep });
      g.rect(px - 2, py - 2, 4, 4).fill({ color: PALETTE.violetCore });
    }
  }

  if (enemy.statuses.stasis > 0) {
    const sr = Math.round(r + 6);
    g.rect(x - sr, y - sr, sr * 2, sr * 2)
      .fill({ color: PALETTE.cyanCore, alpha: 0.14 })
      .stroke({ color: PALETTE.cyanBright, width: 2, alpha: 0.92 });
    // Corner ice glint pixels
    g.rect(x - sr - 1, y - sr - 1, 5, 5).fill({ color: PALETTE.white });
    g.rect(x + sr - 4, y + sr - 4, 5, 5).fill({ color: PALETTE.cyanBright });
  }

  if (enemy.statuses.scorch > 0) {
    const count = Math.min(5, Math.max(1, enemy.statuses.scorchStacks));
    for (let i = 0; i < count; i += 1) {
      const a = time * 3.6 + (i / count) * Math.PI * 2;
      const ex = Math.round(x + Math.cos(a) * (r + 4));
      const ey = Math.round(y + Math.sin(a) * (r + 4) - ((time * 22 + i * 7) % 10));
      g.rect(ex - 3, ey - 3, 6, 6).fill({ color: PALETTE.obsidianDeep });
      g.rect(ex - 2, ey - 2, 4, 4).fill({
        color: (i + blinkStep) % 2 === 0 ? PIXEL_FIRE : PALETTE.amberBright,
      });
    }
  }

  // Telegraph crisp pixel danger corners when winding up
  if (isTelegraphing) {
    const tr = Math.round(r + 5 + blinkStep * 2);
    const tc = blinkStep === 0 ? PALETTE.crimsonBright : PALETTE.amberBright;
    g.rect(x - 2, y - tr - 4, 4, 4).fill({ color: tc });
    g.rect(x - 2, y + tr, 4, 4).fill({ color: tc });
    g.rect(x - tr - 4, y - 2, 4, 4).fill({ color: tc });
    g.rect(x + tr, y - 2, 4, 4).fill({ color: tc });
  }

  // Crisp 1px-ink-bordered pixel HP / shield bar
  const barW = enemy.isBoss ? Math.max(96, Math.round(r * 2.4)) : Math.max(36, Math.round(r * 1.9));
  const barH = enemy.isBoss ? 8 : 5;
  const bx = Math.round(x - barW * 0.5);
  const by = Math.round(y - r - (enemy.isBoss ? 28 : 18));
  const ratio = enemy.maxHp > 0 ? Math.max(0, Math.min(1, enemy.hp / enemy.maxHp)) : 0;

  // 1px ink border + dark track
  hpG.rect(bx - 1, by - 1, barW + 2, barH + 2).fill({ color: PALETTE.obsidianDeep });
  hpG.rect(bx, by, barW, barH).fill({ color: PALETTE.obsidianSurface });

  if (ratio > 0) {
    const fillW = Math.max(1, Math.round(barW * ratio));
    const fillCol = enemy.isBoss
      ? PALETTE.amberBright
      : enemy.isElite
        ? PALETTE.gold
        : PALETTE.crimsonCore;
    hpG.rect(bx, by, fillW, barH).fill({ color: fillCol });
    hpG.rect(bx, by, fillW, 1).fill({ color: PALETTE.white, alpha: 0.45 });
  }

  if (enemy.shield > 0) {
    const shieldRatio = Math.min(1, enemy.shield / Math.max(1, enemy.maxHp * 0.4));
    const shW = Math.max(2, Math.round(barW * shieldRatio));
    hpG.rect(bx - 1, by - 5, barW + 2, 4).fill({ color: PALETTE.obsidianDeep });
    hpG.rect(bx, by - 4, shW, 2).fill({ color: PALETTE.cyanBright });
  }

  // Status badge pixels immediately to the right of the HP bar
  let badgeX = bx + barW + 3;
  const badgeY = by + Math.floor((barH - 5) * 0.5);
  if (enemy.statuses.fracture > 0) {
    hpG.rect(badgeX - 1, badgeY - 1, 7, 7).fill({ color: PALETTE.obsidianDeep });
    hpG.rect(badgeX, badgeY, 5, 5).fill({ color: PALETTE.violetCore });
    badgeX += 7;
  }
  if (enemy.statuses.scorch > 0) {
    hpG.rect(badgeX - 1, badgeY - 1, 7, 7).fill({ color: PALETTE.obsidianDeep });
    hpG.rect(badgeX, badgeY, 5, 5).fill({ color: PIXEL_FIRE });
    badgeX += 7;
  }
  if (enemy.statuses.stasis > 0) {
    hpG.rect(badgeX - 1, badgeY - 1, 7, 7).fill({ color: PALETTE.obsidianDeep });
    hpG.rect(badgeX, badgeY, 5, 5).fill({ color: PALETTE.cyanBright });
  }

  // Boss phase pips (chunky ink-bordered squares)
  if (enemy.isBoss) {
    const maxPhases = 3;
    const pipY = by - (enemy.shield > 0 ? 15 : 11);
    for (let i = 0; i < maxPhases; i += 1) {
      const px = Math.round(bx + barW * 0.5 + (i - 1) * 12) - 4;
      const active = i < 4 - enemy.phase;
      hpG.rect(px - 1, pipY - 1, 8, 8).fill({ color: PALETTE.obsidianDeep });
      hpG.rect(px, pipY, 6, 6).fill({
        color: active ? PALETTE.amberBright : PALETTE.obsidianLight,
      });
      if (active) {
        hpG.rect(px, pipY, 2, 2).fill({ color: PALETTE.white });
      }
    }
  }
}
