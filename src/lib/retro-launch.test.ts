import { describe, expect, test } from "bun:test";
import { safePspPlayerUrl } from "./retro-launch";
const live = "https://espacionuestro.app",
  approved = "https://isolated-retro-test.pages.dev",
  path = "/player", localPath = "/player.html";
describe("PSP destination gate", () => {
  test("production fails closed before authorization", () =>
    expect(safePspPlayerUrl(approved + path, live, "")).toBeNull());
  test("only exact approved separate HTTPS origin", () => {
    expect(safePspPlayerUrl(approved + path, live, approved)).toBe(approved + path);
    expect(safePspPlayerUrl("https://other.pages.dev" + path, live, approved)).toBeNull();
    expect(safePspPlayerUrl(live + path, live, live)).toBeNull();
    expect(
      safePspPlayerUrl("http://isolated-retro-test.pages.dev" + path, live, approved),
    ).toBeNull();
  });
  test("no credentials, identifiers, redirects or unexpected path", () => {
    for (const u of [
      approved + path + "?uid=synthetic",
      approved + path + "#token",
      approved + "/",
      approved + "/redirect",
      approved + localPath,
      approved.replace("https://", "https://synthetic:bad@") + path,
      "javascript:alert(1)",
    ])
      expect(safePspPlayerUrl(u, live, approved)).toBeNull();
  });
  test("one exact loopback player only on local app", () => {
    const localPlayer = "http://127.0.0.1:18551" + localPath;
    expect(safePspPlayerUrl(localPlayer, "http://127.0.0.1:18797", "")).toBe(localPlayer);
    expect(safePspPlayerUrl(localPlayer, live, "")).toBeNull();
    expect(
      safePspPlayerUrl("http://127.0.0.1:18552" + localPath, "http://127.0.0.1:18797", ""),
    ).toBeNull();
  });
});
