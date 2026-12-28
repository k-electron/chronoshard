import type { ElementType } from "../sim/types";

export const PALETTE = {
  obsidianDeep: 0x070a12,
  obsidianMid: 0x0d1526,
  obsidianSurface: 0x101a2e,
  obsidianLight: 0x192844,
  borderOuter: 0x1e3a5f,
  borderGlowCyan: 0x38bdf8,
  cyanBright: 0x67e8f9,
  cyanCore: 0x22d3ee,
  cyanDeep: 0x0891b2,
  amberBright: 0xfde68a,
  amberCore: 0xf59e0b,
  amberDeep: 0xd97706,
  crimsonBright: 0xfda4af,
  crimsonCore: 0xf43f5e,
  crimsonDeep: 0xbe123c,
  violetBright: 0xe9d5ff,
  violetCore: 0xa855f7,
  emeraldBright: 0x6ee7b7,
  emeraldCore: 0x10b981,
  white: 0xf8fafc,
  slateText: 0x94a3b8,
  gold: 0xfbbf24,
} as const;

const ELEMENT_COLORS: Record<ElementType, number> = {
  chrono: 0x38bdf8,
  pyro: 0xf97316,
  aegis: 0x10b981,
  kinetic: 0xfde68a,
};

export function parseHexColor(color: string, fallback: number = PALETTE.cyanCore): number {
  if (color.length === 7 && color.startsWith("#")) {
    const parsed = Number.parseInt(color.slice(1), 16);
    return Number.isNaN(parsed) ? fallback : parsed;
  }
  if (color.length === 4 && color.startsWith("#")) {
    const r = color[1] ?? "f";
    const g = color[2] ?? "f";
    const b = color[3] ?? "f";
    const parsed = Number.parseInt(`${r}${r}${g}${g}${b}${b}`, 16);
    return Number.isNaN(parsed) ? fallback : parsed;
  }
  return fallback;
}

export function getElementColor(element: ElementType): number {
  return ELEMENT_COLORS[element];
}

export function lerpColor(a: number, b: number, t: number): number {
  const k = Math.max(0, Math.min(1, t));
  const ar = (a >> 16) & 0xff;
  const ag = (a >> 8) & 0xff;
  const ab = a & 0xff;
  const br = (b >> 16) & 0xff;
  const bg = (b >> 8) & 0xff;
  const bb = b & 0xff;
  const rr = Math.round(ar + (br - ar) * k);
  const rg = Math.round(ag + (bg - ag) * k);
  const rb = Math.round(ab + (bb - ab) * k);
  return (rr << 16) | (rg << 8) | rb;
}

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function expSmooth(current: number, target: number, rate: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-rate * dt));
}
