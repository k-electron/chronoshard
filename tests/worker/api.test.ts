import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDailyChallenge, getUtcDateString, isValidUtcDateString } from "../../src/worker/daily";
import worker, { app, type RunEntry } from "../../src/worker/index";
import { MAX_CLOUD_SAVE_BYTES } from "../../src/worker/validation";

interface StoredRunRow {
  id: string;
  callsign: string;
  mode: "standard" | "daily";
  daily_date: string | null;
  seed: string;
  aspect: string;
  ascension: number;
  score: number;
  act_reached: number;
  floor_reached: number;
  won: number;
  deck_json: string;
  relics_json: string;
  duration_ms: number;
  created_at: string;
}

interface StoredCloudSaveRow {
  profile_id: string;
  payload_json: string;
  version: number;
  updated_at: string;
}

function makeD1Meta(): D1Meta & Record<string, unknown> {
  return {
    duration: 0.1,
    size_after: 0,
    rows_read: 0,
    rows_written: 0,
    last_row_id: 0,
    changed_db: false,
    changes: 0,
  };
}

class MockD1Database {
  public readonly runs: StoredRunRow[] = [];
  public readonly saves = new Map<string, StoredCloudSaveRow>();

  prepare(query: string): D1PreparedStatement {
    const db = this;
    const normalized = query.replace(/\s+/g, " ").trim();

    const makeStatement = (params: unknown[]): D1PreparedStatement => {
      const statement = {
        bind(...values: unknown[]): D1PreparedStatement {
          return makeStatement(values);
        },

        async first<T = Record<string, unknown>>(): Promise<T | null> {
          if (normalized.startsWith("SELECT COUNT(*) AS ahead FROM runs")) {
            let candidates: StoredRunRow[];
            let score: number;
            let createdAt: string;
            let id: string;

            if (normalized.includes("mode = 'daily'")) {
              const dailyDate = String(params[0]);
              score = Number(params[1]);
              createdAt = String(params[3]);
              id = String(params[5]);
              candidates = db.runs.filter((r) => r.mode === "daily" && r.daily_date === dailyDate);
            } else {
              score = Number(params[0]);
              createdAt = String(params[2]);
              id = String(params[4]);
              candidates = db.runs.filter((r) => r.mode === "standard");
            }

            const ahead = candidates.filter(
              (r) =>
                r.score > score ||
                (r.score === score &&
                  (r.created_at < createdAt || (r.created_at === createdAt && r.id < id))),
            ).length;

            return { ahead } as T;
          }

          if (normalized.startsWith("SELECT profile_id, payload_json, version, updated_at")) {
            const profileId = String(params[0]);
            const row = db.saves.get(profileId);
            return (row ?? null) as T | null;
          }

          throw new Error(`Unhandled first() query in mock D1: ${normalized}`);
        },

        async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
          if (normalized.startsWith("SELECT id, callsign, mode, daily_date")) {
            let filtered: StoredRunRow[];
            let limit: number;

            if (normalized.includes("mode = 'daily'")) {
              const dailyDate = String(params[0]);
              limit = Number(params[1]);
              filtered = db.runs.filter((r) => r.mode === "daily" && r.daily_date === dailyDate);
            } else {
              limit = Number(params[0]);
              filtered = db.runs.filter((r) => r.mode === "standard");
            }

            const sorted = [...filtered]
              .sort((a, b) => {
                if (b.score !== a.score) {
                  return b.score - a.score;
                }
                return a.created_at.localeCompare(b.created_at);
              })
              .slice(0, limit);

            return {
              results: sorted as T[],
              success: true,
              meta: makeD1Meta(),
            };
          }

          throw new Error(`Unhandled all() query in mock D1: ${normalized}`);
        },

        async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
          if (normalized.startsWith("INSERT INTO runs")) {
            const row: StoredRunRow = {
              id: String(params[0]),
              callsign: String(params[1]),
              mode: params[2] as "standard" | "daily",
              daily_date: params[3] === null ? null : String(params[3]),
              seed: String(params[4]),
              aspect: String(params[5]),
              ascension: Number(params[6]),
              score: Number(params[7]),
              act_reached: Number(params[8]),
              floor_reached: Number(params[9]),
              won: Number(params[10]),
              deck_json: String(params[11]),
              relics_json: String(params[12]),
              duration_ms: Number(params[13]),
              created_at: String(params[14]),
            };
            db.runs.push(row);
            return {
              results: [],
              success: true,
              meta: { ...makeD1Meta(), changed_db: true, changes: 1, rows_written: 1 },
            };
          }

          if (normalized.startsWith("INSERT INTO cloud_saves")) {
            const profileId = String(params[0]);
            const row: StoredCloudSaveRow = {
              profile_id: profileId,
              payload_json: String(params[1]),
              version: Number(params[2]),
              updated_at: String(params[3]),
            };
            db.saves.set(profileId, row);
            return {
              results: [],
              success: true,
              meta: { ...makeD1Meta(), changed_db: true, changes: 1, rows_written: 1 },
            };
          }

          throw new Error(`Unhandled run() query in mock D1: ${normalized}`);
        },

        async raw(): Promise<never> {
          throw new Error("raw() not implemented in mock D1");
        },
      };

