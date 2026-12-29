// Real service worker, synthetic public shell and old-cache sentinel. No account.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const app = process.env.QA_APP_URL,
  out = process.env.QA_OUTPUT_DIR;
if (!app || !/^http:\/\/127\.0\.0\.1:\d+$/.test(app) || !out)
  throw Error("QA_APP_URL must be loopback and QA_OUTPUT_DIR required");
fs.mkdirSync(out, { recursive: true });
(async () => {
  const evidence = { checks: [], errors: [], blocked: [] };
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true,
    args: ["--disable-background-networking"],
  });
  const ctx = await browser.newContext({
    serviceWorkers: "allow",
    viewport: { width: 320, height: 640 },
  });
  try {
    await ctx.route("**/*", (route) => {
      const req = route.request(),
        url = new URL(req.url());
      if (url.origin === app && ["GET", "HEAD"].includes(req.method())) return route.continue();
      evidence.blocked.push(url.origin + url.pathname);
      return route.abort();
    });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => evidence.errors.push(e.message));
    // No scripts other than our test registrations, no backend/session dependencies.
    await page.goto(app + "/offline.html");
    await page.evaluate(async () => {
      for(const old of ["nuestro-espacio-v3","nuestro-espacio-v4","nuestro-espacio-v6"])
        await (await caches.open(old)).put("/legacy-test",new Response("synthetic obsolete cache marker"));
      await (await caches.open("qa-unrelated")).put("/unrelated-marker",new Response("keep"));
      localStorage.setItem("qa-session-sentinel","keep");
      await navigator.serviceWorker.register("/app-sw.js", { scope: "/",updateViaCache:"none" });
      await navigator.serviceWorker.ready;
    });
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    const initial = await page.evaluate(async () => ({
      names: await caches.keys(),
      unrelated: await (await caches.match("/unrelated-marker")).text(),
      session:localStorage.getItem("qa-session-sentinel"),
      paths: (await (await caches.open("nuestro-espacio-v7")).keys()).map(
        (r) => new URL(r.url).pathname,
      ),
    }));
    assert.ok(initial.names.includes("nuestro-espacio-v7"));
    assert.ok(!initial.names.some(n=>["nuestro-espacio-v3","nuestro-espacio-v4","nuestro-espacio-v6"].includes(n)));
    assert.ok(initial.names.includes("qa-unrelated"));assert.equal(initial.unrelated,"keep");assert.equal(initial.session,"keep");
    assert.ok(initial.paths.includes("/offline.html"));
    evidence.checks.push({
      name: "v7 activation drops legacy app caches only, preserves session and offline shell",
      initial,
    });
    const root = await ctx.request.get(app + "/");
    assert.ok(root.ok());
    const html = await root.text();
    const candidates = [
      ...new Set(
        Array.from(
          html.matchAll(/(?:href|src)="(\/assets\/[\w.-]+-[\w-]{8,}\.(?:js|css))"/g),
          (m) => m[1],
        ),
      ),
    ];
    assert.ok(candidates.length > 0);
    // Actual immutable built assets, not fake browser route interception.
    const assetResults = await page.evaluate(
      async (paths) => {
        const results = [];
        for (const p of paths) {
          const res = await fetch(p);
          const headers = Object.fromEntries(res.headers.entries());
          await res.arrayBuffer();
          results.push({
            path: p,
            status: res.status,
            mime: headers["content-type"],
            control: headers["cache-control"],
            size: headers["content-length"],
            vary: headers.vary,
          });
        }
        const cache = await caches.open("nuestro-espacio-v7");
        return { results, paths: (await cache.keys()).map((r) => new URL(r.url).pathname) };
      },
      candidates.slice(0, 8),
    );
    assert.ok(assetResults.results.every((r) => r.status === 200));
    assert.ok(
      assetResults.paths.some((p) => candidates.includes(p)),
      "no actual immutable candidate asset was cacheable",
    );
    evidence.checks.push({
      name: "actual hashed CSS/JS cache entries after anonymous network",
      ...assetResults,
    });
    await page.evaluate(async () => {
      await Promise.all(
        ["/manifest.json", "/favicon.png", "/"].map(async (p) => {
          const r = await fetch(p);
          await r.arrayBuffer();
        }),
      );
    });
    const finalPaths = await page.evaluate(async () =>
      (await (await caches.open("nuestro-espacio-v7")).keys()).map((r) => new URL(r.url).pathname),
    );
    for (const p of ["/manifest.json", "/favicon.png", "/", "/panel", "/auth"])
      assert.ok(!finalPaths.includes(p));
    evidence.checks.push({
      name: "unversioned icons, manifest and HTML absent from actual cache",
      finalPaths,
    });
    await ctx.setOffline(true);
    await page.goto(app + "/panel", { waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: "Sin conexión", exact: true }).waitFor();
    assert.equal(await page.getByText("Comprobando sesión", { exact: false }).count(), 0);
    evidence.checks.push({ name: "offline navigation shows public generic fallback" });
    await ctx.setOffline(false);
    assert.equal(evidence.errors.length, 0);
    assert.equal(evidence.blocked.length, 0);
  } catch (e) {
    evidence.failure = e.message;
    process.exitCode = 1;
  } finally {
    await browser.close();
    fs.writeFileSync(
      path.join(out, "release-worker-results.json"),
      JSON.stringify(evidence, null, 2),
    );
    console.log(JSON.stringify(evidence));
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
