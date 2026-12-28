import {
  DEFAULT_KEY_BINDINGS,
  applyRadialDeadzone,
  resolveKeyBindings,
} from "../sim/inputBindings.js";
import type { ActionId, InputState, KeyBindingMap } from "../sim/types.js";

const STALE_INPUT_MS = 1200;
const MAX_CAST_QUEUE = 4;
const VIRTUAL_AIM_MIN_DIST = 110;
const VIRTUAL_AIM_RANGE = 120;
const VIRTUAL_AIM_SMOOTH_RATE = 18;
const POINTER_SWITCH_THRESHOLD_PX = 2;

export type InputDevice = "keyboard" | "gamepad" | "touch";

interface BufferedPress {
  readonly at: number;
  seen: boolean;
}

interface BufferedCastPress extends BufferedPress {
  readonly slot: number;
}

interface RebindCapture {
  readonly onCapture: (code: string) => void;
  readonly onCancel: () => void;
}

interface GamepadSample {
  readonly connected: boolean;
  readonly moveX: number;
  readonly moveY: number;
  readonly aimX: number;
  readonly aimY: number;
  readonly dashPressed: boolean;
  readonly cyclePressed: boolean;
  readonly firePressed: boolean;
  readonly castSlots: number[];
  readonly pausePressed: boolean;
  readonly anyCombatActivity: boolean;
}

export interface InputControllerOptions {
  readonly isCombatActive: () => boolean;
  readonly isPaused: () => boolean;
  readonly onPauseToggle: () => void;
  readonly onMuteToggle: () => void;
  readonly onCodexToggle?: () => void;
  readonly onDeckToggle?: () => void;
  readonly onFirstInput?: () => void;
  readonly onSelectSlotChange?: (slot: number | null) => void;
  readonly getPlayerWorldPos?: () => { x: number; y: number } | null;
  readonly onInputDeviceChange?: (device: InputDevice) => void;
  readonly screenToWorld: (clientX: number, clientY: number) => { x: number; y: number };
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

function isTouchControlsTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest("#touch-controls-layer") !== null;
}

function isButtonDown(button: GamepadButton | undefined): boolean {
  return Boolean(button && (button.pressed || button.value > 0.5));
}

function getActiveGamepad(): Gamepad | null {
  if (typeof navigator === "undefined" || typeof navigator.getGamepads !== "function") {
    return null;
  }
  try {
    const pads = navigator.getGamepads();
    for (const pad of pads) {
      if (pad?.connected) return pad;
    }
    return null;
  } catch {
    return null;
  }
}

export class InputController {
  private readonly opts: InputControllerOptions;
  private readonly heldKeys = new Set<string>();
  private canvasEl: HTMLElement | null = null;
  private bindings: KeyBindingMap = { ...DEFAULT_KEY_BINDINGS };
  private lastInputDevice: InputDevice = "keyboard";
  private rebindCapture: RebindCapture | null = null;

  private pointerClientX = window.innerWidth * 0.5;
  private pointerClientY = window.innerHeight * 0.5;
  private virtualAimOffset: { x: number; y: number } = { x: 180, y: 0 };
  private virtualMoveX = 0;
  private virtualMoveY = 0;
  private virtualAimX = 0;
  private virtualAimY = 0;
  private virtualAimActive = false;
  private lastVirtualAimMs = 0;
  private prevGamepadButtons: boolean[] = [];
  private lastSampleMs = 0;

  private dashPending: BufferedPress | null = null;
  private cyclePending: BufferedPress | null = null;
  private castQueue: BufferedCastPress[] = [];
  private firePending: BufferedPress | null = null;
  private selectedSlot: number | null = null;

  private readonly onKeyDownBound: (e: KeyboardEvent) => void;
  private readonly onKeyUpBound: (e: KeyboardEvent) => void;
  private readonly onPointerMoveBound: (e: PointerEvent) => void;
  private readonly onPointerDownBound: (e: PointerEvent) => void;
  private readonly onBlurBound: () => void;
  private readonly onVisibilityBound: () => void;

  constructor(opts: InputControllerOptions) {
    this.opts = opts;
    this.onKeyDownBound = this.handleKeyDown.bind(this);
    this.onKeyUpBound = this.handleKeyUp.bind(this);
    this.onPointerMoveBound = this.handlePointerMove.bind(this);
    this.onPointerDownBound = this.handlePointerDown.bind(this);
    this.onBlurBound = this.clearAll.bind(this);
    this.onVisibilityBound = () => {
      if (document.hidden) this.clearAll();
    };
  }

