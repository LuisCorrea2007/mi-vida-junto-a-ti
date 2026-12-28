import { expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import vm from "node:vm";
function load(pref: unknown = null) {
  const events = new Map<string, ((e: any) => void)[]>(),
    stored: string[] = [],
    shown: unknown[] = [],
    cacheModes: unknown[] = [];
  const self = {
    location: { origin: "https://example.invalid" },
    addEventListener: (n: string, f: (e: any) => void) =>
      events.set(n, [...(events.get(n) || []), f]),
    registration: {
      showNotification: async (...args: unknown[]) => {
        shown.push(args);
      },
    },
    clients: {
      matchAll: async () => [],
      openWindow: async (_url?: string) => {},
      claim: async () => {},
    },
    skipWaiting: () => {},
  };
  const cache = {
    put: async (r: any) => {
      stored.push(r.url);
    },
    match: async () => undefined,
    keys: async () => [],
    delete: async () => true,
  };
  const indexedDB = {
    open: () => {
      const req: any = {
        result: {
          transaction: () => {
            const child: any = { result: pref };
            queueMicrotask(() => child.onsuccess?.());
            return { objectStore: () => ({ get: () => child }) };
          },
          close: () => {},
        },
      };
      queueMicrotask(() => req.onsuccess?.());
      return req;
    },
  };
  const scope = {
    self,
    URL,
    Response,
    Request,
    indexedDB,
    fetch: async (_req: unknown, options?: RequestInit) => {
      cacheModes.push(options?.cache);
      return new Response("<html>synthetic</html>", { headers: { "content-length": "22" } });
    },
    caches: {
      open: async () => cache,
      match: cache.match,
      keys: async () => [],
      delete: async () => true,
    },
  };
  vm.runInNewContext(readFileSync("public/app-sw.js", "utf8"), scope);
  return { events, stored, self, shown, cacheModes };
}
it("one worker has offline and push handlers", () => {
  const { events } = load();
  expect(events.has("fetch")).toBe(true);
  expect(events.has("push")).toBe(true);
  expect(events.has("notificationclick")).toBe(true);
});
it("does not persist any navigation or unversioned API, even public SSR", async () => {
  const { events, stored, cacheModes } = load();
  for (const [path, mode] of [
    ["/panel", "navigate"],
    ["/", "navigate"],
    ["/auth", "navigate"],
    ["/assets/private.json", "cors"],
    ["/assets/secret", "cors"],
    ["/assets/main-abcd1234.js?token=secret", "cors"],
  ]) {
    let reply: Promise<unknown> | undefined;
    events.get("fetch")![0]!({
      request: { method: "GET", url: "https://example.invalid" + path, mode },
      respondWith: (x: Promise<unknown>) => {
        reply = x;
      },
    });
    await reply;
  }
  expect(stored).toEqual([]);
  expect(cacheModes).toEqual(["no-store", "no-store", "no-store"]);
});
it("caches only hashed static assets", async () => {
  const { events, stored } = load();
  let reply: Promise<unknown> | undefined;
  events.get("fetch")![0]!({
    request: {
      method: "GET",
      url: "https://example.invalid/assets/main-abcd1234.js",
      mode: "cors",
    },
    respondWith: (x: Promise<unknown>) => {
      reply = x;
    },
  });
  await reply;
  expect(stored).toEqual(["https://example.invalid/assets/main-abcd1234.js"]);
});
it("push notifications ignore stale recipients, do not reveal body and only open panel", async () => {
  const { events, self, shown } = load({ owner: "a", categories: ["chat"], showCategory: false });
  let opened = "";
  self.clients.openWindow = async (url?: string) => {
    opened = url || "";
  };
  let result: Promise<unknown> | undefined;
  const push = (data: unknown) =>
    events.get("push")![0]!({
      data: { json: () => data },
      waitUntil: (p: Promise<unknown>) => {
        result = p;
      },
    });
  push({ recipient: "b", kind: "chat", title: "private" });
  await result;
  expect(shown.length).toBe(0);
  push({ recipient: "a", kind: "planes" });
  await result;
  expect(shown.length).toBe(0);
  push({
    recipient: "a",
    kind: "chat",
    title: "private",
    body: "secret",
    link: "https://external.invalid",
  });
  await result;
  expect(shown.length).toBe(1);
  expect(JSON.stringify(shown)).not.toContain("secret");
  expect(JSON.stringify(shown)).not.toContain("external.invalid");
  const click = (recipient: string) =>
    events.get("notificationclick")![0]!({
      notification: { data: { recipient, link: "https://external.invalid" }, close: () => {} },
      waitUntil: (p: Promise<unknown>) => {
        result = p;
      },
    });
  click("b");
  await result;
  expect(opened).toBe("");
  click("a");
  await result;
  expect(opened).toBe("https://example.invalid/panel");
});
