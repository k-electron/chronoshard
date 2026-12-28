import { applyRadialDeadzone } from "../sim/inputBindings.js";
import type { TouchControlsMode } from "../sim/types.js";

const STICK_DEFAULT_RADIUS_PX = 52;
const STICK_MIN_RADIUS_PX = 36;
const STICK_DEADZONE = 0.16;
const STICK_CURVE = 1.1;
const STICK_KNOB_TRAVEL_RATIO = 0.72;

export interface TouchControlsCallbacks {
  onMove(x: number, y: number): void;
  onAim(x: number, y: number, active: boolean): void;
  onDash(): void;
  onFire(): void;
  onCycle(): void;
}

interface StickElements {
  readonly zone: HTMLElement;
  readonly base: HTMLElement;
  readonly knob: HTMLElement;
}

interface ActiveStickState {
  pointerId: number | null;
  originX: number;
  originY: number;
  radius: number;
}

function detectCoarsePointer(): boolean {
  if (typeof window === "undefined") return false;
  const coarse =
    typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
  const touchPoints = typeof navigator !== "undefined" ? (navigator.maxTouchPoints ?? 0) : 0;
  return coarse || touchPoints > 0;
}

function createStick(className: "left" | "right", label: string): StickElements {
  const zone = document.createElement("div");
  zone.className = `touch-stick-zone ${className}`;
  zone.setAttribute("role", "group");
  zone.setAttribute("aria-label", label);
  zone.style.touchAction = "none";

  const base = document.createElement("div");
  base.className = "touch-stick-base";

  const knob = document.createElement("div");
  knob.className = "touch-stick-knob";

  base.appendChild(knob);
  zone.appendChild(base);
  return { zone, base, knob };
}

function createActionButton(className: string, label: string, text: string): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = `touch-action-btn ${className}`;
  btn.setAttribute("aria-label", label);
  btn.textContent = text;
  btn.style.touchAction = "none";
  return btn;
}

function measureStickRadius(base: HTMLElement): number {
  const rect = base.getBoundingClientRect();
  if (rect.width > 0) {
    return Math.max(STICK_MIN_RADIUS_PX, rect.width * 0.5);
  }
  return STICK_DEFAULT_RADIUS_PX;
}

function safeSetPointerCapture(el: HTMLElement, pointerId: number): void {
  try {
    el.setPointerCapture?.(pointerId);
  } catch {
    // Synthetic or already-released pointers may throw NotFoundError.
  }
}

function safeReleasePointerCapture(el: HTMLElement, pointerId: number): void {
  try {
    if (el.hasPointerCapture?.(pointerId)) {
      el.releasePointerCapture(pointerId);
    }
  } catch {
    // Ignore release errors for synthetic pointers.
  }
}

export class TouchControlsOverlay {
  private readonly callbacks: TouchControlsCallbacks;
  private readonly root: HTMLDivElement;
  private readonly moveStick: StickElements;
  private readonly aimStick: StickElements;
  private readonly dashBtn: HTMLButtonElement;
  private readonly fireBtn: HTMLButtonElement;
  private readonly cycleBtn: HTMLButtonElement;

  private readonly moveState: ActiveStickState = {
    pointerId: null,
    originX: 0,
    originY: 0,
    radius: STICK_DEFAULT_RADIUS_PX,
  };
  private readonly aimState: ActiveStickState = {
    pointerId: null,
    originX: 0,
    originY: 0,
    radius: STICK_DEFAULT_RADIUS_PX,
  };

  private mode: TouchControlsMode = "auto";
  private combatVisible = false;
  private visible = false;
  private hasCoarsePointer = detectCoarsePointer();
  private readonly coarseQuery: MediaQueryList | null;
  private readonly cleanupFns: Array<() => void> = [];

  constructor(host: HTMLElement, callbacks: TouchControlsCallbacks) {
    this.callbacks = callbacks;

    this.root = document.createElement("div");
    this.root.id = "touch-controls-layer";
    this.root.className = "touch-controls-layer hidden";
    this.root.setAttribute("aria-hidden", "true");

    this.moveStick = createStick("left", "Movement thumbstick");
    this.aimStick = createStick("right", "Aim and cast thumbstick");

    const cluster = document.createElement("div");
    cluster.className = "touch-action-cluster";
    this.dashBtn = createActionButton("touch-dash", "Phase Dash", "DASH");
    this.fireBtn = createActionButton("touch-fire", "Quick Cast", "CAST");
    this.cycleBtn = createActionButton("touch-cycle", "Cycle Hand", "CYCLE");
    cluster.appendChild(this.dashBtn);
    cluster.appendChild(this.fireBtn);
    cluster.appendChild(this.cycleBtn);

    this.root.appendChild(this.moveStick.zone);
    this.root.appendChild(this.aimStick.zone);
    this.root.appendChild(cluster);
    host.appendChild(this.root);

    this.coarseQuery =
      typeof window !== "undefined" && typeof window.matchMedia === "function"
        ? window.matchMedia("(pointer: coarse)")
        : null;

    this.bindEvents();
    this.updateVisibility();
  }

