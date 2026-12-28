import { Hono } from "hono";
import { getDailyChallenge, getUtcDateString, isValidUtcDateString } from "./daily";
import {
  MAX_CLOUD_SAVE_BYTES,
  MAX_RUN_BODY_BYTES,
  type RunMode,
  validateCloudSaveJson,
  validateProfileId,
  validateRunSubmission,
} from "./validation";

const SERVICE_NAME = "chronoshard";
const SERVICE_VERSION = "0.1.0";
const LEADERBOARD_LIMIT = 25;

interface RunRow {
  readonly id: string;
  readonly callsign: string;
  readonly mode: RunMode;
  readonly daily_date: string | null;
  readonly seed: string;
  readonly aspect: string;
  readonly ascension: number;
  readonly score: number;
  readonly act_reached: number;
  readonly floor_reached: number;
  readonly won: number;
  readonly deck_json: string;
  readonly relics_json: string;
  readonly duration_ms: number;
  readonly created_at: string;
}

interface RankRow {
  readonly ahead: number;
}

interface CloudSaveRow {
  readonly profile_id: string;
  readonly payload_json: string;
  readonly version: number;
  readonly updated_at: string;
}

export interface RunEntry {
  readonly id: string;
  readonly callsign: string;
  readonly mode: RunMode;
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

function safeParseStringArray(json: string): string[] {
  try {
    const parsed: unknown = JSON.parse(json);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter((item): item is string => typeof item === "string");
  } catch {
    return [];
  }
}

function rowToRunEntry(row: RunRow): RunEntry {
  return {
    id: row.id,
    callsign: row.callsign,
    mode: row.mode,
    dailyDate: row.daily_date,
    seed: row.seed,
    aspect: row.aspect,
    ascension: row.ascension,
    score: row.score,
    actReached: row.act_reached,
    floorReached: row.floor_reached,
    won: row.won === 1,
    deck: safeParseStringArray(row.deck_json),
    relics: safeParseStringArray(row.relics_json),
    durationMs: row.duration_ms,
    createdAt: row.created_at,
  };
}

type BodyReadResult = { ok: true; text: string } | { ok: false; status: 400 | 413; error: string };

async function readBoundedText(request: Request, maxBytes: number): Promise<BodyReadResult> {
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader !== null) {
    const contentLength = Number(contentLengthHeader);
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      return { ok: false, status: 413, error: `Request body exceeds ${maxBytes} byte limit` };
    }
  }

  if (!request.body) {
    return { ok: true, text: "" };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        return { ok: false, status: 413, error: `Request body exceeds ${maxBytes} byte limit` };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, status: 400, error: "Failed to read request body" };
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return { ok: true, text: new TextDecoder().decode(combined) };
}

async function fetchLeaderboard(
  db: D1Database,
  mode: RunMode,
  dailyDate: string | null,
): Promise<RunEntry[]> {
  if (mode === "daily") {
    const result = await db
      .prepare(
        `SELECT id, callsign, mode, daily_date, seed, aspect, ascension, score,
                act_reached, floor_reached, won, deck_json, relics_json, duration_ms, created_at
         FROM runs
         WHERE mode = 'daily' AND daily_date = ?
         ORDER BY score DESC, created_at ASC
         LIMIT ?`,
      )
      .bind(dailyDate, LEADERBOARD_LIMIT)
      .all<RunRow>();
    return result.results.map(rowToRunEntry);
  }

  const result = await db
    .prepare(
      `SELECT id, callsign, mode, daily_date, seed, aspect, ascension, score,
              act_reached, floor_reached, won, deck_json, relics_json, duration_ms, created_at
       FROM runs
       WHERE mode = 'standard'
       ORDER BY score DESC, created_at ASC
       LIMIT ?`,
    )
    .bind(LEADERBOARD_LIMIT)
    .all<RunRow>();
  return result.results.map(rowToRunEntry);
}

const app = new Hono<{ Bindings: Env }>();

app.use("*", async (c, next) => {
  const startedAt = Date.now();
  const requestId = crypto.randomUUID();
  const path = new URL(c.req.url).pathname;

  await next();

  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");

  console.log(
    JSON.stringify({
      level: "info",
      event: "http_request",
      requestId,
      method: c.req.method,
      path,
      status: c.res.status,
      durationMs: Date.now() - startedAt,
      timestamp: new Date().toISOString(),
    }),
  );
});

app.onError((err, c) => {
  const path = new URL(c.req.url).pathname;
  console.log(
    JSON.stringify({
      level: "error",
      event: "unhandled_error",
      method: c.req.method,
      path,
      message: err.message,
      timestamp: new Date().toISOString(),
    }),
  );
  return c.json({ error: "Internal server error" }, 500);
});

app.get("/api/health", (c) => {
  return c.json({
    ok: true,
    service: SERVICE_NAME,
    version: SERVICE_VERSION,
    timestamp: new Date().toISOString(),
  });
});

app.get("/api/daily", async (c) => {
  const daily = getDailyChallenge();
  const leaderboard = await fetchLeaderboard(c.env.DB, "daily", daily.date);

  return c.json({
    date: daily.date,
    seed: daily.seed,
    modifier: daily.modifier,
    leaderboard,
  });
});

