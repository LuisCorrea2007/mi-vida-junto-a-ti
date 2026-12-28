import { describe, it, expect } from "bun:test";
import { QueryClient, dehydrate } from "@tanstack/react-query";
import {
  createAccountCache,
  accountCacheKey,
  LEGACY_CACHE_KEY,
  privateVaultKey,
} from "./account-cache";
const makeStore = () => {
  const data = new Map<string, unknown>();
  return {
    data,
    keys: async () => [...data.keys()],
    get: async (k: string) => data.get(k),
    set: async (k: string, v: unknown) => {
      data.set(k, v);
    },
    del: async (k: string) => {
      data.delete(k);
    },
  };
};
describe("private query cache", () => {
  it("purges all legacy plaintext snapshots rather than hydrate even same account", async () => {
    const s = makeStore(),
      previous = new QueryClient(),
      client = new QueryClient();
    previous.setQueryData(["notes"], [{ text: "synthetic A" }]);
    s.data.set(LEGACY_CACHE_KEY, { clientState: dehydrate(previous) });
    s.data.set(accountCacheKey("A"), {
      owner: "A",
      timestamp: Date.now(),
      state: dehydrate(previous),
    });
    s.data.set(accountCacheKey("B"), {
      owner: "B",
      timestamp: Date.now(),
      state: dehydrate(previous),
    });
    s.data.set(privateVaultKey("A"), { ciphertext: "a" });
    s.data.set(privateVaultKey("B"), { ciphertext: "b" });
    s.data.set("other-feature", "keep");
    const c = createAccountCache(client, s, 0);
    await c.setOwner("A");
    expect(client.getQueryData(["notes"])).toBeUndefined();
    expect([...s.data.keys()].sort()).toEqual(["other-feature", privateVaultKey("A")].sort());
    c.dispose();
  });
  it("keeps live memory only; logout purges vault and same-session queries", async () => {
    const s = makeStore(),
      client = new QueryClient(),
      c = createAccountCache(client, s, 0);
    await c.setOwner("A");
    client.setQueryData(["notes"], ["QA A"]);
    await c.flush();
    expect(s.data.has(accountCacheKey("A"))).toBe(false);
    s.data.set(privateVaultKey("A"), { ciphertext: "encrypted" });
    await c.setOwner(null);
    expect(client.getQueryData(["notes"])).toBeUndefined();
    expect(s.data.has(privateVaultKey("A"))).toBe(false);
    await c.setOwner("B");
    expect(client.getQueryData(["notes"])).toBeUndefined();
    c.dispose();
  });
  it("does not hydrate anything after identity change; repeated login retains current memory", async () => {
    const s = makeStore(),
      client = new QueryClient();
    const c = createAccountCache(client, s, 0);
    await c.setOwner("A");
    client.setQueryData(["notes"], ["A"]);
    await c.setOwner("A");
    expect(client.getQueryData(["notes"])).toEqual(["A"]);
    await c.setOwner("B");
    expect(client.getQueryData(["notes"])).toBeUndefined();
    c.dispose();
  });
  it("purges encrypted vaults on rapid logout and re-login even before cleanup runs", async () => {
    const s = makeStore(),
      client = new QueryClient(),
      c = createAccountCache(client, s);
    s.data.set(privateVaultKey("A"), { ciphertext: "old" });
    await c.setOwner("A");
    const logout = c.setOwner(null),
      login = c.setOwner("A");
    await Promise.all([logout, login]);
    expect(s.data.has(privateVaultKey("A"))).toBe(false);
    c.dispose();
  });
});