  public attach(canvasEl: HTMLElement): void {
    this.detach();
    this.canvasEl = canvasEl;
    window.addEventListener("keydown", this.onKeyDownBound);
    window.addEventListener("keyup", this.onKeyUpBound);
    window.addEventListener("pointermove", this.onPointerMoveBound);
    window.addEventListener("blur", this.onBlurBound);
    document.addEventListener("visibilitychange", this.onVisibilityBound);
    canvasEl.addEventListener("pointerdown", this.onPointerDownBound);
  }

  public detach(): void {
    window.removeEventListener("keydown", this.onKeyDownBound);
    window.removeEventListener("keyup", this.onKeyUpBound);
    window.removeEventListener("pointermove", this.onPointerMoveBound);
    window.removeEventListener("blur", this.onBlurBound);
    document.removeEventListener("visibilitychange", this.onVisibilityBound);
    if (this.canvasEl) {
      this.canvasEl.removeEventListener("pointerdown", this.onPointerDownBound);
      this.canvasEl = null;
    }
    this.cancelRebindCapture();
    this.clearAll();
  }

  public setBindings(overrides?: Partial<Record<ActionId, string>>): void {
    this.bindings = resolveKeyBindings(overrides);
  }

  public getBindings(): KeyBindingMap {
    return { ...this.bindings };
  }

  public getInputDevice(): InputDevice {
    return this.lastInputDevice;
  }

  public startRebindCapture(onCapture: (code: string) => void, onCancel: () => void): void {
    this.cancelRebindCapture();
    this.rebindCapture = { onCapture, onCancel };
  }

  public cancelRebindCapture(): void {
    const pending = this.rebindCapture;
    this.rebindCapture = null;
    pending?.onCancel();
  }

  public isCapturingRebind(): boolean {
    return this.rebindCapture !== null;
  }

  public clearAll(): void {
    this.heldKeys.clear();
    this.virtualMoveX = 0;
    this.virtualMoveY = 0;
    this.virtualAimX = 0;
    this.virtualAimY = 0;
    this.virtualAimActive = false;
    this.lastVirtualAimMs = 0;
    this.dashPending = null;
    this.cyclePending = null;
    this.castQueue = [];
    this.firePending = null;
  }

  public setVirtualMove(x: number, y: number): void {
    const safeX = Number.isFinite(x) ? x : 0;
    const safeY = Number.isFinite(y) ? y : 0;
    const mag = Math.hypot(safeX, safeY);
    if (mag > 1) {
      this.virtualMoveX = safeX / mag;
      this.virtualMoveY = safeY / mag;
    } else {
      this.virtualMoveX = safeX;
      this.virtualMoveY = safeY;
    }
    if (mag > 0) {
      this.setInputDevice("touch");
      this.opts.onFirstInput?.();
    }
  }

  public setVirtualAim(x: number, y: number, active: boolean): void {
    const safeX = Number.isFinite(x) ? x : 0;
    const safeY = Number.isFinite(y) ? y : 0;
    const mag = Math.hypot(safeX, safeY);
    if (active && mag > 0) {
      if (mag > 1) {
        this.virtualAimX = safeX / mag;
        this.virtualAimY = safeY / mag;
      } else {
        this.virtualAimX = safeX;
        this.virtualAimY = safeY;
      }
      this.virtualAimActive = true;
      const now = performance.now();
      const dt =
        this.lastVirtualAimMs > 0
          ? Math.min(0.1, Math.max(0, (now - this.lastVirtualAimMs) / 1000))
          : 0;
      const isInitial = this.lastVirtualAimMs === 0;
      this.lastVirtualAimMs = now;
      if (isInitial || dt > 0) {
        this.smoothVirtualAimOffset(this.virtualAimX, this.virtualAimY, isInitial ? 0 : dt);
      }
      this.setInputDevice("touch");
      this.opts.onFirstInput?.();
    } else {
      this.virtualAimX = 0;
      this.virtualAimY = 0;
      this.virtualAimActive = false;
      this.lastVirtualAimMs = 0;
    }
  }

  public triggerVirtualDash(): void {
    if (!this.opts.isCombatActive() || this.opts.isPaused()) return;
    this.setInputDevice("touch");
    this.dashPending = { at: performance.now(), seen: false };
    this.opts.onFirstInput?.();
  }