  public setMode(mode: TouchControlsMode): void {
    this.mode = mode;
    this.hasCoarsePointer = detectCoarsePointer();
    this.updateVisibility();
  }

  public setCombatVisible(active: boolean): void {
    this.combatVisible = active;
    this.updateVisibility();
  }

  public isVisible(): boolean {
    return this.visible;
  }

  public destroy(): void {
    this.resetActivePointers();
    for (const cleanup of this.cleanupFns) {
      cleanup();
    }
    this.cleanupFns.length = 0;
    this.root.remove();
  }

  private bindEvents(): void {
    const onContextMenu = (e: Event): void => {
      e.preventDefault();
    };
    this.root.addEventListener("contextmenu", onContextMenu);
    this.cleanupFns.push(() => this.root.removeEventListener("contextmenu", onContextMenu));

    const onMoveDown = (e: PointerEvent): void => {
      if (!this.visible || this.moveState.pointerId !== null) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      this.moveState.pointerId = e.pointerId;
      this.moveState.originX = e.clientX;
      this.moveState.originY = e.clientY;
      this.moveState.radius = measureStickRadius(this.moveStick.base);
      this.moveStick.zone.classList.add("active");
      safeSetPointerCapture(this.moveStick.zone, e.pointerId);
      this.updateStickVisual(this.moveStick, 0, 0, this.moveState.radius);
      this.callbacks.onMove(0, 0);
    };

    const onAimDown = (e: PointerEvent): void => {
      if (!this.visible || this.aimState.pointerId !== null) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      this.aimState.pointerId = e.pointerId;
      this.aimState.originX = e.clientX;
      this.aimState.originY = e.clientY;
      this.aimState.radius = measureStickRadius(this.aimStick.base);
      this.aimStick.zone.classList.add("active");
      safeSetPointerCapture(this.aimStick.zone, e.pointerId);
      this.updateStickVisual(this.aimStick, 0, 0, this.aimState.radius);
    };

    const onPointerMove = (e: PointerEvent): void => {
      if (e.pointerId === this.moveState.pointerId) {
        e.preventDefault();
        const vec = this.sampleStick(this.moveState, this.moveStick, e.clientX, e.clientY);
        this.callbacks.onMove(vec.x, vec.y);
      } else if (e.pointerId === this.aimState.pointerId) {
        e.preventDefault();
        const vec = this.sampleStick(this.aimState, this.aimStick, e.clientX, e.clientY);
        const mag = Math.hypot(vec.x, vec.y);
        if (mag > 0) {
          this.callbacks.onAim(vec.x, vec.y, true);
        } else {
          this.callbacks.onAim(0, 0, false);
        }
      }
    };

    const onPointerUp = (e: PointerEvent): void => {
      if (e.pointerId === this.moveState.pointerId) {
        this.releaseMoveStick();
      } else if (e.pointerId === this.aimState.pointerId) {
        const vec = this.sampleStick(this.aimState, this.aimStick, e.clientX, e.clientY);
        if (Math.hypot(vec.x, vec.y) > 0) {
          this.callbacks.onAim(vec.x, vec.y, true);
        }
        this.releaseAimStick(true);
      }
    };

    const onPointerCancel = (e: PointerEvent): void => {
      if (e.pointerId === this.moveState.pointerId) {
        this.releaseMoveStick();
      } else if (e.pointerId === this.aimState.pointerId) {
        this.releaseAimStick(false);
      }
    };

    const onBlur = (): void => {
      this.resetActivePointers();
    };

    const onVisibilityChange = (): void => {
      if (document.hidden) {
        this.resetActivePointers();
      }
    };

    this.moveStick.zone.addEventListener("pointerdown", onMoveDown);
    this.aimStick.zone.addEventListener("pointerdown", onAimDown);
    window.addEventListener("pointermove", onPointerMove, { passive: false });
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVisibilityChange);

    this.cleanupFns.push(
      () => this.moveStick.zone.removeEventListener("pointerdown", onMoveDown),
      () => this.aimStick.zone.removeEventListener("pointerdown", onAimDown),
      () => window.removeEventListener("pointermove", onPointerMove),
      () => window.removeEventListener("pointerup", onPointerUp),
      () => window.removeEventListener("pointercancel", onPointerCancel),
      () => window.removeEventListener("blur", onBlur),
      () => document.removeEventListener("visibilitychange", onVisibilityChange),
    );