      return statement as D1PreparedStatement;
    };

    return makeStatement([]);
  }
}

function createTestEnv(): {
  env: Env;
  mockDb: MockD1Database;
  assetsFetch: ReturnType<typeof vi.fn>;
} {
  const mockDb = new MockD1Database();
  const assetsFetch = vi.fn(
    async () =>
      new Response("<!doctype html><html><body>CHRONOSHARD</body></html>", {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
      }),
  );

  const env = {
    DB: mockDb as unknown as D1Database,
    ASSETS: { fetch: assetsFetch } as unknown as Fetcher,
  } satisfies Env;

  return { env, mockDb, assetsFetch };
}

function validRunPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    callsign: "VEX_01",
    mode: "standard",
    seed: "CS-TEST-1234",
    aspect: "chronomancer",
    ascension: 2,
    score: 14500,
    actReached: 3,
    floorReached: 24,
    won: true,
    deck: ["temporal_bolt", "time_split+", "phase_ward"],
    relics: ["prism_lens", "ember_core"],
    durationMs: 420_000,
    ...overrides,
  };
}

describe("Worker daily helpers", () => {
  it("generates deterministic seed and modifier for a given UTC date", () => {
    const first = getDailyChallenge("2026-12-28");
    const second = getDailyChallenge("2026-12-28");
    const other = getDailyChallenge("2026-12-29");

    expect(first).toEqual(second);
    expect(first.seed).toMatch(/^CS-20261228-[0-9A-F]{8}$/);
    expect(other.seed).not.toBe(first.seed);
  });

  it("validates real UTC calendar dates", () => {
    expect(isValidUtcDateString("2026-12-28")).toBe(true);
    expect(isValidUtcDateString("2024-02-29")).toBe(true);
    expect(isValidUtcDateString("2026-02-29")).toBe(false);
    expect(isValidUtcDateString("2026-13-01")).toBe(false);
    expect(isValidUtcDateString("26-12-28")).toBe(false);
  });
});