  public triggerVirtualFire(): void {
    if (!this.opts.isCombatActive() || this.opts.isPaused()) return;
    this.setInputDevice("touch");
    this.firePending = { at: performance.now(), seen: false };
    this.opts.onFirstInput?.();
  }

  public triggerVirtualCycle(): void {
    if (!this.opts.isCombatActive() || this.opts.isPaused()) return;
    this.setInputDevice("touch");
    this.queueCycleHand();
  }

  public triggerVirtualCast(slot: number): void {
    if (!this.opts.isCombatActive() || this.opts.isPaused()) return;
    if (!Number.isInteger(slot) || slot < 0 || slot > 3) return;
    this.setInputDevice("touch");
    this.queueCastSlot(slot);
  }

  public queueCycleHand(): void {
    if (!this.opts.isCombatActive() || this.opts.isPaused()) return;
    this.cyclePending = { at: performance.now(), seen: false };
    this.opts.onFirstInput?.();
  }

  public setSelectedSlot(slot: number | null): void {
    this.selectedSlot = slot;
    this.opts.onSelectSlotChange?.(slot);
  }

  public getSelectedSlot(): number | null {
    return this.selectedSlot;
  }

  public queueCastSlot(slot: number): void {
    if (!this.opts.isCombatActive() || this.opts.isPaused()) return;
    if (slot < 0 || slot > 3) return;
    if (this.castQueue.length >= MAX_CAST_QUEUE) {
      this.castQueue.shift();
    }
    this.castQueue.push({ slot, at: performance.now(), seen: false });
    this.opts.onFirstInput?.();
  }

  public getAimWorld(): { x: number; y: number } {
    if (this.lastInputDevice === "gamepad" || this.lastInputDevice === "touch") {
      const playerPos = this.opts.getPlayerWorldPos?.();
      if (playerPos) {
        return {
          x: playerPos.x + this.virtualAimOffset.x,
          y: playerPos.y + this.virtualAimOffset.y,
        };
      }
    }
    return this.opts.screenToWorld(this.pointerClientX, this.pointerClientY);
  }

  public sample(): InputState {
    const now = performance.now();
    const dt =
      this.lastSampleMs > 0 ? Math.min(0.1, Math.max(0, (now - this.lastSampleMs) / 1000)) : 0;
    this.lastSampleMs = now;

    const pad = this.pollGamepad();
    if (pad.pausePressed && (this.opts.isCombatActive() || this.opts.isPaused())) {
      this.setInputDevice("gamepad");
      this.opts.onPauseToggle();
    }

    const active = this.opts.isCombatActive() && !this.opts.isPaused();
    if (!active) {
      const aim = this.getAimWorld();
      return {
        moveX: 0,
        moveY: 0,
        aimX: aim.x,
        aimY: aim.y,
        dashPressed: false,
        castSlot: null,
        firePressed: false,
        cyclePressed: false,
      };
    }

    if (pad.connected && pad.anyCombatActivity) {
      this.setInputDevice("gamepad");
      this.opts.onFirstInput?.();
    }

    const rsMag = Math.hypot(pad.aimX, pad.aimY);
    if (rsMag > 0) {
      this.smoothVirtualAimOffset(pad.aimX, pad.aimY, dt);
    } else if (this.virtualAimActive) {
      this.smoothVirtualAimOffset(this.virtualAimX, this.virtualAimY, dt);
    }

    let moveX = 0;
    let moveY = 0;
    if (this.isHeldMovement("moveLeft", "ArrowLeft")) moveX -= 1;
    if (this.isHeldMovement("moveRight", "ArrowRight")) moveX += 1;
    if (this.isHeldMovement("moveUp", "ArrowUp")) moveY -= 1;
    if (this.isHeldMovement("moveDown", "ArrowDown")) moveY += 1;

    moveX += pad.moveX + this.virtualMoveX;
    moveY += pad.moveY + this.virtualMoveY;

    const len = Math.hypot(moveX, moveY);
    if (len > 1) {
      moveX /= len;
      moveY /= len;
    }

    for (const slot of pad.castSlots) {
      this.queueCastSlot(slot);
    }

    let dashPressed = pad.dashPressed;
    if (this.dashPending) {
      if (!this.dashPending.seen || now - this.dashPending.at <= STALE_INPUT_MS) {
        dashPressed = true;
      }
      this.dashPending = null;
    }

    let cyclePressed = pad.cyclePressed;
    if (this.cyclePending) {
      if (!this.cyclePending.seen || now - this.cyclePending.at <= STALE_INPUT_MS) {
        cyclePressed = true;
      }
      this.cyclePending = null;
    }

    let castSlot: number | null = null;
    while (this.castQueue.length > 0) {
      const next = this.castQueue.shift();
      if (next && (!next.seen || now - next.at <= STALE_INPUT_MS)) {
        castSlot = next.slot;
        break;
      }
    }
    // Mark remaining queued casts as seen on this un-paused tick (they still get
    // consecutive frames to fire as long as they stay within STALE_INPUT_MS).
    for (const queued of this.castQueue) {
      queued.seen = true;
    }

    let firePressed = false;
    if (pad.firePressed) {
      if (this.selectedSlot !== null && castSlot === null) {
        castSlot = this.selectedSlot;
      } else {
        firePressed = true;
      }
    }
    if (this.firePending) {
      if (!this.firePending.seen || now - this.firePending.at <= STALE_INPUT_MS) {
        if (this.selectedSlot !== null && castSlot === null) {
          castSlot = this.selectedSlot;
        } else {
          firePressed = true;
        }
      }
      this.firePending = null;
    }

    const aim = this.getAimWorld();
    return {
      moveX,
      moveY,
      aimX: aim.x,
      aimY: aim.y,
      dashPressed,
      castSlot,
      firePressed,
      cyclePressed,
    };
  }

