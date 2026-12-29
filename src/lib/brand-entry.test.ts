import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
const read = (p: string) => readFileSync(new URL("../../" + p, import.meta.url), "utf8");
test("entry screen uses the same original brand mark as authenticated shell and navigation", () => {
  for (const file of [
    "src/routes/index.tsx",
    "src/routes/auth.tsx",
    "src/components/app-shell.tsx",
    "src/components/area-navigation.tsx",
  ])
    expect(read(file)).toContain("BrandMark");
  expect(existsSync(new URL("../../public/brand-mark.svg", import.meta.url))).toBe(true);
});
test("the landing creation CTA deep-links to registration and auth selects the requested mode", () => {
  expect(read("src/routes/index.tsx")).toContain('search={{ mode: "signup" }}');
  expect(read("src/routes/auth.tsx")).toContain("validateSearch");
});
test("new PWA icon revision invalidates the old cached public icon and manifest", () => {
  expect(read("public/app-sw.js")).toContain("nuestro-espacio-v7");
  const manifest = JSON.parse(read("public/manifest.json"));
  for (const icon of manifest.icons) {
    expect(icon.src).toContain("?v=3");
    const png = readFileSync(new URL("../../public" + icon.src.split("?")[0], import.meta.url));
    const [w, h] = icon.sizes.split("x").map(Number);
    expect(png.readUInt32BE(16)).toBe(w);
    expect(png.readUInt32BE(20)).toBe(h);
  }
});
test("password recovery handles trusted auth event instead of immediately redirecting to panel", () => {
  const auth = read("src/routes/auth.tsx");
  expect(auth).toContain('event === "PASSWORD_RECOVERY"');
  expect(auth).toContain("supabase.auth.updateUser({ password:");
  expect(auth).toContain("recoveryAccount.current");
});

test("auth SSR never submits password via GET before hydration", () => {
  const auth = read("src/routes/auth.tsx");
  expect((auth.match(/<form\b/g) || []).length).toBe(
    (auth.match(/<form\s+method="post"/g) || []).length,
  );
  expect(auth).toContain("disabled={!hydrated || loading}");
});
