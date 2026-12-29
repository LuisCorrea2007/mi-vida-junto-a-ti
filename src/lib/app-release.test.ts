import { expect, it } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appRelease } from "../../scripts/app-release.mjs";

it("release digest is stable, changes with shipped app inputs, ignores private and generated paths", () => {
  const root = mkdtempSync(join(tmpdir(), "ne-release-"));
  const put = (path: string, value: string) => writeFileSync(join(root, path), value);
  try {
    for (const dir of ["src", "public", "scripts", "src/generated", ".git", "node_modules"])
      mkdirSync(join(root, dir));
    for (const file of [
      "package.json",
      "bun.lock",
      "vite.config.ts",
      "tsconfig.json",
      "scripts/app-release.mjs",
    ])
      put(file, "fixture");
    put("src/main.ts", "A");
    put("public/icon.png", "B");
    const original = appRelease(root);
    expect(original).toMatch(/^[a-f0-9]{64}$/);
    expect(appRelease(root)).toBe(original);
    for (const file of [
      ".env",
      ".git/config",
      "node_modules/dist.js",
      "src/.env",
      "src/generated/file.ts",
      "src/main.test.ts",
      "src/routeTree.gen.ts",
      "private.json",
    ])
      put(file, "synthetic ignored fixture");
    expect(appRelease(root)).toBe(original);
    put("src/main.ts", "C");
    const changed = appRelease(root);
    expect(changed).not.toBe(original);
    put("public/icon.png", "D");
    const iconChanged=appRelease(root);
    expect(iconChanged).not.toBe(changed);
    put("public/_headers","/app-sw.js\n  Cache-Control: no-cache");
    expect(appRelease(root)).not.toBe(iconChanged);
    // Exact effective build inputs matter, regardless of env insertion order.
    const config = {
      VITE_SUPABASE_URL: "https://example.invalid",
      VITE_SUPABASE_PUBLISHABLE_KEY: "synthetic-public",
      VITE_SUPABASE_PROJECT_ID: "synthetic",
    };
    const configured = appRelease(root, config);
    expect(configured).toBe(
      appRelease(root, {
        VITE_SUPABASE_PROJECT_ID: config.VITE_SUPABASE_PROJECT_ID,
        VITE_SUPABASE_PUBLISHABLE_KEY: config.VITE_SUPABASE_PUBLISHABLE_KEY,
        VITE_SUPABASE_URL: config.VITE_SUPABASE_URL,
      }),
    );
    for (const key of Object.keys(config)) {
      expect(appRelease(root, { ...config, [key]: "changed" })).not.toBe(configured);
    }
    expect(
      appRelease(root, { ...config, PRIVATE_TOKEN: "synthetic-ignored" } as typeof config),
    ).toBe(configured);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
