import { describe, expect, it } from "vitest";
import { selectRouteFixture } from "../src/adapters/fixture/selection.js";
import { assignExplanationVariant } from "../src/experiments/assign.js";
import { buildRouteCacheKey } from "../src/cache/routeCacheKey.js";
import { LatencyHistogram } from "../src/metrics/latency.js";
import {
  newRequestId,
  sanitizeRequestId,
} from "../src/services/routeSearch.js";
import { MAX_REQUEST_ID_LENGTH } from "../src/constants.js";

describe("fixture selection", () => {
  it("selects baseline for empty lines", () => {
    const s = selectRouteFixture({
      originKey: "place:pl_carroll_st",
      destinationKey: "place:pl_bryant_park",
      selectedLineIds: [],
    });
    expect(s).toMatchObject({ kind: "fixture", fixture: "baseline-only" });
  });

  it("selects complete-match for F+B", () => {
    const s = selectRouteFixture({
      originKey: "place:pl_carroll_st",
      destinationKey: "place:pl_bryant_park",
      selectedLineIds: ["B", "F"],
    });
    expect(s).toMatchObject({ kind: "fixture", fixture: "complete-match" });
  });

  it("selects degraded for 7", () => {
    const s = selectRouteFixture({
      originKey: "place:pl_carroll_st",
      destinationKey: "place:pl_bryant_park",
      selectedLineIds: ["7"],
    });
    expect(s).toMatchObject({ kind: "fixture", fixture: "degraded-realtime" });
  });

  it("selects partial otherwise", () => {
    const s = selectRouteFixture({
      originKey: "place:pl_carroll_st",
      destinationKey: "place:pl_bryant_park",
      selectedLineIds: ["A", "G", "L"],
    });
    expect(s).toMatchObject({ kind: "fixture", fixture: "partial-match" });
  });
});

describe("experiments + cache key", () => {
  it("assigns explanation variant deterministically", () => {
    expect(assignExplanationVariant("req_a")).toBe(
      assignExplanationVariant("req_a"),
    );
    expect(assignExplanationVariant("req_a", "seed-1")).toBe(
      assignExplanationVariant("req_a", "seed-1"),
    );
  });

  it("builds stable route cache keys", () => {
    const a = buildRouteCacheKey({
      request: {
        origin: { placeId: "pl_a" },
        destination: { placeId: "pl_b" },
        timing: { type: "depart_now" },
        selectedLineIds: ["B", "F"],
      },
      selectedLineIds: ["F", "B"],
      staticDatasetVersion: "gtfs_fixture_v1",
      realtimeSnapshotId: "rt_fixture_v1",
      explanationVariant: "concise",
      nowMs: 1_700_000_000_000,
    });
    const b = buildRouteCacheKey({
      request: {
        origin: { placeId: "pl_a" },
        destination: { placeId: "pl_b" },
        timing: { type: "depart_now" },
        selectedLineIds: ["F", "B"],
      },
      selectedLineIds: ["B", "F"],
      staticDatasetVersion: "gtfs_fixture_v1",
      realtimeSnapshotId: "rt_fixture_v1",
      explanationVariant: "concise",
      nowMs: 1_700_000_000_000,
    });
    expect(a).toBe(b);
  });
});

describe("request id sanitization", () => {
  it("strips control chars and caps length", () => {
    expect(sanitizeRequestId("req_\u0001ok")).toBe("req_ok");
    const long = "r".repeat(200);
    expect(sanitizeRequestId(long)?.length).toBe(MAX_REQUEST_ID_LENGTH);
    expect(newRequestId("\u0000\u0007")).toMatch(/^req_/);
  });
});

describe("latency histogram", () => {
  it("records counts and approximate percentiles", () => {
    const h = new LatencyHistogram([10, 50, 100]);
    for (let i = 0; i < 50; i++) h.observe(5);
    for (let i = 0; i < 40; i++) h.observe(40);
    for (let i = 0; i < 9; i++) h.observe(80);
    h.observe(200);
    const snap = h.snapshot();
    expect(snap.count).toBe(100);
    expect(snap.p50Ms).toBe(10);
    expect(snap.p95Ms).toBe(100);
    expect(snap.p99Ms).toBe(100);
    expect(snap.maxMs).toBe(200);
  });
});

describe("bounded in-memory state", () => {
  it("MemoryCache drops expired entries and caps size", async () => {
    const { MemoryCache } = await import("../src/cache/memoryCache.js");
    const realNow = Date.now;
    let now = 1_000_000;
    Date.now = () => now;
    try {
      const cache = new MemoryCache<number>(1_000, 3);
      cache.set("a", 1);
      cache.set("b", 2);
      now += 2_000; // a, b expired and never read again
      cache.set("c", 3);
      expect(cache.size()).toBe(1);
      cache.set("d", 4);
      cache.set("e", 5);
      cache.set("f", 6); // full of live entries: evict oldest (c)
      expect(cache.size()).toBe(3);
      expect(cache.get("c")).toBeUndefined();
      expect(cache.get("f")).toBe(6);
      cache.set("d", 40); // overwrite does not evict
      expect(cache.get("e")).toBe(5);
      expect(cache.get("d")).toBe(40);
    } finally {
      Date.now = realNow;
    }
  });

  it("FixedWindowRateLimiter sweeps expired windows but keeps active ones", async () => {
    const { FixedWindowRateLimiter } = await import("../src/plugins/rateLimit.js");
    const limiter = new FixedWindowRateLimiter(1, 1_000);
    expect(limiter.allow("hot", 0)).toBe(true);
    for (let i = 0; i < 5_000; i++) limiter.allow(`ip-${i}`, 10_000 + i * 10);
    expect(limiter.size()).toBeLessThan(2_100);
    // "hot" window expired long ago: a fresh window starts
    expect(limiter.allow("hot", 60_000)).toBe(true);
    expect(limiter.allow("hot", 60_001)).toBe(false);
  });
});
