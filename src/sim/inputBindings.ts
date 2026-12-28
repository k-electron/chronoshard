import type { ActionId, KeyBindingMap } from "./types";

export interface ActionMeta {
  readonly label: string;
  readonly group: "movement" | "combat" | "interface";
  readonly gamepadGlyph: string;
}

export const ACTION_ORDER: readonly ActionId[] = [
  "moveUp",
  "moveDown",
  "moveLeft",
  "moveRight",
  "dash",
  "cast1",
  "cast2",
  "cast3",
  "cast4",
  "cycleHand",
  "codex",
  "deck",
  "mute",
];

export const ACTION_META: Record<ActionId, ActionMeta> = {
  moveUp: { label: "Move Up", group: "movement", gamepadGlyph: "L↑" },
  moveDown: { label: "Move Down", group: "movement", gamepadGlyph: "L↓" },
  moveLeft: { label: "Move Left", group: "movement", gamepadGlyph: "L←" },
  moveRight: { label: "Move Right", group: "movement", gamepadGlyph: "L→" },
  dash: { label: "Phase Dash", group: "combat", gamepadGlyph: "A/RB" },
  cast1: { label: "Cast Slot 1", group: "combat", gamepadGlyph: "X" },
  cast2: { label: "Cast Slot 2", group: "combat", gamepadGlyph: "Y" },
  cast3: { label: "Cast Slot 3", group: "combat", gamepadGlyph: "B" },
  cast4: { label: "Cast Slot 4", group: "combat", gamepadGlyph: "LB" },
  cycleHand: { label: "Cycle Hand", group: "combat", gamepadGlyph: "LT" },
  codex: { label: "Prism Codex", group: "interface", gamepadGlyph: "VIEW" },
  deck: { label: "Deck Viewer", group: "interface", gamepadGlyph: "D↑" },
  mute: { label: "Mute Audio", group: "interface", gamepadGlyph: "D↓" },
};

export const DEFAULT_KEY_BINDINGS: KeyBindingMap = {
  moveUp: "KeyW",
  moveDown: "KeyS",
  moveLeft: "KeyA",
  moveRight: "KeyD",
  dash: "Space",
  cast1: "Digit1",
  cast2: "Digit2",
  cast3: "Digit3",
  cast4: "Digit4",
  cycleHand: "KeyR",
  codex: "KeyC",
  deck: "Tab",
  mute: "KeyM",
};

const VALID_CODE_REGEX = /^[A-Za-z0-9]{1,24}$/;

export function isValidKeyCode(code: unknown): code is string {
  return typeof code === "string" && VALID_CODE_REGEX.test(code) && code !== "Escape";
}

/**
 * Resolve partial user key-binding overrides onto DEFAULT_KEY_BINDINGS,
 * skipping invalid codes, reserved Escape, and duplicates.
 */
export function resolveKeyBindings(overrides?: Partial<Record<ActionId, string>>): KeyBindingMap {
  const resolved: KeyBindingMap = { ...DEFAULT_KEY_BINDINGS };
  if (!overrides) return resolved;

  const used = new Set<string>();
  // Apply valid non-conflicting overrides first
  for (const action of ACTION_ORDER) {
    const candidate = overrides[action];
    if (candidate !== undefined && isValidKeyCode(candidate) && !used.has(candidate)) {
      resolved[action] = candidate;
      used.add(candidate);
    }
  }
  // Ensure any actions whose default collided with an override get filled cleanly
  for (const action of ACTION_ORDER) {
    const candidate = overrides[action];
    if (candidate !== undefined && isValidKeyCode(candidate) && resolved[action] === candidate) {
      continue;
    }
    const defCode = DEFAULT_KEY_BINDINGS[action];
    if (!used.has(defCode)) {
      resolved[action] = defCode;
      used.add(defCode);
    } else {
      // Find a free fallback from unused defaults so zero duplicates remain
      for (const fallbackAction of ACTION_ORDER) {
        const fb = DEFAULT_KEY_BINDINGS[fallbackAction];
        if (!used.has(fb)) {
          resolved[action] = fb;
          used.add(fb);
          break;
        }
      }
    }
  }

  return resolved;
}

