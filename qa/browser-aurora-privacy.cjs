const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path");
const app = process.env.QA_APP_URL || "http://127.0.0.1:18895",
  backend = process.env.QA_BACKEND_URL || "http://127.0.0.1:18765";
const output = process.env.QA_OUTPUT_DIR || "/tmp/ne-aurora-privacy-browser";
fs.mkdirSync(output, { recursive: true });
const A = "11111111-1111-4111-8111-111111111111",
  B = "22222222-2222-4222-8222-222222222222";
const password = "synthetic backup only 1234";
const user = (id) => ({
  id,
  email: id === A ? "qa-a@example.invalid" : "qa-b@example.invalid",
  aud: "authenticated",
  role: "authenticated",
  app_metadata: { provider: "email" },
  user_metadata: { name: id === A ? "QA A" : "QA B" },
  created_at: "2026-01-01T00:00:00Z",
});
const token = (id) =>
  [
    { alg: "HS256", typ: "JWT" },
    {
      sub: id,
      aud: "authenticated",
      role: "authenticated",
      exp: Math.floor(Date.now() / 1000) + 3600,
    },
  ]
    .map((x) => Buffer.from(JSON.stringify(x)).toString("base64url"))
    .join(".") + ".synthetic";
const session = (id) => ({
  access_token: token(id),
  refresh_token: "synthetic-refresh",
  token_type: "bearer",
  expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  user: user(id),
});
const profile = (id) => ({
  id,
  name: id === A ? "QA A" : "QA B",
  email: user(id).email,
  avatar_url: null,
  anniversary_date: "2024-02-14",
  location: null,
  latitude: null,
  longitude: null,
});
const results = [],
  errors = [],
  blocked = [],
  reads = [];