app.get("/api/leaderboard", async (c) => {
  const modeParam = c.req.query("mode") ?? "standard";
  if (modeParam !== "standard" && modeParam !== "daily") {
    return c.json({ error: 'Invalid mode parameter; expected "standard" or "daily"' }, 400);
  }

  let date: string | null = null;
  if (modeParam === "daily") {
    const requestedDate = c.req.query("date");
    if (requestedDate !== undefined) {
      if (!isValidUtcDateString(requestedDate)) {
        return c.json({ error: "Invalid date parameter; expected YYYY-MM-DD" }, 400);
      }
      date = requestedDate;
    } else {
      date = getUtcDateString();
    }
  }

  const entries = await fetchLeaderboard(c.env.DB, modeParam, date);
  return c.json({
    mode: modeParam,
    date,
    entries,
  });
});

app.post("/api/runs", async (c) => {
  const bodyRead = await readBoundedText(c.req.raw, MAX_RUN_BODY_BYTES);
  if (!bodyRead.ok) {
    return c.json({ error: bodyRead.error }, bodyRead.status);
  }

  let rawBody: unknown;
  try {
    rawBody = JSON.parse(bodyRead.text);
  } catch {
    return c.json({ error: "Invalid JSON body" }, 400);
  }

  const validation = validateRunSubmission(rawBody);
  if (!validation.ok) {
    return c.json({ error: validation.error }, 400);
  }

  const run = validation.data;
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  const deckJson = JSON.stringify(run.deck);
  const relicsJson = JSON.stringify(run.relics);
  const wonInt = run.won ? 1 : 0;

  await c.env.DB.prepare(
    `INSERT INTO runs (
       id, callsign, mode, daily_date, seed, aspect, ascension, score,
       act_reached, floor_reached, won, deck_json, relics_json, duration_ms, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      run.callsign,
      run.mode,
      run.dailyDate,
      run.seed,
      run.aspect,
      run.ascension,
      run.score,
      run.actReached,
      run.floorReached,
      wonInt,
      deckJson,
      relicsJson,
      run.durationMs,
      createdAt,
    )
    .run();

  let rankRow: RankRow | null;
  if (run.mode === "daily") {
    rankRow = await c.env.DB.prepare(
      `SELECT COUNT(*) AS ahead
       FROM runs
       WHERE mode = 'daily'
         AND daily_date = ?
         AND (score > ? OR (score = ? AND (created_at < ? OR (created_at = ? AND id < ?))))`,
    )
      .bind(run.dailyDate, run.score, run.score, createdAt, createdAt, id)
      .first<RankRow>();
  } else {
    rankRow = await c.env.DB.prepare(
      `SELECT COUNT(*) AS ahead
       FROM runs
       WHERE mode = 'standard'
         AND (score > ? OR (score = ? AND (created_at < ? OR (created_at = ? AND id < ?))))`,
    )
      .bind(run.score, run.score, createdAt, createdAt, id)
      .first<RankRow>();
  }

  const rank = Number(rankRow?.ahead ?? 0) + 1;
  const entry: RunEntry = {
    id,
    callsign: run.callsign,
    mode: run.mode,
    dailyDate: run.dailyDate,
    seed: run.seed,
    aspect: run.aspect,
    ascension: run.ascension,
    score: run.score,
    actReached: run.actReached,
    floorReached: run.floorReached,
    won: run.won,
    deck: run.deck,
    relics: run.relics,
    durationMs: run.durationMs,
    createdAt,
  };

  return c.json({ id, rank, entry }, 201);
});

app.get("/api/save/:profileId", async (c) => {
  const profileIdCheck = validateProfileId(c.req.param("profileId"));
  if (!profileIdCheck.ok) {
    return c.json({ error: profileIdCheck.error }, 400);
  }

  const row = await c.env.DB.prepare(
    `SELECT profile_id, payload_json, version, updated_at
     FROM cloud_saves
     WHERE profile_id = ?`,
  )
    .bind(profileIdCheck.data)
    .first<CloudSaveRow>();

  if (!row) {
    return c.json({ error: "Save not found" }, 404);
  }

  let payload: unknown;
  try {
    payload = JSON.parse(row.payload_json);
  } catch {
    return c.json({ error: "Stored save data is corrupted" }, 500);
  }

  return c.json({
    profileId: row.profile_id,
    payload,
    version: row.version,
    updatedAt: row.updated_at,
  });
});

app.put("/api/save/:profileId", async (c) => {
  const profileIdCheck = validateProfileId(c.req.param("profileId"));
  if (!profileIdCheck.ok) {
    return c.json({ error: profileIdCheck.error }, 400);
  }

  const bodyRead = await readBoundedText(c.req.raw, MAX_CLOUD_SAVE_BYTES);
  if (!bodyRead.ok) {
    return c.json({ error: bodyRead.error }, bodyRead.status);
  }

  const saveValidation = validateCloudSaveJson(bodyRead.text);
  if (!saveValidation.ok) {
    return c.json({ error: saveValidation.error }, 400);
  }

  const updatedAt = new Date().toISOString();
  await c.env.DB.prepare(
    `INSERT INTO cloud_saves (profile_id, payload_json, version, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(profile_id) DO UPDATE SET
       payload_json = excluded.payload_json,
       version = excluded.version,
       updated_at = excluded.updated_at`,
  )
    .bind(
      profileIdCheck.data,
      saveValidation.data.payloadJson,
      saveValidation.data.version,
      updatedAt,
    )
    .run();

  return c.json({ ok: true, updatedAt });
});

app.all("/api/*", (c) => {
  return c.json({ error: "Not found" }, 404);
});

app.all("*", (c) => c.env.ASSETS.fetch(c.req.raw));

export { app };

export default {
  fetch: app.fetch,
} satisfies ExportedHandler<Env>;
