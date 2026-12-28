import { getDailySeed } from "../sim/index.js";
import type { AspectId, RunSummary, SanctumSave } from "../sim/types.js";

export interface DailyChallengeInfo {
  readonly date: string;
  readonly seed: number;
  readonly seedCode: string;
  readonly modifierId: string;
  readonly modifierName: string;
  readonly modifierDesc: string;
  readonly source: "server" | "local";
}

export interface LeaderboardEntry {
  readonly id: string;
  readonly callsign: string;
  readonly mode: "standard" | "daily";
  readonly dailyDate: string | null;
  readonly seed: string;
  readonly aspect: string;
  readonly ascension: number;
  readonly score: number;
  readonly actReached: number;
  readonly floorReached: number;
  readonly won: boolean;
  readonly deck: readonly string[];
  readonly relics: readonly string[];
  readonly durationMs: number;
  readonly createdAt: string;
}

export interface SubmitRunPayload {
  readonly callsign: string;
  readonly mode: "standard" | "daily";
  readonly dailyDate: string | null;
  readonly seed: string;
  readonly aspect: AspectId;
  readonly ascension: number;
  readonly score: number;
  readonly actReached: number;
  readonly floorReached: number;
  readonly won: boolean;
  readonly deck: readonly string[];
  readonly relics: readonly string[];
  readonly durationMs: number;
}

export type SubmitRunResult =
  | { ok: true; id: string; rank: number; entry: LeaderboardEntry }
  | { ok: false; error: string };

export type CloudSaveLoadResult =
  | { ok: true; profileId: string; payload: unknown; version: number; updatedAt: string }
  | { ok: false; notFound?: boolean; error: string };

export type CloudSavePushResult = { ok: true; updatedAt: string } | { ok: false; error: string };

export type LeaderboardResult =
  | { ok: true; mode: "standard" | "daily"; date: string | null; entries: LeaderboardEntry[] }
  | { ok: false; error: string; entries: LeaderboardEntry[] };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function getLocalDailyInfo(dateStr?: string): DailyChallengeInfo {
  const local = getDailySeed(dateStr);
  const seedHex = local.seed.toString(16).toUpperCase().padStart(8, "0");
  return {
    date: local.date,
    seed: local.seed,
    seedCode: `CS-${local.date.replaceAll("-", "")}-${seedHex}`,
    modifierId: local.modifierId,
    modifierName: local.modifierName,
    modifierDesc: local.modifierDesc,
    source: "local",
  };
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 5000,
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

export async function fetchDailyChallenge(): Promise<DailyChallengeInfo> {
  try {
    const res = await fetchWithTimeout("/api/daily", { method: "GET" }, 4500);
    if (!res.ok) {
      return getLocalDailyInfo();
    }
    const data: unknown = await res.json();
    if (!isRecord(data) || typeof data.date !== "string") {
      return getLocalDailyInfo();
    }
    // Derive sim seed from the server date so createRun() stays deterministic
    // while surfacing server seedCode and modifier details when available.
    const localMatch = getDailySeed(data.date);
    const mod = isRecord(data.modifier) ? data.modifier : null;
    const serverSeed = typeof data.seed === "string" && data.seed.length > 0 ? data.seed : null;

    return {
      date: data.date,
      seed: localMatch.seed,
      seedCode:
        serverSeed ??
        `CS-${data.date.replaceAll("-", "")}-${localMatch.seed.toString(16).toUpperCase().padStart(8, "0")}`,
      modifierId: typeof mod?.id === "string" ? mod.id : localMatch.modifierId,
      modifierName: typeof mod?.name === "string" ? mod.name : localMatch.modifierName,
      modifierDesc:
        typeof mod?.description === "string" ? mod.description : localMatch.modifierDesc,
      source: "server",
    };
  } catch {
    return getLocalDailyInfo();
  }
}

export async function fetchLeaderboard(
  mode: "standard" | "daily",
  date?: string,
): Promise<LeaderboardResult> {
  const params = new URLSearchParams({ mode });
  if (mode === "daily" && date) {
    params.set("date", date);
  }
  try {
    const res = await fetchWithTimeout(`/api/leaderboard?${params.toString()}`, { method: "GET" });
    const data: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      const msg =
        isRecord(data) && typeof data.error === "string" ? data.error : `HTTP ${res.status}`;
      return { ok: false, error: msg, entries: [] };
    }
    if (!isRecord(data) || !Array.isArray(data.entries)) {
      return { ok: false, error: "Invalid leaderboard response", entries: [] };
    }
    return {
      ok: true,
      mode: data.mode === "daily" ? "daily" : "standard",
      date: typeof data.date === "string" ? data.date : null,
      entries: data.entries as LeaderboardEntry[],
    };
  } catch {
    return { ok: false, error: "Leaderboard unavailable offline", entries: [] };
  }
}