(async () => {
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true,
    args: ["--mute-audio", "--disable-background-networking", "--disable-features=MediaRouter"],
  });
  try {
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 3,
      acceptDownloads: true,
    });
    let current = A;
    await ctx.route("**/*", async (route) => {
      const req = route.request(),
        u = new URL(req.url());
      if (u.origin === app) return route.continue();
      if (u.origin !== backend) {
        blocked.push(u.origin);
        return route.abort();
      }
      const headers = {
        "access-control-allow-origin": app,
        "access-control-allow-headers": "*",
        "access-control-allow-methods": "GET,POST,PATCH,DELETE,OPTIONS",
        "access-control-expose-headers": "content-range",
        "content-range": "0-0/1",
      };
      if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      if (u.pathname === "/auth/v1/token") {
        if (req.postDataJSON()?.email) current = req.postDataJSON().email.includes("qa-b") ? B : A;
        return route.fulfill({ status: 200, headers, json: session(current) });
      }
      if (u.pathname === "/auth/v1/user")
        return route.fulfill({ status: 200, headers, json: user(current) });
      if (u.pathname === "/auth/v1/logout") return route.fulfill({ status: 204, headers });
      if (u.pathname.includes("/rpc/")) return route.fulfill({ status: 200, headers, json: null });
      if (u.pathname.startsWith("/rest/v1/")) {
        const tab = u.pathname.split("/").pop(),
          owner = u.searchParams.get("user_id") || u.searchParams.get("id");
        reads.push({ tab, owner, select: u.searchParams.get("select") });
        let rows = [];
        if (tab === "profiles") {
          rows = [profile(A), profile(B)];
          if (owner?.startsWith("eq.")) rows = rows.filter((x) => x.id === owner.slice(3));
        }
        if (tab === "notes") {
          rows = [
            {
              id: "33333333-3333-4333-8333-333333333333",
              user_id: A,
              title: "QA Own",
              content: "SYNTHETIC-A-OWN",
              category: "general",
              created_at: "2026-12-27",
              updated_at: "2026-12-27",
            },
            {
              id: "44444444-4444-4444-8444-444444444444",
              user_id: B,
              title: "QA Partner",
              content: "SYNTHETIC-B-OTHER",
              category: "general",
            },
          ];
          if (owner?.startsWith("eq.")) rows = rows.filter((x) => x.user_id === owner.slice(3));
        }
        if (req.method() !== "GET") return route.fulfill({ status: 200, headers, json: [] });
        const single = req.headers().accept?.includes("application/vnd.pgrst.object+json");
        return route.fulfill({ status: 200, headers, json: single ? (rows[0] ?? null) : rows });
      }
      return route.fulfill({ status: 200, headers, json: [] });
    });
    const page = await ctx.newPage();
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("console", (msg) => {
      if (
        msg.type() === "error" &&
        !/Failed to load resource|net::ERR_|WebSocket connection/.test(msg.text())
      )
        errors.push(msg.text());
    });
    async function test(name, fn) {
      try {
        await fn();
        results.push({ name, pass: true });
      } catch (e) {
        results.push({ name, pass: false, error: String(e.stack || e).slice(0, 900) });
      }
      console.log(JSON.stringify(results.at(-1)));
    }
    async function idb(op, key, value) {
      return page.evaluate(
        ({ op, key, value }) =>
          new Promise((resolve, reject) => {
            const req = indexedDB.open("keyval-store", 1);
            req.onupgradeneeded = () => req.result.createObjectStore("keyval");
            req.onerror = () => reject(req.error);
            req.onsuccess = () => {
              const db = req.result;
              const tx = db.transaction("keyval", "readwrite"),
                store = tx.objectStore("keyval");
              const child =
                op === "put"
                  ? store.put(value, key)
                  : op === "keys"
                    ? store.getAllKeys()
                    : store.get(key);
              tx.oncomplete = () => {
                db.close();
                resolve(child.result ?? null);
              };
              tx.onerror = () => {
                db.close();
                reject(tx.error);
              };
            };
          }),
        { op, key, value },
      );
    }
    async function login(email) {
      await page.goto(app + "/auth");
      await page.waitForFunction(
        () => {
          const el = document.querySelector("#li-email");
          return (
            el &&
            Object.keys(el).some(
              (k) => k.startsWith("__reactProps") || k.startsWith("__reactFiber"),
            )
          );
        },
        null,
        { timeout: 90000 },
      );
      await page.locator("#li-email").fill(email);
      await page.locator("#li-pass").fill("Synthetic1234!");
      await page
        .locator("form")
        .filter({ has: page.locator("#li-email") })
        .locator("button[type=submit]")
        .click();
      await page.waitForURL("**/panel", { timeout: 90000 });
      await page.goto(app + "/ajustes");
      await page
        .getByRole("heading", { name: "Privacidad y copia cifrada" })
        .waitFor({ timeout: 90000 });
    }
    const vaultA = "ne-private-vault-v1:" + A,
      vaultB = "ne-private-vault-v1:" + B;
    await test("login A y limpieza snapshots legados", async () => {
      await page.goto(app + "/auth");
      await page.waitForFunction(
        () => {
          const el = document.querySelector("#li-email");
          return (
            el &&
            Object.keys(el).some(
              (k) => k.startsWith("__reactProps") || k.startsWith("__reactFiber"),
            )
          );
        },
        null,
        { timeout: 90000 },
      );
      await page.locator("#li-email").waitFor({ timeout: 90000 });
      await idb("put", "ne-private-query-v2:" + A, { data: "OLD-A-PLAINTEXT" });
      await idb("put", "ne-private-query-v2:" + B, { data: "OLD-B-PLAINTEXT" });
      await idb("put", vaultB, { ciphertext: "old" });
      await idb("put", "unrelated-feature", "keep");
      await page.evaluate(() =>
        localStorage.setItem(
          "ne-saved-accounts",
          JSON.stringify([
            { email: "old@example.invalid", name: "Old private", provider: "password" },
          ]),
        ),
      );
      await login(user(A).email);
      const keys = await idb("keys");
      assert(!keys.some((k) => String(k).startsWith("ne-private-query-v2:")));
      assert(!keys.includes(vaultB));
      assert(keys.includes("unrelated-feature"));
      assert.equal(await page.evaluate(() => localStorage.getItem("ne-saved-accounts")), null);
    });
    await test("formularios SSR no envían contraseña antes de hidratación", async () => {
      const noJs = await browser.newContext({ javaScriptEnabled: false });
      await noJs.route("**/*", (route) =>
        new URL(route.request().url()).origin === app ? route.continue() : route.abort(),
      );
      const plain = await noJs.newPage();
      await plain.goto(app + "/auth", { timeout: 90000 });
      const form = plain.locator("form").filter({ has: plain.locator("#li-email") });
      assert.equal(await form.getAttribute("method"), "post");
      assert(await form.locator('button[type="submit"]').isDisabled());
      await plain.locator("#li-email").fill("qa-ssr@example.invalid");
      await plain.locator("#li-pass").fill("SSR-SYNTHETIC-ONLY");
      await plain.locator("#li-pass").press("Enter");
      assert(!plain.url().includes("SSR-SYNTHETIC-ONLY"));
      assert(!plain.url().includes("qa-ssr"));
      await noJs.close();
    });
    let downloadPath;
    await test("descarga propia y vault cifrado", async () => {
      await page.locator("#backup-password").fill(password);
      await page.locator("#backup-confirm").fill(password);
      await page.getByText("Conservar además una copia cifrada").click();
      const dl = page.waitForEvent("download", { timeout: 90000 });
      await page.getByRole("button", { name: "Descargar copia cifrada" }).click();
      const file = await dl;
      downloadPath = path.join(output, "synthetic.nebackup");
      await file.saveAs(downloadPath);
      const downloaded = fs.readFileSync(downloadPath, "utf8");
      assert(!downloaded.includes("SYNTHETIC-A-OWN"));
      assert(!downloaded.includes("SYNTHETIC-B-OTHER"));
      assert(JSON.parse(downloaded).ciphertext);
      await page.getByRole("button", { name: "Abrir copia local" }).waitFor();
      const vault = await idb("get", vaultA);
      assert(vault.ciphertext);
      assert(!JSON.stringify(vault).includes("SYNTHETIC-A-OWN"));
      assert(
        reads.some(
          (x) => x.tab === "notes" && x.owner === "eq." + A && x.select.includes("content"),
        ),
      );
    });
    await test("contraseña incorrecta y apertura propia", async () => {
      await page.locator("#backup-password").fill("incorrect password 1234");
      await page.getByRole("button", { name: "Abrir copia local" }).click();
      await page
        .getByText("Contraseña incorrecta, copia modificada o cuenta diferente")
        .waitFor({ timeout: 90000 });
      await page.locator("#backup-password").fill(password);
      await page.getByRole("button", { name: "Abrir copia local" }).click();
      await page.getByText("Copia abierta", { exact: false }).waitFor({ timeout: 90000 });
      await page.getByText("notas · 1", { exact: true }).click();
      assert(await page.getByText("SYNTHETIC-A-OWN", { exact: false }).isVisible());
      assert.equal(await page.getByText("SYNTHETIC-B-OTHER", { exact: false }).count(), 0);
      await page.getByRole("button", { name: "Cerrar copia" }).click();
    });
    await test("responsive 280 CSS px DPR4 texto 200%", async () => {
      const cdp = await ctx.newCDPSession(page);
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: 280,
        height: 640,
        deviceScaleFactor: 4,
        mobile: true,
        screenWidth: 280,
        screenHeight: 640,
      });
      await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
      await page
        .getByRole("heading", { name: "Privacidad y copia cifrada" })
        .scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(output, "mobile-privacy.png") });
      const metrics = await page.evaluate(() => ({
        viewport: document.documentElement.clientWidth,
        documentWidth: document.documentElement.scrollWidth,
      }));
      assert(metrics.documentWidth <= metrics.viewport + 1, JSON.stringify(metrics));
      await cdp.send("Emulation.clearDeviceMetricsOverride");
      await page.evaluate(() => (document.documentElement.style.fontSize = ""));
    });
    await test("logout elimina vault, snapshots y preferencias; cuenta B no abre archivo A", async () => {
      await idb("put", "ne-push-preference-v1", {
        owner: A,
        categories: ["chat"],
        showCategory: false,
      });
      await page.getByRole("button", { name: "Cerrar sesión", exact: true }).click();
      await page.waitForURL("**/auth", { timeout: 90000 });
      await page.waitForFunction(
        async () =>
          await new Promise((resolve) => {
            const r = indexedDB.open("keyval-store", 1);
            r.onsuccess = () => {
              const db = r.result,
                tx = db.transaction("keyval", "readonly"),
                q = tx.objectStore("keyval").getAllKeys();
              q.onsuccess = () => {
                db.close();
                resolve(
                  !q.result.some(
                    (k) =>
                      String(k).startsWith("ne-private-vault-v1:") ||
                      String(k) === "ne-push-preference-v1",
                  ),
                );
              };
            };
          }),
        { timeout: 90000 },
      );
      await login(user(B).email);
      assert.equal(await page.getByRole("button", { name: "Abrir copia local" }).count(), 0);
      await page.locator("#backup-password").fill(password);
      await page
        .locator('input[accept=".nebackup,application/octet-stream"]')
        .setInputFiles(downloadPath);
      await page
        .getByText("Contraseña incorrecta, copia modificada o cuenta diferente")
        .waitFor({ timeout: 90000 });
    });
    await test("offline real worker sin datos, recuperación online", async () => {
      await page.evaluate(async () => {
        await navigator.serviceWorker.register("/app-sw.js", { scope: "/" });
        await navigator.serviceWorker.ready;
      });
      await page.waitForFunction(() => navigator.serviceWorker.controller !== null, {
        timeout: 90000,
      });
      await ctx.setOffline(true);
      await page.waitForFunction(() => !navigator.onLine, { timeout: 30000 });
      await page
        .getByRole("status")
        .filter({ hasText: "Sin conexión. Puedes ver" })
        .waitFor({ timeout: 30000 });
      await ctx.setOffline(false);
      await page
        .getByRole("status")
        .filter({ hasText: "Conexión recuperada" })
        .waitFor({ timeout: 30000 });
      const caches = await page.evaluate(async () => {
        const names = await window.caches.keys();
        if (
          !names.includes("nuestro-espacio-v6") ||
          names.some((n) => n.startsWith("nuestro-espacio") && n !== "nuestro-espacio-v6")
        )
          throw new Error("No se activó la caché actual o queda una versión obsoleta");
        const c = await window.caches.open("nuestro-espacio-v6");
        return (await c.keys()).map((k) => new URL(k.url).pathname);
      });
      assert(caches.includes("/offline.html"));
      assert(!caches.includes("/ajustes"));
      assert(!caches.includes("/panel"));
      await ctx.setOffline(true);
      await page.goto(app + "/ajustes", { waitUntil: "domcontentloaded" }).catch(() => {});
      await page
        .getByRole("heading", { name: "Sin conexión", exact: true })
        .waitFor({ timeout: 30000 });
      assert.equal(await page.getByText("SYNTHETIC-A-OWN", { exact: false }).count(), 0);
      assert.equal(await page.getByText("QA B", { exact: true }).count(), 0);
    });
    await ctx.close();
  } finally {
    await browser.close();
  }
  fs.writeFileSync(
    path.join(output, "results.json"),
    JSON.stringify(
      { results, errors, blocked: [...new Set(blocked)], reads: reads.length },
      null,
      2,
    ),
  );
  console.log(
    JSON.stringify({
      results: results.length,
      passed: results.filter((x) => x.pass).length,
      errors,
    }),
  );
  if (results.some((x) => !x.pass) || errors.length) process.exitCode = 1;
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
