import { ASPECT_ORDER, LOADOUT_ORDER, getAspectDef, getAspectLoadoutDef } from "./content/aspects";
import { hashSeed } from "./rng";
import type {
  AspectId,
  AspectLoadoutId,
  RunHistoryEntry,
  RunState,
  RunSummary,
  SanctumSave,
} from "./types";

export const MAX_RUN_HISTORY = 30;

export interface AspectHistoryStats {
  readonly aspect: AspectId;
  readonly runs: number;
  readonly wins: number;
  readonly winRate: number;
  readonly bestScore: number;
}

export interface RunHistoryAnalytics {
  readonly totalRuns: number;
  readonly totalWins: number;
  readonly winRate: number;
  readonly avgScore: number;
  readonly bestScore: number;
  readonly bestCombo: number;
  readonly bestHit: number;
  readonly byAspect: readonly AspectHistoryStats[];
}

export interface BuildShareSpec {
  readonly seed: number;
  readonly aspect: AspectId;
  readonly loadout: AspectLoadoutId;
  readonly ascension: number;
}

export type DecodedBuildShare =
  | {
      readonly ok: true;
      readonly seed: number;
      readonly aspect?: AspectId;
      readonly loadout?: AspectLoadoutId;
      readonly ascension?: number;
      readonly isFullBuild: boolean;
    }
  | { readonly ok: false; readonly error: string };

const CSB1_REGEX = /^CSB1:([a-z_]+):([a-z_]+):A(\d{1,2}):([0-9a-fA-F]{1,8})$/;
const RAW_SEED_REGEX = /^[a-zA-Z0-9_-]{2,32}$/;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function clampNonNegInt(v: unknown, max: number, fallback = 0): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return fallback;
  return Math.max(0, Math.min(max, Math.floor(v)));
}

function isAspectId(v: unknown): v is AspectId {
  return typeof v === "string" && (ASPECT_ORDER as readonly string[]).includes(v);
}

function isLoadoutId(v: unknown): v is AspectLoadoutId {
  return typeof v === "string" && (LOADOUT_ORDER as readonly string[]).includes(v);
}

function sanitizeIdArray(raw: unknown, maxLen: number): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item === "string" && item.length > 0 && item.length <= 48) {
      out.push(item);
      if (out.length >= maxLen) break;
    }
  }
  return out;
}

export function createRunHistoryEntry(
  run: RunState,
  summary: RunSummary,
  id: string,
  timestamp: string,
): RunHistoryEntry {
  const deck = run.deck.slice(0, 40).map((c) => (c.upgraded ? `${c.defId}+` : c.defId));
  const relics = run.relics.slice(0, 16).map((r) => r.defId);
  return {
    id: id.slice(0, 64),
    timestamp: timestamp.slice(0, 48),
    seed: summary.seed >>> 0,
    mode: summary.mode,
    dailyDate: summary.dailyDate,
    aspect: summary.aspect,
    loadout: run.loadout ?? "standard",
    ascension: clampNonNegInt(summary.ascension, 10, 0),
    won: summary.won,
    actReached: clampNonNegInt(summary.actReached, 3, 1),
    floorReached: clampNonNegInt(summary.floorReached, 99, 0),
    score: clampNonNegInt(summary.score, 999999999, 0),
    chronodustEarned: clampNonNegInt(summary.chronodustEarned, 999999, 0),
    enemiesSlain: clampNonNegInt(summary.enemiesSlain, 99999, 0),
    maxCombo: clampNonNegInt(summary.maxCombo, 99999, 0),
    maxHit: clampNonNegInt(summary.maxHit, 99999999, 0),
    durationMs: clampNonNegInt(summary.durationMs, 86400000, 0),
    deck,
    relics,
    causeOfEnd: (summary.causeOfEnd || (summary.won ? "victory" : "defeat")).slice(0, 64),
  };
}