export type RebindResult =
  | { ok: true; bindings: KeyBindingMap; swappedWith?: ActionId }
  | { ok: false; reason: string };

/**
 * Rebind `action` to `newCode`, refusing reserved Escape and swapping with any conflicting action.
 */
export function rebindAction(
  bindings: KeyBindingMap,
  action: ActionId,
  newCode: string,
): RebindResult {
  if (newCode === "Escape") {
    return { ok: false, reason: "Escape is reserved for Pause / Back" };
  }
  if (!isValidKeyCode(newCode)) {
    return { ok: false, reason: "Unsupported key code" };
  }

  const next: KeyBindingMap = { ...bindings };
  const prevCode = next[action];
  if (prevCode === newCode) {
    return { ok: true, bindings: next };
  }

  let swappedWith: ActionId | undefined;
  for (const other of ACTION_ORDER) {
    if (other !== action && next[other] === newCode) {
      next[other] = prevCode;
      swappedWith = other;
      break;
    }
  }
  next[action] = newCode;
  return { ok: true, bindings: next, swappedWith };
}

/**
 * Headless audit guaranteeing every action has a valid, unique, non-Escape binding.
 */
export function auditKeyBindings(bindings: KeyBindingMap): { ok: boolean; problems: string[] } {
  const problems: string[] = [];
  const seen = new Map<string, ActionId>();

  for (const action of ACTION_ORDER) {
    const code = bindings[action];
    if (!code || code.length === 0) {
      problems.push(`${action}: missing binding`);
      continue;
    }
    if (code === "Escape") {
      problems.push(`${action}: cannot bind reserved Escape`);
      continue;
    }
    if (!isValidKeyCode(code)) {
      problems.push(`${action}: invalid code "${code}"`);
      continue;
    }
    const existing = seen.get(code);
    if (existing) {
      problems.push(`${action} and ${existing} share "${code}"`);
    } else {
      seen.set(code, action);
    }
  }

  return { ok: problems.length === 0, problems };
}

/**
 * Apply a radial deadzone and response curve to a 2D analog stick vector.
 * Prevents diagonal clipping and returns {0,0} safely for invalid parameters.
 */
export function applyRadialDeadzone(
  x: number,
  y: number,
  deadzone = 0.2,
  curve = 1.15,
): { x: number; y: number } {
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(deadzone) ||
    !Number.isFinite(curve) ||
    deadzone < 0 ||
    deadzone >= 1 ||
    curve <= 0
  ) {
    return { x: 0, y: 0 };
  }
  const mag = Math.hypot(x, y);
  if (mag <= deadzone) {
    return { x: 0, y: 0 };
  }
  const scaled = Math.min(1, (mag - deadzone) / (1 - deadzone));
  const curved = scaled ** curve;
  return {
    x: (x / mag) * curved,
    y: (y / mag) * curved,
  };
}

/**
 * Convert a KeyboardEvent.code string into a compact, readable HUD badge label.
 */
export function formatKeyCodeLabel(code: string): string {
  if (code.startsWith("Key") && code.length === 4) {
    return code.slice(3).toUpperCase();
  }
  if (code.startsWith("Digit") && code.length === 6) {
    return code.slice(5);
  }
  switch (code) {
    case "Space":
      return "SPACE";
    case "ShiftLeft":
    case "ShiftRight":
      return "SHIFT";
    case "ControlLeft":
    case "ControlRight":
      return "CTRL";
    case "AltLeft":
    case "AltRight":
      return "ALT";
    case "Tab":
      return "TAB";
    case "Enter":
      return "ENTER";
    case "Backspace":
      return "BKSP";
    case "ArrowUp":
      return "↑";
    case "ArrowDown":
      return "↓";
    case "ArrowLeft":
      return "←";
    case "ArrowRight":
      return "→";
    case "Backquote":
      return "`";
    case "Minus":
      return "-";
    case "Equal":
      return "=";
    case "BracketLeft":
      return "[";
    case "BracketRight":
      return "]";
    case "Semicolon":
      return ";";
    case "Quote":
      return "'";
    case "Comma":
      return ",";
    case "Period":
      return ".";
    case "Slash":
      return "/";
    default:
      return code.slice(0, 6).toUpperCase();
  }
}