export function buildSubmitPayload(
  summary: RunSummary,
  callsign: string,
  deckIds: readonly string[],
  relicIds: readonly string[],
  seedCodeOverride?: string | null,
): SubmitRunPayload {
  const cleanCallsign = callsign
    .replace(/[^a-zA-Z0-9 _-]/g, "")
    .trim()
    .slice(0, 18);
  const finalCallsign = cleanCallsign.length >= 2 ? cleanCallsign : "Warden";
  const seedStr =
    seedCodeOverride && seedCodeOverride.length > 0
      ? seedCodeOverride.slice(0, 64)
      : summary.seed.toString(16).toUpperCase().padStart(8, "0");

  return {
    callsign: finalCallsign,
    mode: summary.mode,
    dailyDate: summary.mode === "daily" ? summary.dailyDate : null,
    seed: seedStr,
    aspect: summary.aspect,
    ascension: Math.max(0, Math.min(10, Math.round(summary.ascension))),
    score: Math.max(0, Math.min(10_000_000, Math.round(summary.score))),
    actReached: Math.max(1, Math.min(3, Math.round(summary.actReached))),
    floorReached: Math.max(1, Math.min(30, Math.round(summary.floorReached))),
    won: summary.won,
    deck: deckIds.slice(0, 60),
    relics: relicIds.slice(0, 24),
    durationMs: Math.max(1000, Math.min(36_000_000, Math.round(summary.durationMs))),
  };
}

export async function submitRun(payload: SubmitRunPayload): Promise<SubmitRunResult> {
  try {
    const res = await fetchWithTimeout("/api/runs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      const msg =
        isRecord(data) && typeof data.error === "string" ? data.error : `HTTP ${res.status}`;
      return { ok: false, error: msg };
    }
    if (!isRecord(data) || typeof data.id !== "string" || typeof data.rank !== "number") {
      return { ok: false, error: "Unexpected submission response" };
    }
    return {
      ok: true,
      id: data.id,
      rank: data.rank,
      entry: data.entry as LeaderboardEntry,
    };
  } catch {
    return { ok: false, error: "Unable to reach leaderboard server" };
  }
}

export async function fetchCloudSave(profileId: string): Promise<CloudSaveLoadResult> {
  try {
    const res = await fetchWithTimeout(`/api/save/${encodeURIComponent(profileId)}`, {
      method: "GET",
    });
    const data: unknown = await res.json().catch(() => null);
    if (res.status === 404) {
      return { ok: false, notFound: true, error: "No cloud save found for this Profile ID" };
    }
    if (!res.ok) {
      const msg =
        isRecord(data) && typeof data.error === "string" ? data.error : `HTTP ${res.status}`;
      return { ok: false, error: msg };
    }
    if (!isRecord(data) || !("payload" in data)) {
      return { ok: false, error: "Invalid cloud save response" };
    }
    return {
      ok: true,
      profileId: typeof data.profileId === "string" ? data.profileId : profileId,
      payload: data.payload,
      version: typeof data.version === "number" ? data.version : 1,
      updatedAt: typeof data.updatedAt === "string" ? data.updatedAt : "",
    };
  } catch {
    return { ok: false, error: "Cloud save unreachable offline" };
  }
}

export async function pushCloudSave(
  profileId: string,
  save: SanctumSave,
): Promise<CloudSavePushResult> {
  try {
    const res = await fetchWithTimeout(`/api/save/${encodeURIComponent(profileId)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(save),
    });
    const data: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      const msg =
        isRecord(data) && typeof data.error === "string" ? data.error : `HTTP ${res.status}`;
      return { ok: false, error: msg };
    }
    return {
      ok: true,
      updatedAt: isRecord(data) && typeof data.updatedAt === "string" ? data.updatedAt : "",
    };
  } catch {
    return { ok: false, error: "Cloud save unreachable offline" };
  }
}