export function sanitizeRunHistory(raw: unknown): RunHistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  const entries: RunHistoryEntry[] = [];
  const seenIds = new Set<string>();

  for (const item of raw) {
    if (!isRecord(item)) continue;
    const id =
      typeof item.id === "string" && item.id.trim().length > 0 ? item.id.trim().slice(0, 64) : null;
    const timestamp =
      typeof item.timestamp === "string" && item.timestamp.length > 0
        ? item.timestamp.slice(0, 48)
        : null;
    if (!id || !timestamp || seenIds.has(id)) continue;
    if (typeof item.seed !== "number" || !Number.isFinite(item.seed)) continue;
    if (!isAspectId(item.aspect)) continue;

    const mode: "standard" | "daily" = item.mode === "daily" ? "daily" : "standard";
    const loadout: AspectLoadoutId = isLoadoutId(item.loadout) ? item.loadout : "standard";
    const dailyDate =
      typeof item.dailyDate === "string" && item.dailyDate.length > 0
        ? item.dailyDate.slice(0, 16)
        : null;
    const won = item.won === true;
    const causeOfEnd =
      typeof item.causeOfEnd === "string" && item.causeOfEnd.length > 0
        ? item.causeOfEnd.slice(0, 64)
        : won
          ? "victory"
          : "defeat";

    seenIds.add(id);
    entries.push({
      id,
      timestamp,
      seed: item.seed >>> 0,
      mode,
      dailyDate,
      aspect: item.aspect,
      loadout,
      ascension: clampNonNegInt(item.ascension, 10, 0),
      won,
      actReached: Math.max(1, clampNonNegInt(item.actReached, 3, 1)),
      floorReached: clampNonNegInt(item.floorReached, 99, 0),
      score: clampNonNegInt(item.score, 999999999, 0),
      chronodustEarned: clampNonNegInt(item.chronodustEarned, 999999, 0),
      enemiesSlain: clampNonNegInt(item.enemiesSlain, 99999, 0),
      maxCombo: clampNonNegInt(item.maxCombo, 99999, 0),
      maxHit: clampNonNegInt(item.maxHit, 99999999, 0),
      durationMs: clampNonNegInt(item.durationMs, 86400000, 0),
      deck: sanitizeIdArray(item.deck, 40),
      relics: sanitizeIdArray(item.relics, 16),
      causeOfEnd,
    });

    if (entries.length >= MAX_RUN_HISTORY) break;
  }

  return entries;
}

export function appendRunHistory(save: SanctumSave, entry: RunHistoryEntry): void {
  const existing = save.runHistory ?? [];
  const filtered = existing.filter((e) => e.id !== entry.id);
  save.runHistory = [entry, ...filtered].slice(0, MAX_RUN_HISTORY);
}

function getHistoryDedupKey(entry: RunHistoryEntry): string {
  return `${entry.seed}:${entry.score}:${entry.durationMs}:${entry.aspect}`;
}

export function mergeRunHistories(
  local?: readonly RunHistoryEntry[],
  remote?: readonly RunHistoryEntry[],
): RunHistoryEntry[] {
  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();
  const combined: RunHistoryEntry[] = [];

  for (const source of [local ?? [], remote ?? []]) {
    for (const entry of source) {
      const key = getHistoryDedupKey(entry);
      if (seenIds.has(entry.id) || seenKeys.has(key)) continue;
      seenIds.add(entry.id);
      seenKeys.add(key);
      combined.push(entry);
    }
  }

  combined.sort((a, b) => {
    const ta = Date.parse(a.timestamp);
    const tb = Date.parse(b.timestamp);
    const va = Number.isFinite(ta) ? ta : 0;
    const vb = Number.isFinite(tb) ? tb : 0;
    return vb - va;
  });

  return combined.slice(0, MAX_RUN_HISTORY);
}