  private setInputDevice(device: InputDevice): void {
    if (this.lastInputDevice === device) return;
    this.lastInputDevice = device;
    this.opts.onInputDeviceChange?.(device);
  }

  private smoothVirtualAimOffset(x: number, y: number, dt: number): void {
    const mag = Math.hypot(x, y);
    if (mag <= 0) return;
    const clampedMag = Math.min(1, mag);
    const dirX = x / mag;
    const dirY = y / mag;
    const dist = VIRTUAL_AIM_MIN_DIST + clampedMag * VIRTUAL_AIM_RANGE;
    const blend = dt > 0 ? 1 - Math.exp(-VIRTUAL_AIM_SMOOTH_RATE * dt) : 1;
    this.virtualAimOffset = {
      x: this.virtualAimOffset.x + (dirX * dist - this.virtualAimOffset.x) * blend,
      y: this.virtualAimOffset.y + (dirY * dist - this.virtualAimOffset.y) * blend,
    };
  }

  private isCodeBoundToAnyAction(code: string): boolean {
    const values = Object.values(this.bindings);
    return values.includes(code);
  }

  private isHeldMovement(
    action: "moveUp" | "moveDown" | "moveLeft" | "moveRight",
    alias: string,
  ): boolean {
    if (this.heldKeys.has(this.bindings[action])) return true;
    return !this.isCodeBoundToAnyAction(alias) && this.heldKeys.has(alias);
  }

  private isMovementCode(code: string): boolean {
    return (
      code === this.bindings.moveUp ||
      code === this.bindings.moveDown ||
      code === this.bindings.moveLeft ||
      code === this.bindings.moveRight ||
      ((code === "ArrowUp" ||
        code === "ArrowDown" ||
        code === "ArrowLeft" ||
        code === "ArrowRight") &&
        !this.isCodeBoundToAnyAction(code))
    );
  }

