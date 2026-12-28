import { type CloudSaveEnvelope, SAFE_RESUME_SCREENS, parseCloudEnvelope } from "../sim/index.js";
import type { RunState, ScreenId } from "../sim/types.js";

export interface PuterUserLike {
  username?: string;
  uuid?: string;
}

export interface PuterLike {
  auth: {
    isSignedIn(): boolean;
    signIn(): Promise<unknown>;
    signOut(): Promise<void> | void;
    getUser(): Promise<PuterUserLike | null>;
  };
  kv: {
    get(key: string): Promise<unknown>;
    set(key: string, value: string): Promise<unknown>;
    del(key: string): Promise<unknown>;
  };
}

declare global {
  interface Window {
    puter?: PuterLike;
    __CHRONOSHARD_PUTER_MOCK__?: PuterLike;
  }
}

export const PUTER_SAVE_KEY = "chronoshard_sanctum_v1";
export const PUTER_RUN_KEY = "chronoshard_active_run_v1";

const PUTER_SDK_URL = "https://js.puter.com/v2/";

let puterLoadPromise: Promise<PuterLike | null> | null = null;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message;
  }
  if (typeof err === "string" && err.trim().length > 0) {
    return err;
  }
  return fallback;
}

function isSafeResumeRun(value: unknown): value is RunState {
  if (!isRecord(value)) return false;
  if (value.mode !== "standard" && value.mode !== "daily") return false;
  if (typeof value.screen !== "string" || !SAFE_RESUME_SCREENS.includes(value.screen as ScreenId)) {
    return false;
  }
  if (typeof value.seed !== "number" || !Number.isFinite(value.seed)) return false;
  if (typeof value.act !== "number" || value.act < 1 || value.act > 3) return false;
  if (typeof value.hp !== "number" || !Number.isFinite(value.hp) || value.hp <= 0) return false;
  if (typeof value.maxHp !== "number" || !Number.isFinite(value.maxHp) || value.maxHp <= 0) {
    return false;
  }
  if (!Array.isArray(value.deck) || !Array.isArray(value.relics)) return false;
  if (!isRecord(value.map) || !Array.isArray(value.map.nodes) || value.map.nodes.length === 0) {
    return false;
  }
  if (!Array.isArray(value.mapsByAct) || value.mapsByAct.length < 1) return false;
  if (value.summary !== null && value.summary !== undefined) return false;
  return true;
}

function extractUsername(user: PuterUserLike | null | undefined): string | null {
  if (!user || typeof user.username !== "string") return null;
  const trimmed = user.username.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function getInjectedPuter(): PuterLike | null {
  if (typeof window === "undefined") return null;
  if (window.__CHRONOSHARD_PUTER_MOCK__) return window.__CHRONOSHARD_PUTER_MOCK__;
  if (window.puter) return window.puter;
  return null;
}

/**
 * Lazily resolve the Puter SDK (or injected test mock) without loading it on module import.
 * Injects the remote script tag at most once and resolves `null` on offline/blocked/timeout.
 */
export function ensurePuterLoaded(timeoutMs = 6000): Promise<PuterLike | null> {
  const existing = getInjectedPuter();
  if (existing) {
    return Promise.resolve(existing);
  }
  if (typeof window === "undefined" || typeof document === "undefined") {
    return Promise.resolve(null);
  }
  if (puterLoadPromise) {
    return puterLoadPromise;
  }

  puterLoadPromise = new Promise<PuterLike | null>((resolve) => {
    let settled = false;
    let timer = 0;

    const finish = (result: PuterLike | null): void => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(result);
    };

    try {
      const safeTimeout = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : 6000;
      timer = window.setTimeout(() => {
        finish(getInjectedPuter());
      }, safeTimeout);

      const script = document.createElement("script");
      script.src = PUTER_SDK_URL;
      script.async = true;
      script.addEventListener(
        "load",
        () => {
          finish(getInjectedPuter());
        },
        { once: true },
      );
      script.addEventListener(
        "error",
        () => {
          finish(null);
        },
        { once: true },
      );
      (document.head ?? document.documentElement).appendChild(script);
    } catch {
      finish(null);
    }
  });

  return puterLoadPromise;
}

/**
 * Check for an existing Puter session without opening a sign-in popup.
 */