    if (this.coarseQuery) {
      const onMediaChange = (): void => {
        this.hasCoarsePointer = detectCoarsePointer();
        this.updateVisibility();
      };
      this.coarseQuery.addEventListener("change", onMediaChange);
      this.cleanupFns.push(() => this.coarseQuery?.removeEventListener("change", onMediaChange));
    }

    this.bindActionButton(this.dashBtn, () => this.callbacks.onDash());
    this.bindActionButton(this.fireBtn, () => this.callbacks.onFire());
    this.bindActionButton(this.cycleBtn, () => this.callbacks.onCycle());
  }

  private bindActionButton(btn: HTMLButtonElement, action: () => void): void {
    const onPointerDown = (e: PointerEvent): void => {
      if (!this.visible) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      btn.classList.add("pressed");
      action();
    };
    const clearPressed = (): void => {
      btn.classList.remove("pressed");
    };
    const onClick = (e: MouseEvent): void => {
      // Only handle keyboard activation (Enter/Space) to avoid double-triggering after pointerdown.
      if (!this.visible || e.detail !== 0) return;
      e.stopPropagation();
      action();
    };

    btn.addEventListener("pointerdown", onPointerDown);
    btn.addEventListener("pointerup", clearPressed);
    btn.addEventListener("pointercancel", clearPressed);
    btn.addEventListener("pointerleave", clearPressed);
    btn.addEventListener("click", onClick);

    this.cleanupFns.push(
      () => btn.removeEventListener("pointerdown", onPointerDown),
      () => btn.removeEventListener("pointerup", clearPressed),
      () => btn.removeEventListener("pointercancel", clearPressed),
      () => btn.removeEventListener("pointerleave", clearPressed),
      () => btn.removeEventListener("click", onClick),
    );
  }

  private sampleStick(
    state: ActiveStickState,
    stick: StickElements,
    clientX: number,
    clientY: number,
  ): { x: number; y: number } {
    const dx = clientX - state.originX;
    const dy = clientY - state.originY;
    const radius = state.radius > 0 ? state.radius : STICK_DEFAULT_RADIUS_PX;
    const nx = dx / radius;
    const ny = dy / radius;
    const deadzoned = applyRadialDeadzone(nx, ny, STICK_DEADZONE, STICK_CURVE);
    this.updateStickVisual(stick, dx, dy, radius);
    return deadzoned;
  }

  private updateStickVisual(stick: StickElements, dx: number, dy: number, radius: number): void {
    const maxOffset = radius * STICK_KNOB_TRAVEL_RATIO;
    const dist = Math.hypot(dx, dy);
    const scale = dist > maxOffset && dist > 0 ? maxOffset / dist : 1;
    const ox = dx * scale;
    const oy = dy * scale;
    stick.knob.style.transform =
      ox === 0 && oy === 0 ? "" : `translate3d(${ox.toFixed(1)}px, ${oy.toFixed(1)}px, 0)`;
  }

  private releaseMoveStick(): void {
    const id = this.moveState.pointerId;
    if (id === null) return;
    this.moveState.pointerId = null;
    safeReleasePointerCapture(this.moveStick.zone, id);
    this.moveStick.zone.classList.remove("active");
    this.moveStick.knob.style.transform = "";
    this.callbacks.onMove(0, 0);
  }

  private releaseAimStick(fire: boolean): void {
    const id = this.aimState.pointerId;
    if (id === null) return;
    this.aimState.pointerId = null;
    safeReleasePointerCapture(this.aimStick.zone, id);
    this.aimStick.zone.classList.remove("active");
    this.aimStick.knob.style.transform = "";
    if (fire) {
      this.callbacks.onFire();
    }
    this.callbacks.onAim(0, 0, false);
  }

  private resetActivePointers(): void {
    this.releaseMoveStick();
    this.releaseAimStick(false);
    this.dashBtn.classList.remove("pressed");
    this.fireBtn.classList.remove("pressed");
    this.cycleBtn.classList.remove("pressed");
  }

  private updateVisibility(): void {
    const enabled = this.mode === "on" || (this.mode === "auto" && this.hasCoarsePointer);
    const show = enabled && this.combatVisible;
    this.visible = show;
    this.root.classList.toggle("hidden", !show);
    this.root.setAttribute("aria-hidden", show ? "false" : "true");
    if (!show) {
      this.resetActivePointers();
    }
  }
}
