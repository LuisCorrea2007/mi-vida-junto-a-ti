// Synthetic, anonymous, exact built candidate only. No account, network writes or external origins.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const app = process.env.QA_APP_URL;
const out = process.env.QA_OUTPUT_DIR;
if (!app || !/^http:\/\/127\.0\.0\.1:\d+$/.test(app) || !out) {
  throw Error("QA_APP_URL must be loopback and QA_OUTPUT_DIR required");
}
fs.mkdirSync(out, { recursive: true });
(async () => {
  const results = [],
    errors = [],
    blocked = [];
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true,
    args: ["--mute-audio", "--disable-background-networking"],
  });
  const test = async (name, scenario) => {
    const ctx = await browser.newContext({
      viewport: { width: 320, height: 640 },
      serviceWorkers: "block",
    });
    let mode = "real",
      release = "",
      fetched = 0;
    try {
      await ctx.route("**/*", async (route) => {
        const req = route.request(),
          u = new URL(req.url());
        if (u.origin === app && ["GET", "HEAD"].includes(req.method())) {
          if (u.pathname === "/" && !req.isNavigationRequest()) {
            fetched++;
            if (mode !== "real")
              return route.fulfill({
                status: 200,
                contentType: "text/html",
                body:
                  mode === "different"
                    ? `<meta name="ne-app-release" content="${release === "a".repeat(64) ? "b".repeat(64) : "a".repeat(64)}"/>`
                    : '<meta name="ne-app-release" content="invalid"/>',
              });
          }
          return route.continue();
        }
        blocked.push(u.origin + u.pathname);
        return route.abort();
      });
      await ctx.addInitScript(() => {
        window.__qaReleaseRequests = [];
        // SSR/assets still load from loopback; emulate the hydrated tab's
        // connection state before any natural focus/pageshow event.
        window.__qaOnline = false;
        Object.defineProperty(navigator, "onLine", {
          configurable: true,
          get: () => window.__qaOnline,
        });
        const fetch = window.fetch.bind(window);
        window.fetch = (url, options) => {
          if (url === "/")
            window.__qaReleaseRequests.push({
              credentials: options?.credentials,
              cache: options?.cache,
              redirect: options?.redirect,
              referrerPolicy: options?.referrerPolicy,
            });
          return fetch(url, options);
        };
      });
      const page = await ctx.newPage();
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(app + "/auth");
      await page.locator("#li-email").waitFor();
      release = await page.locator('meta[name="ne-app-release"]').getAttribute("content");
      assert.match(release, /^[a-f0-9]{64}$/);
      const publicHtml = await ctx.request.get(app + "/");
      assert.equal(publicHtml.ok(), true);
      // Actual anonymous server HTML must use the same compiled release as the live client.
      assert.ok(
        (await publicHtml.text()).includes(`<meta name="ne-app-release" content="${release}"`),
      );
      await scenario({ page, setMode: (m) => (mode = m), getFetched: () => fetched });
      results.push({ name, success: true, release, fetched });
    } catch (e) {
      results.push({ name, success: false, error: e.message });
    } finally {
      await ctx.close();
    }
  };
  try {
    await test("actual same build silent; focus bursts bounded", async ({ page, getFetched }) => {
      await page.evaluate(() => {
        window.__qaOnline = true;
        window.dispatchEvent(new Event("focus"));
      });
      await page.waitForFunction(() => window.__qaReleaseRequests.length === 1);
      await page.evaluate(() => {
        for (let i = 0; i < 10; i++) window.dispatchEvent(new Event("focus"));
      });
      await page.waitForTimeout(1500);
      assert.equal(getFetched(), 1);
      assert.equal(await page.getByText("Nueva versión disponible.", { exact: false }).count(), 0);
    });
    await test("different release warns explicitly; never reloads unsaved email", async ({
      page,
      setMode,
      getFetched,
    }) => {
      await page.locator("#li-email").fill("synthetic-unsaved@example.invalid");
      setMode("different");
      await page.evaluate(() => {
        window.__qaOnline = true;
        window.dispatchEvent(new Event("focus"));
      });
      await page.getByRole("button", { name: "Actualizar aplicación" }).waitFor();
      const calls = await page.evaluate(() => window.__qaReleaseRequests);
      assert.deepEqual(calls, [
        {
          credentials: "omit",
          cache: "no-store",
          redirect: "error",
          referrerPolicy: "no-referrer",
        },
      ]);
      assert.equal(
        await page.locator("#li-email").inputValue(),
        "synthetic-unsaved@example.invalid",
      );
      assert.equal(getFetched(), 1);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await page.getByRole("button", { name: "Más tarde" }).click();
      assert.equal(
        await page.locator("#li-email").inputValue(),
        "synthetic-unsaved@example.invalid",
      );
      assert.equal(await page.getByText("Nueva versión disponible.", { exact: false }).count(), 0);
    });
    await test("synthetic offline to online without focus event detects update; unsaved input remains", async ({
      page,
      setMode,
      getFetched,
    }) => {
      setMode("different");
      await page.locator("#li-email").fill("reconnect-unsaved@example.invalid");
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await page.waitForTimeout(300);
      assert.equal(getFetched(), 0);
      await page.evaluate(() => {
        window.__qaOnline = true;
        window.dispatchEvent(new Event("online"));
      });
      await page.getByRole("button", { name: "Actualizar aplicación" }).waitFor();
      assert.equal(getFetched(), 1);
      assert.equal(
        await page.locator("#li-email").inputValue(),
        "reconnect-unsaved@example.invalid",
      );
      await page.getByRole("button", { name: "Más tarde" }).click();
      assert.equal(
        await page.locator("#li-email").inputValue(),
        "reconnect-unsaved@example.invalid",
      );
    });
    await test("malformed marker fails silently", async ({ page, setMode }) => {
      setMode("bad");
      await page.evaluate(() => {
        window.__qaOnline = true;
        window.dispatchEvent(new Event("focus"));
      });
      await page.waitForFunction(() => window.__qaReleaseRequests.length === 1);
      await page.waitForTimeout(1000);
      assert.equal(await page.getByText("Nueva versión disponible.", { exact: false }).count(), 0);
    });
  } finally {
    await browser.close();
    fs.writeFileSync(
      path.join(out, "release-update-results.json"),
      JSON.stringify({ results, errors, blocked }, null, 2),
    );
  }
  console.log(JSON.stringify({ results, errors, blocked }));
  if (results.some((x) => !x.success) || errors.length || blocked.length) process.exitCode = 1;
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
