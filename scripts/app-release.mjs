// Only shipped-type application inputs under src/public and named config/lock files.
// Never place local/private records in src or public: both are application build inputs.
// No .env, git, arbitrary environment variables or build outputs are read. The only
// effective config inputs are the three public backend values already compiled into JS.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export function appRelease(root, publicConfig = {}) {
  const hash = createHash("sha256");
  for (const key of [
    "VITE_SUPABASE_URL",
    "VITE_SUPABASE_PUBLISHABLE_KEY",
    "VITE_SUPABASE_PROJECT_ID",
  ]) {
    hash.update(JSON.stringify([key, publicConfig[key] ?? null]));
  }
  const files = [
    "package.json",
    "bun.lock",
    "vite.config.ts",
    "tsconfig.json",
    "scripts/app-release.mjs",
  ];
  const walk = (dir) => {
    for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
      if (
        entry.name.startsWith(".") ||
        ["node_modules", "dist", "generated", "coverage"].includes(entry.name)
      )
        continue;
      const path = dir + "/" + entry.name;
      if (entry.isDirectory()) walk(path);
      else if (
        entry.isFile() &&
        path !== "src/routeTree.gen.ts" &&
        !/\.test\.[jt]sx?$/.test(path) &&
        (path === "public/_headers" || /\.(?:[cm]?js|[cm]?ts|tsx|jsx|css|html|json|svg|png|jpe?g|webp|avif|ico|woff2?|txt)$/i.test(path))
      )
        files.push(path);
    }
  };
  walk("src");
  walk("public");
  for (const file of files.sort()) {
    const bytes = readFileSync(join(root, file));
    hash.update(JSON.stringify([file, bytes.length])).update(bytes);
  }
  return hash.digest("hex");
}
