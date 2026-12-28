import type { ElementType } from "../sim/types";

export const PALETTE = {
  obsidianDeep: 0x110e17,
  obsidianMid: 0x262333,
  obsidianSurface: 0x1f1c29,
  obsidianLight: 0x343044,
  borderOuter: 0x48445c,
  borderGlowCyan: 0x4ec5d4,
  cyanBright: 0xa6f0f0,
  cyanCore: 0x4ec5d4,
  cyanDeep: 0x246b8a,
  amberBright: 0xfae166,
  amberCore: 0xe69c2e,
  amberDeep: 0x9e5a1d,
  crimsonBright: 0xff8589,
  crimsonCore: 0xd63244,
  crimsonDeep: 0x2a191a,
  violetBright: 0xe8e0cf,
  violetCore: 0x9b4dca,
  emeraldBright: 0x9de66e,
  emeraldCore: 0x48a842,
  white: 0xfff8eb,
  slateText: 0x76708a,
  gold: 0xfae166,
} as const;

const ELEMENT_COLORS: Record<ElementType, number> = {
  chrono: 0x4ec5d4,
  pyro: 0xe05828,
  aegis: 0x48a842,
  kinetic: 0xfae166,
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
