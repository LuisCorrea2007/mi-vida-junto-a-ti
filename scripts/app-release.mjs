// Only tracked-type application inputs; never .env, git, local data or build outputs.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export function appRelease(root) {
  const hash = createHash("sha256");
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
        /\.(?:[cm]?js|[cm]?ts|tsx|jsx|css|html|json|svg|png|jpe?g|webp|avif|ico|woff2?|txt)$/i.test(
          path,
        )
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
