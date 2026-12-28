import { expect, it } from "bun:test";
import { createReleaseChecker, readRelease } from "./release-update";

const current = "a".repeat(64);
const latest = "b".repeat(64);
const html = (value: string) =>
  `<!doctype html><html><head><meta name="ne-app-release" content="${value}"/></head></html>`;

it("only accepts the exact public release metadata, not arbitrary text", () => {
  expect(readRelease(html(latest))).toBe(latest);
  expect(readRelease(html("invalid"))).toBeNull();
  expect(readRelease(`<div>ne-app-release ${latest}</div>`)).toBeNull();
  expect(readRelease(html(current) + html(latest))).toBeNull();
});

it("checks only the anonymous uncached public page, suppresses overlapping/rate-limited reads and detects a new release", async () => {
  let now = 0;
  const requests: [string, RequestInit | undefined][] = [];
  let response!: (r: Response) => void;
  const check = createReleaseChecker(current, {
    now: () => now,
    fetch: (url, options) => {
      requests.push([String(url), options]);
      return new Promise((resolve) => {
        response = resolve;
      });
    },
  });
  const pending = check();
  expect(await check()).toBe(false);
  expect(requests.length).toBe(1);
  expect(requests[0]?.[0]).toBe("/");
  expect(requests[0]?.[1]).toMatchObject({
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
    referrerPolicy: "no-referrer",
  });
  response(new Response(html(current), { headers: { "content-type": "text/html" } }));
  expect(await pending).toBe(false);
  now = 299999;
  expect(await check()).toBe(false);
  now = 300000;
  const changed = check();
  response(new Response(html(latest), { headers: { "content-type": "text/html" } }));
  expect(await changed).toBe(true);
});

it("fails silently offline, on non-HTML/HTTP errors and malformed release markers", async () => {
  for (const response of [
    new Response(html(latest), { status: 503, headers: { "content-type": "text/html" } }),
    new Response(html(latest), { headers: { "content-type": "application/json" } }),
    new Response(html("invalid"), { headers: { "content-type": "text/html" } }),
    new Error("offline"),
  ]) {
    const check = createReleaseChecker(current, {
      now: () => 0,
      fetch: async () => {
        if (response instanceof Error) throw response;
        return response;
      },
    });
    expect(await check()).toBe(false);
  }
});
it("a reconnect can retry a failed read after bounded backoff, but not bypass a successful read's throttle", async () => {
  let now = 0,
    attempts = 0;
  const check = createReleaseChecker(current, {
    now: () => now,
    fetch: async () => {
      attempts++;
      if (attempts === 1) throw Error("connection lost");
      return new Response(html(latest), { headers: { "content-type": "text/html" } });
    },
  });
  expect(await check()).toBe(false);
  now = 14999;
  expect(await check(undefined, true)).toBe(false);
  expect(attempts).toBe(1);
  now = 15000;
  expect(await check(undefined, true)).toBe(true);
  now = 30000;
  expect(await check(undefined, true)).toBe(false);
  expect(attempts).toBe(2);
});
