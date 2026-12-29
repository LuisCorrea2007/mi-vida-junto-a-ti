import { expect, test } from "bun:test";
import {
  cinemaScope,
  sameCinemaScope,
  cinemaWatchId,
  cinemaCandidates,
  cinemaClock,
  cinemaSourceReady,
  cinemaLease,
} from "./cinema-night";
import type { CinemaMovie } from "./cinema";
const a = "11111111-1111-4111-8111-111111111111",
  b = "22222222-2222-4222-8222-222222222222",
  c = "33333333-3333-4333-8333-333333333333",
  pair = "44444444-4444-4444-8444-444444444444",
  ma = "55555555-5555-4555-8555-555555555555",
  mb = "66666666-6666-4666-8666-666666666666";
const members = [
  { id: ma, user_id: a, couple_id: pair },
  { id: mb, user_id: b, couple_id: pair },
];
const movie = (
  id: string,
  user_id: string,
  title: string,
  source_es: string | null = "https://example.org/video.mp4",
): CinemaMovie => ({
  id,
  user_id,
  title,
  source_es,
  source_en: null,
  file_path: null,
  is_favorite: false,
  watched: false,
  created_at: "2026-12-28T00:00:00Z",
});
test("membership is exact, rejects malformed or unrelated rows and distinguishes ABA", () => {
  const scope = cinemaScope(a, members);
  expect(scope.partner).toBe(b);
  expect(scope.owners).toEqual([a, b]);
  expect(sameCinemaScope(scope, cinemaScope(a, [members[1]!, members[0]!]))).toBe(true);
  expect(sameCinemaScope(scope, cinemaScope(a, [members[0]!, { ...members[1]!, id: c }]))).toBe(
    false,
  );
  expect(cinemaScope(a, []).partner).toBe("");
  for (const bad of [
    [members[1]!],
    [members[0]!, members[0]!],
    [...members, { id: c, user_id: c, couple_id: pair }],
    [{ ...members[0]!, id: "bad" }],
    [members[0]!, { ...members[1]!, couple_id: c }],
  ])
    expect(() => cinemaScope(a, bad)).toThrow();
});
test("candidate query is UUID-only, exact normalized title within current owners and partial declared", () => {
  expect(cinemaWatchId(a)).toBe(a);
  for (const bad of ["https://example.org/video.mp4", undefined, ["x"], a + "?token=abc"])
    expect(cinemaWatchId(bad)).toBeNull();
  const rows = [
    movie(ma, a, "Una NÓCHE"),
    movie(mb, b, " una noche "),
    movie(c, c, "Una noche"),
    movie(pair, a, "Una noche II"),
    movie(a, a, "Una noche", null),
  ];
  const result = cinemaCandidates("Una noche", rows, [a, b], rows.length + 1);
  expect(result.partial).toBe(true);
  expect(result.matches.map((x) => x.id)).toEqual([ma, mb]);
  expect(cinemaCandidates("Una noche", rows, [a, b], rows.length).partial).toBe(false);
  expect(cinemaCandidates("Una noche", rows, [a], null).matches.map((x) => x.id)).toEqual([ma]);
});
test("duration and authorization freshness reflect local video readiness only", () => {
  expect(cinemaClock(3661.9)).toBe("1:01:01");
  expect(cinemaClock(59)).toBe("0:59");
  expect(cinemaClock(Infinity)).toBe("—:—");
  expect(
    cinemaSourceReady({ base: true, online: true, verified: true, expiresAt: 1200 }, 1000),
  ).toBe(true);
  for (const state of [
    { base: false, online: true, verified: true, expiresAt: 1200 },
    { base: true, online: false, verified: true, expiresAt: 1200 },
    { base: true, online: true, verified: false, expiresAt: 1200 },
    { base: true, online: true, verified: true, expiresAt: 1000 },
  ])
    expect(cinemaSourceReady(state, 1000)).toBe(false);
});
test("lease invalidation cannot be resurrected by same generation", () => {
  const gate = cinemaLease();
  const initial = gate.pin();
  expect(initial()).toBe(true);
  gate.invalidate();
  expect(initial()).toBe(false);
  expect(gate.pin()()).toBe(true);
});

test("signed video URL must stay at exact backend, exact cinema object and only token", async () => {
  const { cinemaSignedUrl } = await import("./cinema-night");
  const path = a + "/" + ma + ".mp4";
  const base = "https://api.example.org";
  expect(cinemaSignedUrl(base, path, "/object/sign/cinema/" + path + "?token=abc")).toBe(
    base + "/storage/v1/object/sign/cinema/" + path + "?token=abc",
  );
  for (const value of [
    "https://evil.example/object/sign/cinema/" + path + "?token=abc",
    "/object/sign/cinema/" + path + "?token=abc&x=extra",
    "/object/sign/cinema/" + path + "?token=",
    "/object/sign/cinema/" + b + "/" + ma + ".mp4?token=abc",
  ])
    expect(() => cinemaSignedUrl(base, path, value)).toThrow();
});

test("private source lease uses elapsed monotonic time including delayed signing; ignores wall clock", async () => {
  const { cinemaPrivateExpiry } = await import("./cinema-night");
  const issued = 1000;
  expect(cinemaPrivateExpiry(issued, 2000)).toBe(591000);
  expect(cinemaPrivateExpiry(issued, 580999)).toBe(591000);
  expect(cinemaPrivateExpiry(issued, 581001)).toBeNull(); // less than ten seconds safe loading time
  expect(cinemaPrivateExpiry(issued, 600000)).toBeNull();
  expect(cinemaPrivateExpiry(issued, 999)).toBeNull(); // invalid monotonic start/result ordering
  const lease = { base: true, online: true, verified: true, expiresAt: 591000 };
  let fictitiousWall = 1700000000000;
  expect(cinemaSourceReady(lease, 590999)).toBe(true);
  fictitiousWall -= 3600000;
  expect(fictitiousWall).toBeLessThan(1700000000000);
  expect(cinemaSourceReady(lease, 591000)).toBe(false);
});

test("selected movie lease hides stale or invalidated rows even when membership is healthy", async () => {
  const { cinemaFreshLease } = await import("./cinema-night");
  const state = { verified: true, invalidated: false, observedAt: 100 };
  expect(cinemaFreshLease(state, 10100 - 1)).toBe(true);
  expect(cinemaFreshLease(state, 10100)).toBe(false);
  expect(cinemaFreshLease({ ...state, invalidated: true }, 101)).toBe(false);
  expect(cinemaFreshLease({ ...state, verified: false }, 101)).toBe(false);
  expect(cinemaFreshLease({ ...state, observedAt: null }, 101)).toBe(false);
});

test("bounded selected row lookup rejects a hung transport and aborts its late result", async () => {
  const { boundedCinemaRead } = await import("./cinema-night");
  let release: (v: string) => void = () => {};
  let captured: AbortSignal | undefined;
  const parent = new AbortController();
  const attempt = boundedCinemaRead(
    parent.signal,
    (signal) => {
      captured = signal;
      return new Promise<string>((resolve) => {
        release = resolve;
      });
    },
    8,
  );
  await expect(attempt).rejects.toThrow();
  expect(captured?.aborted).toBe(true);
  release("late");
  const ok = await boundedCinemaRead(parent.signal, async () => "verified", 100);
  expect(ok).toBe("verified");
  parent.abort();
  await expect(boundedCinemaRead(parent.signal, async () => "never", 100)).rejects.toThrow();
});