export function computeRunHistoryAnalytics(
  history: readonly RunHistoryEntry[],
): RunHistoryAnalytics {
  const totalRuns = history.length;
  let totalWins = 0;
  let scoreSum = 0;
  let bestScore = 0;
  let bestCombo = 0;
  let bestHit = 0;

  const aspectAcc = new Map<AspectId, { runs: number; wins: number; bestScore: number }>();
  for (const aspect of ASPECT_ORDER) {
    aspectAcc.set(aspect, { runs: 0, wins: 0, bestScore: 0 });
  }

  for (const entry of history) {
    if (entry.won) totalWins += 1;
    scoreSum += entry.score;
    if (entry.score > bestScore) bestScore = entry.score;
    if (entry.maxCombo > bestCombo) bestCombo = entry.maxCombo;
    if (entry.maxHit > bestHit) bestHit = entry.maxHit;

    const bucket = aspectAcc.get(entry.aspect);
    if (bucket) {
      bucket.runs += 1;
      if (entry.won) bucket.wins += 1;
      if (entry.score > bucket.bestScore) bucket.bestScore = entry.score;
    }
  }

  const byAspect: AspectHistoryStats[] = ASPECT_ORDER.map((aspect) => {
    const bucket = aspectAcc.get(aspect) ?? { runs: 0, wins: 0, bestScore: 0 };
    return {
      aspect,
      runs: bucket.runs,
      wins: bucket.wins,
      winRate: bucket.runs > 0 ? bucket.wins / bucket.runs : 0,
      bestScore: bucket.bestScore,
    };
  });

  return {
    totalRuns,
    totalWins,
    winRate: totalRuns > 0 ? totalWins / totalRuns : 0,
    avgScore: totalRuns > 0 ? Math.round(scoreSum / totalRuns) : 0,
    bestScore,
    bestCombo,
    bestHit,
    byAspect,
  };
}

export function encodeBuildShareCode(spec: BuildShareSpec): string {
  const asc = clampNonNegInt(spec.ascension, 10, 0);
  const seedHex = (spec.seed >>> 0).toString(16).toUpperCase().padStart(8, "0");
  return `CSB1:${spec.aspect}:${spec.loadout}:A${asc}:${seedHex}`;
}

export function decodeBuildShareCode(raw: string): DecodedBuildShare {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: false, error: "Enter a CSB1 build code or custom seed." };
  }

  const match = CSB1_REGEX.exec(trimmed);
  if (match) {
    const aspect = match[1];
    const loadout = match[2];
    const ascStr = match[3];
    const hexStr = match[4];
    if (!isAspectId(aspect)) {
      return { ok: false, error: `Unknown Aspect "${aspect}".` };
    }
    if (!isLoadoutId(loadout)) {
      return { ok: false, error: `Unknown Loadout "${loadout}".` };
    }
    const ascension = Number.parseInt(ascStr ?? "0", 10);
    if (!Number.isInteger(ascension) || ascension < 0 || ascension > 10) {
      return { ok: false, error: "Ascension tier must be between 0 and 10." };
    }
    const seed = Number.parseInt(hexStr ?? "0", 16) >>> 0;
    return { ok: true, seed, aspect, loadout, ascension, isFullBuild: true };
  }

  if (trimmed.startsWith("CSB1:")) {
    return { ok: false, error: "Malformed CSB1 code. Format: CSB1:aspect:loadout:A0:DEADBEEF" };
  }

  if (/^\d{1,10}$/.test(trimmed)) {
    const parsedNum = Number(trimmed);
    if (Number.isFinite(parsedNum) && parsedNum >= 0) {
      return { ok: true, seed: parsedNum >>> 0, isFullBuild: false };
    }
  }

  if (RAW_SEED_REGEX.test(trimmed)) {
    return { ok: true, seed: hashSeed(trimmed), isFullBuild: false };
  }

  return { ok: false, error: "Use a CSB1:... build code or an alphanumeric seed (2–32 chars)." };
}

export function formatBuildSummaryText(entry: RunHistoryEntry): string {
  const aspectDef = getAspectDef(entry.aspect);
  const loadoutDef = getAspectLoadoutDef(entry.aspect, entry.loadout);
  const shareCode = encodeBuildShareCode({
    seed: entry.seed,
    aspect: entry.aspect,
    loadout: entry.loadout,
    ascension: entry.ascension,
  });
  const outcome = entry.won
    ? "VICTORY"
    : `DEFEAT (Act ${entry.actReached}-${Math.max(1, entry.floorReached)})`;
  return `CHRONOSHARD · ${outcome} · Score ${entry.score.toLocaleString()} · ${aspectDef.name} (${loadoutDef.name}) A${entry.ascension} · ${entry.relics.length} Relics / ${entry.deck.length} Cards · ${shareCode}`;
}