  private pollGamepad(): GamepadSample {
    const gp = getActiveGamepad();
    if (!gp) {
      this.prevGamepadButtons = [];
      return {
        connected: false,
        moveX: 0,
        moveY: 0,
        aimX: 0,
        aimY: 0,
        dashPressed: false,
        cyclePressed: false,
        firePressed: false,
        castSlots: [],
        pausePressed: false,
        anyCombatActivity: false,
      };
    }

    const prev = this.prevGamepadButtons;
    const nextButtons = gp.buttons.map((b) => isButtonDown(b));
    this.prevGamepadButtons = nextButtons;

    const justPressed = (index: number): boolean => Boolean(nextButtons[index] && !prev[index]);

    const move = applyRadialDeadzone(gp.axes[0] ?? 0, gp.axes[1] ?? 0, 0.2, 1.1);
    const aim = applyRadialDeadzone(gp.axes[2] ?? 0, gp.axes[3] ?? 0, 0.22, 1.2);

    const dashPressed = justPressed(0) || justPressed(5);
    const cyclePressed = justPressed(6);
    const firePressed = justPressed(7);
    const pausePressed = justPressed(9);

    const castSlots: number[] = [];
    if (justPressed(2)) castSlots.push(0); // X
    if (justPressed(3)) castSlots.push(1); // Y
    if (justPressed(1)) castSlots.push(2); // B
    if (justPressed(4)) castSlots.push(3); // LB

    const anyCombatActivity =
      Math.hypot(move.x, move.y) > 0 ||
      Math.hypot(aim.x, aim.y) > 0 ||
      dashPressed ||
      cyclePressed ||
      firePressed ||
      castSlots.length > 0;

    return {
      connected: true,
      moveX: move.x,
      moveY: move.y,
      aimX: aim.x,
      aimY: aim.y,
      dashPressed,
      cyclePressed,
      firePressed,
      castSlots,
      pausePressed,
      anyCombatActivity,
    };
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (this.rebindCapture) {
      if (e.repeat) return;
      e.preventDefault();
      e.stopPropagation();
      const pending = this.rebindCapture;
      this.rebindCapture = null;
      if (e.code === "Escape") {
        pending.onCancel();
      } else {
        pending.onCapture(e.code);
      }
      return;
    }

    if (isEditableTarget(e.target)) return;

    const combat = this.opts.isCombatActive();
    const paused = this.opts.isPaused();

    // Prevent browser scroll on navigation keys during active combat
    if (
      combat &&
      !paused &&
      (e.code === "Space" ||
        e.code === "ArrowUp" ||
        e.code === "ArrowDown" ||
        e.code === "ArrowLeft" ||
        e.code === "ArrowRight")
    ) {
      e.preventDefault();
    }

    // Track held movement codes continuously
    if (this.isMovementCode(e.code)) {
      this.heldKeys.add(e.code);
      if (combat && !paused) {
        this.setInputDevice("keyboard");
        this.opts.onFirstInput?.();
      }
      return;
    }

    if (e.repeat) return;

    this.setInputDevice("keyboard");

    if (e.code === this.bindings.mute) {
      this.opts.onMuteToggle();
      return;
    }

    if (e.code === this.bindings.codex) {
      this.opts.onCodexToggle?.();
      return;
    }

    if (e.code === this.bindings.deck) {
      if (combat || paused) {
        e.preventDefault();
        this.opts.onDeckToggle?.();
      }
      return;
    }

    if (e.code === "Escape" || (e.code === "KeyP" && !this.isCodeBoundToAnyAction("KeyP"))) {
      if (combat || paused) {
        e.preventDefault();
        this.opts.onPauseToggle();
      }
      return;
    }

    if (!combat || paused) return;

    if (e.code === this.bindings.cycleHand) {
      this.queueCycleHand();
      return;
    }

    if (
      e.code === this.bindings.dash ||
      ((e.code === "ShiftLeft" || e.code === "ShiftRight") && !this.isCodeBoundToAnyAction(e.code))
    ) {
      this.dashPending = { at: performance.now(), seen: false };
      this.opts.onFirstInput?.();
      return;
    }

    if (e.code === this.bindings.cast1) {
      this.queueCastSlot(0);
    } else if (e.code === this.bindings.cast2) {
      this.queueCastSlot(1);
    } else if (e.code === this.bindings.cast3) {
      this.queueCastSlot(2);
    } else if (e.code === this.bindings.cast4) {
      this.queueCastSlot(3);
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.heldKeys.delete(e.code);
  }

  private handlePointerMove(e: PointerEvent): void {
    if (isTouchControlsTarget(e.target)) return;
    if (
      Math.hypot(e.clientX - this.pointerClientX, e.clientY - this.pointerClientY) >=
      POINTER_SWITCH_THRESHOLD_PX
    ) {
      this.setInputDevice("keyboard");
    }
    this.pointerClientX = e.clientX;
    this.pointerClientY = e.clientY;
  }

  private handlePointerDown(e: PointerEvent): void {
    if (isTouchControlsTarget(e.target)) return;
    if (e.button !== 0) return;
    this.setInputDevice("keyboard");
    this.pointerClientX = e.clientX;
    this.pointerClientY = e.clientY;
    if (!this.opts.isCombatActive() || this.opts.isPaused()) return;
    this.firePending = { at: performance.now(), seen: false };
    this.opts.onFirstInput?.();
  }
}
