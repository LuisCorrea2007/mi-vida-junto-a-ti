const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

// Regression guard: the route may remove database entries, but it must
// never call the Storage remove API, including after ambiguous upload errors.
// SQL cannot guarantee uniqueness of historical/shared file_path references.
test("entry deletion and upload failure never blindly delete media bytes", () => {
  const route = fs.readFileSync(
    path.join(__dirname, "../../src/routes/_authenticated/cine.tsx"),
    "utf8",
  );
  assert.match(route, /\.from\("cinema_movies"\)\s*\.delete\(\)/);
  assert.doesNotMatch(route, /\.storage\s*\.from\(["']cinema["']\)\s*\.remove\(/);
});
