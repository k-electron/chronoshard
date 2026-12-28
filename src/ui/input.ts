import type { InputState } from "../sim/types.js";

const STALE_INPUT_MS = 1200;
const MAX_CAST_QUEUE = 4;

interface BufferedPress {
  readonly at: number;
  seen: boolean;
}

interface BufferedCastPress extends BufferedPress {
  readonly slot: number;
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
  readonly screenToWorld: (clientX: number, clientY: number) => { x: number; y: number };
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

export class InputController {
  private readonly opts: InputControllerOptions;
  private readonly heldKeys = new Set<string>();
  private canvasEl: HTMLElement | null = null;

  private pointerClientX = window.innerWidth * 0.5;
  private pointerClientY = window.innerHeight * 0.5;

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
    this.clearAll();
  }

  public clearAll(): void {
    this.heldKeys.clear();
    this.dashPending = null;
    this.cyclePending = null;
    this.castQueue = [];
    this.firePending = null;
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
    return this.opts.screenToWorld(this.pointerClientX, this.pointerClientY);
  }

  public sample(): InputState {
    const now = performance.now();
    const active = this.opts.isCombatActive() && !this.opts.isPaused();
    const aim = this.getAimWorld();

    if (!active) {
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

    let moveX = 0;
    let moveY = 0;
    if (this.heldKeys.has("KeyA") || this.heldKeys.has("ArrowLeft")) moveX -= 1;
    if (this.heldKeys.has("KeyD") || this.heldKeys.has("ArrowRight")) moveX += 1;
    if (this.heldKeys.has("KeyW") || this.heldKeys.has("ArrowUp")) moveY -= 1;
    if (this.heldKeys.has("KeyS") || this.heldKeys.has("ArrowDown")) moveY += 1;

    const len = Math.hypot(moveX, moveY);
    if (len > 1) {
      moveX /= len;
      moveY /= len;
    }

    let dashPressed = false;
    if (this.dashPending) {
      if (!this.dashPending.seen || now - this.dashPending.at <= STALE_INPUT_MS) {
        dashPressed = true;
      }
      this.dashPending = null;
    }

    let cyclePressed = false;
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

  private handleKeyDown(e: KeyboardEvent): void {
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
    if (
      e.code === "KeyW" ||
      e.code === "KeyA" ||
      e.code === "KeyS" ||
      e.code === "KeyD" ||
      e.code === "ArrowUp" ||
      e.code === "ArrowDown" ||
      e.code === "ArrowLeft" ||
      e.code === "ArrowRight"
    ) {
      this.heldKeys.add(e.code);
      if (combat && !paused) {
        this.opts.onFirstInput?.();
      }
      return;
    }

    if (e.repeat) return;

    if (e.code === "KeyM") {
      this.opts.onMuteToggle();
      return;
    }

    if (e.code === "KeyC") {
      this.opts.onCodexToggle?.();
      return;
    }

    if (e.code === "Tab") {
      if (combat || paused) {
        e.preventDefault();
        this.opts.onDeckToggle?.();
      }
      return;
    }

    if (e.code === "Escape" || e.code === "KeyP") {
      if (combat || paused) {
        e.preventDefault();
        this.opts.onPauseToggle();
      }
      return;
    }

    if (!combat || paused) return;

    if (e.code === "KeyR") {
      this.queueCycleHand();
      return;
    }

    if (e.code === "Space" || e.code === "ShiftLeft" || e.code === "ShiftRight") {
      this.dashPending = { at: performance.now(), seen: false };
      this.opts.onFirstInput?.();
      return;
    }

    if (e.code === "Digit1" || e.key === "1") {
      this.queueCastSlot(0);
    } else if (e.code === "Digit2" || e.key === "2") {
      this.queueCastSlot(1);
    } else if (e.code === "Digit3" || e.key === "3") {
      this.queueCastSlot(2);
    } else if (e.code === "Digit4" || e.key === "4") {
      this.queueCastSlot(3);
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.heldKeys.delete(e.code);
  }

  private handlePointerMove(e: PointerEvent): void {
    this.pointerClientX = e.clientX;
    this.pointerClientY = e.clientY;
  }

  private handlePointerDown(e: PointerEvent): void {
    if (e.button !== 0) return;
    this.pointerClientX = e.clientX;
    this.pointerClientY = e.clientY;
    if (!this.opts.isCombatActive() || this.opts.isPaused()) return;
    this.firePending = { at: performance.now(), seen: false };
    this.opts.onFirstInput?.();
  }
}