export async function checkExistingPuterSession(): Promise<{
  available: boolean;
  signedIn: boolean;
  username: string | null;
}> {
  try {
    const puter = await ensurePuterLoaded();
    if (!puter) {
      return { available: false, signedIn: false, username: null };
    }
    const signedIn = Boolean(puter.auth.isSignedIn());
    if (!signedIn) {
      return { available: true, signedIn: false, username: null };
    }
    let username: string | null = null;
    try {
      username = extractUsername(await puter.auth.getUser());
    } catch {
      username = null;
    }
    return { available: true, signedIn: true, username };
  } catch {
    return { available: false, signedIn: false, username: null };
  }
}

export async function signInWithPuter(): Promise<
  { ok: true; username: string } | { ok: false; error: string }
> {
  try {
    const puter = await ensurePuterLoaded();
    if (!puter) {
      return { ok: false, error: "Puter Cloud is unavailable (offline or blocked)." };
    }
    if (!puter.auth.isSignedIn()) {
      await puter.auth.signIn();
    }
    const user = await puter.auth.getUser();
    if (!user && !puter.auth.isSignedIn()) {
      return { ok: false, error: "Puter sign-in did not complete." };
    }
    return { ok: true, username: extractUsername(user) ?? "Puter Pilot" };
  } catch (err) {
    return { ok: false, error: getErrorMessage(err, "Puter sign-in failed.") };
  }
}

export async function signOutFromPuter(): Promise<void> {
  try {
    const puter = await ensurePuterLoaded();
    if (!puter) return;
    await puter.auth.signOut();
  } catch {
    // Ignore sign-out errors when offline or session already expired.
  }
}

export async function readPuterCloudSave(): Promise<
  { ok: true; envelope: CloudSaveEnvelope | null } | { ok: false; error: string }
> {
  try {
    const puter = await ensurePuterLoaded();
    if (!puter) {
      return { ok: false, error: "Puter Cloud is unavailable." };
    }
    if (!puter.auth.isSignedIn()) {
      return { ok: false, error: "Not signed in to Puter." };
    }
    const raw = await puter.kv.get(PUTER_SAVE_KEY);
    if (raw === null || raw === undefined || raw === "") {
      return { ok: true, envelope: null };
    }
    const envelope = parseCloudEnvelope(raw);
    if (!envelope) {
      return { ok: false, error: "Stored Puter cloud save could not be parsed." };
    }
    return { ok: true, envelope };
  } catch (err) {
    return { ok: false, error: getErrorMessage(err, "Failed to read Puter cloud save.") };
  }
}

export async function writePuterCloudSave(
  envelope: CloudSaveEnvelope,
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const puter = await ensurePuterLoaded();
    if (!puter) {
      return { ok: false, error: "Puter Cloud is unavailable." };
    }
    if (!puter.auth.isSignedIn()) {
      return { ok: false, error: "Not signed in to Puter." };
    }
    await puter.kv.set(PUTER_SAVE_KEY, JSON.stringify(envelope));
    return { ok: true };
  } catch (err) {
    return { ok: false, error: getErrorMessage(err, "Failed to write Puter cloud save.") };
  }
}

export async function readPuterActiveRun(): Promise<RunState | null> {
  try {
    const puter = await ensurePuterLoaded();
    if (!puter || !puter.auth.isSignedIn()) return null;
    const raw = await puter.kv.get(PUTER_RUN_KEY);
    if (raw === null || raw === undefined || raw === "") return null;
    let decoded: unknown = raw;
    if (typeof raw === "string") {
      decoded = JSON.parse(raw);
    }
    if (!isSafeResumeRun(decoded)) return null;
    return { ...decoded, arena: null };
  } catch {
    return null;
  }
}

export async function writePuterActiveRun(run: RunState | null): Promise<void> {
  try {
    const puter = await ensurePuterLoaded();
    if (!puter || !puter.auth.isSignedIn()) return;
    if (run === null) {
      await puter.kv.del(PUTER_RUN_KEY);
      return;
    }
    if (
      run.mode === "tutorial" ||
      !SAFE_RESUME_SCREENS.includes(run.screen) ||
      run.hp <= 0 ||
      run.summary !== null
    ) {
      return;
    }
    const snapshot: RunState = { ...run, arena: null };
    await puter.kv.set(PUTER_RUN_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore transient cloud KV errors during active run snapshotting.
  }
}