describe("CHRONOSHARD Worker API", () => {
  let env: Env;
  let mockDb: MockD1Database;
  let assetsFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const created = createTestEnv();
    env = created.env;
    mockDb = created.mockDb;
    assetsFetch = created.assetsFetch;
  });

  async function send(input: string, init?: RequestInit): Promise<Response> {
    const request = new Request(`https://chronoshard.example${input}`, init);
    return app.fetch(request, env);
  }

  it("exports Hono app fetch as default Worker fetch handler", () => {
    expect(worker.fetch).toBe(app.fetch);
  });

  it("GET /api/health returns service status and security headers", async () => {
    const res = await send("/api/health");
    expect(res.status).toBe(200);
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");

    const body = (await res.json()) as {
      ok: boolean;
      service: string;
      version: string;
      timestamp: string;
    };
    expect(body.ok).toBe(true);
    expect(body.service).toBe("chronoshard");
    expect(body.version).toBe("0.1.0");
    expect(Number.isNaN(Date.parse(body.timestamp))).toBe(false);
  });

  it("GET /api/daily returns today's deterministic seed, modifier, and daily leaderboard", async () => {
    const today = getUtcDateString();
    const expected = getDailyChallenge(today);

    mockDb.runs.push(
      {
        id: "r-daily-1",
        callsign: "ALPHA",
        mode: "daily",
        daily_date: today,
        seed: expected.seed,
        aspect: "pyroclast",
        ascension: 0,
        score: 9000,
        act_reached: 2,
        floor_reached: 16,
        won: 0,
        deck_json: JSON.stringify(["ignite"]),
        relics_json: JSON.stringify(["cinder_ring"]),
        duration_ms: 180_000,
        created_at: "2026-12-28T01:00:00.000Z",
      },
      {
        id: "r-other-day",
        callsign: "OLD",
        mode: "daily",
        daily_date: "2026-01-01",
        seed: "CS-20260101-00000000",
        aspect: "aegis",
        ascension: 0,
        score: 99999,
        act_reached: 3,
        floor_reached: 30,
        won: 1,
        deck_json: "[]",
        relics_json: "[]",
        duration_ms: 100_000,
        created_at: "2026-01-01T01:00:00.000Z",
      },
    );

    const res = await send("/api/daily");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      date: string;
      seed: string;
      modifier: { id: string; name: string; description: string };
      leaderboard: RunEntry[];
    };

    expect(body.date).toBe(today);
    expect(body.seed).toBe(expected.seed);
    expect(body.modifier).toEqual(expected.modifier);
    expect(body.leaderboard).toHaveLength(1);
    expect(body.leaderboard[0]?.callsign).toBe("ALPHA");
    expect(body.leaderboard[0]?.won).toBe(false);
  });

  it("POST /api/runs inserts a valid run, sanitizes callsign, and computes rank", async () => {
    const firstRes = await send("/api/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(validRunPayload({ callsign: "  ACE\u0007_1  ", score: 12000 })),
    });
    expect(firstRes.status).toBe(201);
    const first = (await firstRes.json()) as { id: string; rank: number; entry: RunEntry };
    expect(first.rank).toBe(1);
    expect(first.entry.callsign).toBe("ACE_1");
    expect(first.id).toMatch(/^[0-9a-f-]{36}$/);

    const higherRes = await send("/api/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(
        validRunPayload({ callsign: "NOVA", score: 25000, aspect: "pyroclast" }),
      ),
    });
    expect(higherRes.status).toBe(201);
    const higher = (await higherRes.json()) as { id: string; rank: number; entry: RunEntry };
    expect(higher.rank).toBe(1);

    const lowerRes = await send("/api/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(validRunPayload({ callsign: "ECHO", score: 5000, aspect: "aegis" })),
    });
    expect(lowerRes.status).toBe(201);
    const lower = (await lowerRes.json()) as { id: string; rank: number; entry: RunEntry };
    expect(lower.rank).toBe(3);

    const lbRes = await send("/api/leaderboard");
    expect(lbRes.status).toBe(200);
    const lb = (await lbRes.json()) as { mode: string; date: string | null; entries: RunEntry[] };
    expect(lb.mode).toBe("standard");
    expect(lb.date).toBeNull();
    expect(lb.entries.map((e) => e.callsign)).toEqual(["NOVA", "ACE_1", "ECHO"]);
  });

  it("POST /api/runs computes daily rank independently per dailyDate", async () => {
    const res1 = await send("/api/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(
        validRunPayload({ mode: "daily", dailyDate: "2026-12-28", score: 1000 }),
      ),
    });
    expect(res1.status).toBe(201);
    const body1 = (await res1.json()) as { rank: number };
    expect(body1.rank).toBe(1);

    const res2 = await send("/api/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(validRunPayload({ mode: "daily", dailyDate: "2026-12-29", score: 500 })),
    });
    expect(res2.status).toBe(201);
    const body2 = (await res2.json()) as { rank: number };
    expect(body2.rank).toBe(1);

    const lb = await send("/api/leaderboard?mode=daily&date=2026-12-28");
    expect(lb.status).toBe(200);
    const lbBody = (await lb.json()) as { mode: string; date: string; entries: RunEntry[] };
    expect(lbBody.mode).toBe("daily");
    expect(lbBody.date).toBe("2026-12-28");
    expect(lbBody.entries).toHaveLength(1);
    expect(lbBody.entries[0]?.score).toBe(1000);
  });

  it("GET /api/leaderboard caps results at 25 and breaks ties by created_at ASC", async () => {
    for (let i = 0; i < 30; i++) {
      mockDb.runs.push({
        id: `run-${i}`,
        callsign: `P${i}`,
        mode: "standard",
        daily_date: null,
        seed: "SEED",
        aspect: "chronomancer",
        ascension: 0,
        score: i >= 28 ? 50000 : i * 100,
        act_reached: 1,
        floor_reached: 5,
        won: 0,
        deck_json: "[]",
        relics_json: "[]",
        duration_ms: 10_000,
        created_at: `2026-12-28T00:${String(i).padStart(2, "0")}:00.000Z`,
      });
    }

    const res = await send("/api/leaderboard?mode=standard");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { entries: RunEntry[] };
    expect(body.entries).toHaveLength(25);
    expect(body.entries[0]?.id).toBe("run-28");
    expect(body.entries[1]?.id).toBe("run-29");
  });

  it("GET /api/leaderboard rejects invalid mode or date", async () => {
    expect((await send("/api/leaderboard?mode=ranked")).status).toBe(400);
    expect((await send("/api/leaderboard?mode=daily&date=2026-99-99")).status).toBe(400);
    expect((await send("/api/leaderboard?mode=daily&date=not-a-date")).status).toBe(400);
  });

  it.each([
    ["empty callsign", { callsign: "   " }],
    ["1-char callsign", { callsign: "A" }],
    ["too-long callsign", { callsign: "ABCDEFGHIJKLMNOPQRS" }],
    ["illegal callsign chars", { callsign: "ACE<script>" }],
    ["invalid mode", { mode: "arcade" }],
    ["daily missing date", { mode: "daily", dailyDate: undefined }],
    ["daily invalid date", { mode: "daily", dailyDate: "2026-02-30" }],
    ["invalid aspect", { aspect: "necromancer" }],
    ["ascension negative", { ascension: -1 }],
    ["ascension too high", { ascension: 11 }],
    ["ascension float", { ascension: 1.5 }],
    ["score negative", { score: -1 }],
    ["score too high", { score: 10_000_001 }],
    ["score float", { score: 123.4 }],
    ["act too low", { actReached: 0 }],
    ["act too high", { actReached: 4 }],
    ["floor too low", { floorReached: 0 }],
    ["floor too high", { floorReached: 31 }],
    ["duration too short", { durationMs: 999 }],
    ["duration too long", { durationMs: 36_000_001 }],
    ["deck too large", { deck: Array.from({ length: 61 }, (_, i) => `c${i}`) }],
    ["relics too large", { relics: Array.from({ length: 25 }, (_, i) => `r${i}`) }],
    ["non-string deck entry", { deck: ["ok", 42] }],
    ["empty seed", { seed: "  " }],
  ])("POST /api/runs rejects invalid input: %s", async (_label, override) => {
    const res = await send("/api/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(validRunPayload(override)),
    });
    expect(res.status).toBe(400);
  });

  it("POST /api/runs rejects malformed JSON", async () => {
    const res = await send("/api/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{bad json",
    });
    expect(res.status).toBe(400);
  });

  it("supports PUT and GET /api/save/:profileId with upsert", async () => {
    const profileId = "player_alpha-01";

    const missingRes = await send(`/api/save/${profileId}`);
    expect(missingRes.status).toBe(404);

    const putRes = await send(`/api/save/${profileId}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ version: 1, chronodust: 120, unlockedAspects: ["chronomancer"] }),
    });
    expect(putRes.status).toBe(200);
    const putBody = (await putRes.json()) as { ok: boolean; updatedAt: string };
    expect(putBody.ok).toBe(true);
    expect(Number.isNaN(Date.parse(putBody.updatedAt))).toBe(false);

    const getRes = await send(`/api/save/${profileId}`);
    expect(getRes.status).toBe(200);
    const getBody = (await getRes.json()) as {
      profileId: string;
      payload: { version: number; chronodust: number; unlockedAspects: string[] };
      version: number;
      updatedAt: string;
    };
    expect(getBody.profileId).toBe(profileId);
    expect(getBody.version).toBe(1);
    expect(getBody.payload.chronodust).toBe(120);

    const updateRes = await send(`/api/save/${profileId}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        version: 2,
        chronodust: 500,
        unlockedAspects: ["chronomancer", "pyroclast"],
      }),
    });
    expect(updateRes.status).toBe(200);

    const getUpdated = await send(`/api/save/${profileId}`);
    const updatedBody = (await getUpdated.json()) as {
      version: number;
      payload: { chronodust: number };
    };
    expect(updatedBody.version).toBe(2);
    expect(updatedBody.payload.chronodust).toBe(500);
  });

  it("rejects invalid profileId, bad save JSON, and oversized cloud saves", async () => {
    expect((await send("/api/save/short")).status).toBe(400);
    expect((await send("/api/save/bad!chars$here", { method: "PUT", body: "{}" })).status).toBe(
      400,
    );

    const badJsonRes = await send("/api/save/valid_profile_1", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: "not-json",
    });
    expect(badJsonRes.status).toBe(400);

    const arrayRes = await send("/api/save/valid_profile_1", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: "[1,2,3]",
    });
    expect(arrayRes.status).toBe(400);

    const oversized = JSON.stringify({ data: "x".repeat(MAX_CLOUD_SAVE_BYTES) });
    const tooBigRes = await send("/api/save/valid_profile_1", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: oversized,
    });
    expect(tooBigRes.status).toBe(413);
  });

  it("returns JSON 404 for unknown /api/* routes and falls back to ASSETS for SPA routes", async () => {
    const apiNotFound = await send("/api/does-not-exist");
    expect(apiNotFound.status).toBe(404);
    expect(await apiNotFound.json()).toEqual({ error: "Not found" });

    const spaRes = await send("/play/run/123");
    expect(spaRes.status).toBe(200);
    expect(assetsFetch).toHaveBeenCalledTimes(1);
    expect(await spaRes.text()).toContain("CHRONOSHARD");
  });
});
