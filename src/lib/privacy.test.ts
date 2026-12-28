import { describe, it, expect } from "bun:test";
import {
  encryptBackup,
  decryptBackup,
  collectBackup,
  type BackupFetcher,
  type BackupData,
} from "./private-backup";
import { pushNotice, pushPreference } from "./notification-privacy";

const payload: BackupData = {
  version: 1,
  owner: "a",
  createdAt: "2026-01-01T00:00:00.000Z",
  sections: { notas: [{ id: "one", title: "texto privado" }] },
};
describe("encrypted private backup", () => {
  it("uses authenticated encryption, random salts and binds owner", async () => {
    const a = await encryptBackup(payload, "long test password");
    const b = await encryptBackup(payload, "long test password");
    expect(JSON.stringify(a)).not.toContain("texto privado");
    expect(a.salt).not.toBe(b.salt);
    expect(a.iv).not.toBe(b.iv);
    expect(await decryptBackup(a, "long test password", "a")).toEqual(payload);
    await expect(decryptBackup(a, "long test password", "b")).rejects.toThrow();
    await expect(decryptBackup(a, "wrong password", "a")).rejects.toThrow();
    const ciphertext = a.ciphertext.slice(0, -4) + "AAAA";
    await expect(decryptBackup({ ...a, ciphertext }, "long test password", "a")).rejects.toThrow();
  }, 20000);
  it("rejects weak passphrases and prevents stale-account exports", async () => {
    await expect(encryptBackup(payload, "short")).rejects.toThrow();
    let current = true;
    const fetch: BackupFetcher = async () => {
      current = false;
      return [];
    };
    await expect(collectBackup("a", fetch, () => current)).rejects.toThrow();
  });
  it("collects own bounded explicit fields only, rejects foreign rows", async () => {
    const fetch: BackupFetcher = async (table, columns, ownerColumn, owner, from, to) => {
      expect(owner).toBe("a");
      expect(columns).not.toContain("*");
      expect(to - from).toBeLessThan(300);
      return from === 0
        ? [{ id: "1", [ownerColumn]: "a", title: "ok", token: "sensitive", email: "hidden" }]
        : [];
    };
    const b = await collectBackup("a", fetch, () => true);
    expect(JSON.stringify(b)).not.toContain("sensitive");
    expect(JSON.stringify(b)).not.toContain("hidden");
    await expect(
      collectBackup(
        "a",
        async () => [{ user_id: "another", id: "other" }],
        () => true,
      ),
    ).rejects.toThrow();
  });
  it("halts oversized or unbounded exports", async () => {
    const rows = Array.from({ length: 200 }, (_, i) => ({
      user_id: "a",
      id: String(i),
      title: "x".repeat(50000),
    }));
    await expect(
      collectBackup(
        "a",
        async () => rows,
        () => true,
      ),
    ).rejects.toThrow();
  });
});
describe("notification privacy", () => {
  it("uses no sender text or links, defaults to hidden detail, suppresses stale or disabled accounts", () => {
    const msg = {
      recipient: "a",
      kind: "chat",
      title: "private",
      body: "secret",
      link: "/mensajes/secret",
    };
    expect(pushNotice(msg, null)).toBeNull();
    expect(pushNotice(msg, pushPreference("b"))).toBeNull();
    expect(pushNotice(msg, pushPreference("a"))).toEqual({
      title: "Nuestro Espacio",
      body: "Tienes un nuevo aviso",
      link: "/panel",
    });
    expect(pushNotice(msg, { ...pushPreference("a"), categories: [] })).toBeNull();
    expect(pushNotice(msg, { ...pushPreference("a"), showCategory: true })?.body).toBe(
      "Tienes un mensaje",
    );
  });
});
