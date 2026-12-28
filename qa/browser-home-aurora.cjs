/* QA against a mock-only loopback backend; no production user or write. */
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const out = process.env.QA_OUTPUT_DIR || "/tmp/aurora-home-qa";
const app = process.env.QA_APP_URL || "http://127.0.0.1:18831";
const backend = process.env.QA_BACKEND_URL || "http://127.0.0.1:18832";
const ids = ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"];
const key = (id) => "ne-home-layout-v1:" + id;
const today = new Date();
const date = (offset) => {
  const d = new Date(today);
  d.setDate(d.getDate() + offset);
  return (
    d.getFullYear() +
    "-" +
    String(d.getMonth() + 1).padStart(2, "0") +
    "-" +
    String(d.getDate()).padStart(2, "0")
  );
};
const results = [],
  errors = [],
  writes = [],
  blocked = [];
const fixtures = {
  events: [
    {
      id: "event-a",
      user_id: ids[0],
      title: "Cita sintética",
      date: date(1),
      time: "12:30:00",
      location: "Parque ficticio",
      category: "cita",
      created_at: today.toISOString(),
    },
  ],
  couple_tasks: [
    {
      id: "task-a",
      user_id: ids[0],
      title: "Pendiente vencido",
      category: "casa",
      assigned_to: ids[0],
      due_date: date(-2),
      is_done: false,
    },
    {
      id: "task-b",
      user_id: ids[1],
      title: "Pendiente próximo",
      category: "compras",
      assigned_to: ids[1],
      due_date: date(1),
      is_done: false,
    },
  ],
  notifications: [
    {
      id: "notice-a",
      user_id: ids[0],
      title: "Actividad sintética",
      message: "Texto de prueba",
      link: "/mensajes",
      created_at: today.toISOString(),
      type: "message",
      is_read: true,
    },
  ],
};
const profiles = ids.map((id, i) => ({
  id,
  name: "QA Persona " + (i + 1),
  email: "qa" + i + "@example.invalid",
  avatar_url: null,
  anniversary_date: "2024-02-14",
  location: null,
  latitude: null,
  longitude: null,
  location_shares_until: null,
  location_updated_at: null,
  created_at: "2024-01-01T00:00:00Z",
}));
function userData(i) {
  const user = {
    id: ids[i],
    email: profiles[i].email,
    aud: "authenticated",
    role: "authenticated",
    app_metadata: { provider: "email" },
    user_metadata: { name: profiles[i].name },
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  };
  const jwt =
    [
      { alg: "HS256", typ: "JWT" },
      {
        sub: user.id,
        aud: "authenticated",
        role: "authenticated",
        exp: Math.floor(Date.now() / 1000) + 3600,
      },
    ]
      .map((x) => Buffer.from(JSON.stringify(x)).toString("base64url"))
      .join(".") + ".synthetic";
  return {
    user,
    session: {
      access_token: jwt,
      refresh_token: "synthetic-refresh",
      token_type: "bearer",
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user,
    },
  };
}
async function createContext(browser, i, saved, options = {}) {
  const ctx = await browser.newContext({
    viewport: { width: 1366, height: 900 },
    serviceWorkers: "block",
    permissions: [],
    ...options,
  });
  const { user, session } = userData(i);
  const reads = [];
  if (saved)
    await ctx.addInitScript(({ key, value }) => {
      localStorage.setItem(key, value);
    }, saved);
  await ctx.route("**/*", async (route) => {
    const req = route.request(),
      u = new URL(req.url());
    if (u.origin === app) {
      if (req.method() !== "GET" && req.method() !== "HEAD") {
        writes.push("app " + req.method() + " " + u.pathname);
        return route.fulfill({ json: {} });
      }
      return route.continue();
    }
    if (u.origin !== backend) {
      blocked.push(u.origin);
      return route.abort();
    }
    const headers = {
      "access-control-allow-origin": app,
      "access-control-allow-headers": "*",
      "access-control-allow-methods": "GET,POST,PATCH,DELETE,OPTIONS",
      "access-control-expose-headers": "content-range",
      "content-range": "0-0/0",
    };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (u.pathname === "/auth/v1/token") return route.fulfill({ json: session, headers });
    if (u.pathname === "/auth/v1/user") return route.fulfill({ json: user, headers });
    if (u.pathname === "/auth/v1/logout") return route.fulfill({ status: 204, headers });
    if (u.pathname.includes("/rpc/")) return route.fulfill({ json: null, headers });
    const tab = u.pathname.split("/").pop();
    if (req.method() === "HEAD") return route.fulfill({ status: 200, headers, body: "" });
    if (req.method() !== "GET") {
      writes.push(req.method() + " " + u.pathname);
      return route.fulfill({ json: [], headers });
    }
    reads.push(tab);
    let data = fixtures[tab] ?? [];
    if (tab === "profiles")
      data = u.searchParams.has("id")
        ? profiles.filter((p) => u.searchParams.get("id").includes(p.id))
        : profiles;
    if (tab === "couple_members")
      data = ids.map((id) => ({ couple_id: "couple-fake", user_id: id }));
    if (tab === "couples") data = [{ id: "couple-fake", code: "synthetic", created_by: ids[0] }];
    if (tab === "notifications") data = data.filter((x) => x.user_id === user.id);
    const single = (req.headers().accept || "").includes("vnd.pgrst.object");
    return route.fulfill({ json: single ? (data[0] ?? null) : data, headers });
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(12_000);
  page.on("pageerror", (e) => errors.push(e.message.slice(0, 300)));
  return { ctx, page, reads, user };
}
async function login(page, user) {
  await page.goto(app + "/auth");
  await page.locator("#li-email").fill(user.email);
  await page.locator("#li-pass").fill("Synthetic1234!");
  await page
    .locator("form")
    .filter({ has: page.locator("#li-email") })
    .locator("button[type=submit]")
    .click();
  await page.waitForURL("**/panel");
  await page.getByRole("button", { name: "Personalizar inicio" }).waitFor();
}
async function test(name, task) {
  try {
    await task();
    results.push({ name, pass: true });
  } catch (e) {
    results.push({ name, pass: false, error: String(e.stack || e).slice(0, 2000) });
  }
  console.log(JSON.stringify(results.at(-1)));
}
const widgetIds = (page) =>
  page.locator("[data-home-widget]").evaluateAll((nodes) => nodes.map((n) => n.dataset.homeWidget));
const favoriteIds = (page) =>
  page
    .locator("[data-home-favorite]")
    .evaluateAll((nodes) => nodes.map((n) => n.dataset.homeFavorite));
const open = (page) => page.getByRole("button", { name: "Personalizar inicio" }).click();
const button = (page, name) => page.getByRole("button", { name, exact: true });
const save = (page) => button(page, "Guardar cambios").click();
async function noHorizontalOverflow(page, width, name) {
  const result = await page.evaluate(
    ({ width }) => {
      const doc = document.documentElement;
      const root =
        document.querySelector('[role="dialog"]') ||
        document.querySelector('main[data-screen="panel"]');
      const overflow = [...root.querySelectorAll("button,a[href],input")]
        .filter((e) => {
          const r = e.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && (r.right > width + 2 || r.left < -2);
        })
        .map((e) => ({
          text: (e.getAttribute("aria-label") || e.textContent || "").slice(0, 70),
          width: e.getBoundingClientRect().width,
          right: e.getBoundingClientRect().right,
        }));
      return {
        doc: doc.scrollWidth,
        client: doc.clientWidth,
        dpr: devicePixelRatio,
        overflow,
        dialogScroll: root.scrollWidth,
        dialogClient: root.clientWidth,
      };
    },
    { width },
  );
  assert.equal(result.client, width, name + " incorrect width");
  assert.ok(result.doc <= width + 2, JSON.stringify(result));
  assert.equal(result.overflow.length, 0, JSON.stringify(result));
  assert.ok(result.dialogScroll <= result.dialogClient + 2, JSON.stringify(result));
  return result;
}
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true,
    args: ["--mute-audio", "--disable-background-networking", "--disable-features=MediaRouter"],
  });
  try {
    const a = await createContext(browser, 0);
    const page = a.page;
    await test("login, defaults and live cards", async () => {
      await login(page, a.user);
      assert.equal((await widgetIds(page)).length, 11);
      assert.deepEqual(await favoriteIds(page), [
        "messages",
        "connection",
        "gallery",
        "calendar",
        "tasks",
        "cinema",
      ]);
      await page.getByText("Cita sintética", { exact: true }).waitFor();
      await page.getByText("Pendiente vencido", { exact: true }).waitFor();
      await page.getByText("Actividad sintética", { exact: true }).waitFor();
      assert.ok(await page.getByText("Vencida · 2 días", { exact: true }).isVisible());
      assert.ok(
        await page
          .locator('[data-home-widget="events"]')
          .getByText("Mañana", { exact: true })
          .isVisible(),
      );
      assert.ok(a.reads.includes("couple_tasks"));
      await page.screenshot({ path: path.join(out, "home-desktop.png"), fullPage: false });
    });
    await test("cancel changes; then reorder, hide and pin", async () => {
      await open(page);
      await page.getByRole("checkbox", { name: "Pendientes de los dos", exact: true }).uncheck();
      await button(page, "Cancelar").click();
      assert.ok((await widgetIds(page)).includes("tasks"));
      await open(page);
      await page.getByRole("checkbox", { name: "Pendientes de los dos", exact: true }).uncheck();
      await button(page, "Mover Actividad de tu pareja arriba").click();
      await button(page, "Mover Actividad de tu pareja arriba").click();
      await button(page, "Favoritos").click();
      await page.getByRole("checkbox", { name: "Cine juntos", exact: true }).click();
      await button(page, "Añadir Cine juntos a favoritos").waitFor();
      assert.equal(await page.evaluate(() => document.activeElement?.id), "home-selected-tasks");
      await button(page, "Añadir Nuestras metas a favoritos").click();
      assert.equal(await page.evaluate(() => document.activeElement?.id), "home-selected-goals");
      await button(page, "Mover Nuestras metas arriba").click();
      await save(page);
      assert.ok(!(await widgetIds(page)).includes("tasks"));
      assert.equal((await widgetIds(page))[1], "activity");
      assert.deepEqual(await favoriteIds(page), [
        "messages",
        "connection",
        "gallery",
        "calendar",
        "goals",
        "tasks",
      ]);
    });
    let stored;
    await test("persist after reload; hidden widget query disabled", async () => {
      stored = await page.evaluate((key) => localStorage.getItem(key), key(ids[0]));
      assert.ok(stored);
      a.reads.length = 0;
      await page.reload();
      await page.getByRole("button", { name: "Personalizar inicio" }).waitFor();
      await page.waitForTimeout(1000);
      assert.ok(!(await widgetIds(page)).includes("tasks"));
      assert.equal((await widgetIds(page))[1], "activity");
      assert.ok(!a.reads.includes("couple_tasks"), JSON.stringify(a.reads));
      assert.deepEqual(await favoriteIds(page), [
        "messages",
        "connection",
        "gallery",
        "calendar",
        "goals",
        "tasks",
      ]);
    });
    const b = await createContext(browser, 1, { key: key(ids[0]), value: stored ?? "{}" });
    await test("other account on the same device storage starts with its own defaults", async () => {
      await login(b.page, b.user);
      assert.equal((await widgetIds(b.page)).length, 11);
      assert.deepEqual(await favoriteIds(b.page), [
        "messages",
        "connection",
        "gallery",
        "calendar",
        "tasks",
        "cinema",
      ]);
      assert.equal(await b.page.evaluate((key) => localStorage.getItem(key), key(ids[1])), null);
    });
    await b.ctx.close();
    for (const [width, height, dpr, font] of [
      [280, 640, 4, 1],
      [320, 720, 3, 2],
      [390, 844, 3, 1],
      [568, 320, 3, 1],
      [768, 1024, 2, 1],
      [1920, 1080, 1, 1],
    ]) {
      const mctx = await createContext(
        browser,
        0,
        { key: key(ids[0]), value: stored ?? "{}" },
        {
          viewport: { width, height },
          deviceScaleFactor: dpr,
          isMobile: width < 1000,
          hasTouch: width < 1000,
          reducedMotion: "reduce",
        },
      );
      const mpage = mctx.page;
      await test(`layout and editor ${width}@${dpr}, text ${font}x`, async () => {
        await login(mpage, mctx.user);
        await mpage.addStyleTag({ content: `html{font-size:${font * 100}%!important}` });
        await noHorizontalOverflow(mpage, width, "panel");
        await open(mpage);
        await mpage.getByRole("dialog").waitFor();
        const m = await noHorizontalOverflow(mpage, width, "editor");
        assert.equal(m.dpr, dpr);
        // A button can technically fit while each letter wraps vertically. Reject that too.
        for (const tab of ["Bloques", "Favoritos"]) {
          const lines = await button(mpage, tab).evaluate((el) => {
            const text = [...el.childNodes].find(
              (n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim(),
            );
            const range = document.createRange();
            range.selectNodeContents(text);
            return range.getClientRects().length;
          });
          assert.equal(lines, 1, tab + " must be legible on a single line");
        }
        if (width === 280 || font === 2)
          await mpage.screenshot({
            path: path.join(out, `editor-${width}-text${font}.png`),
            scale: "css",
          });
        await button(mpage, "Favoritos").click();
        await noHorizontalOverflow(mpage, width, "favorites editor");
        await button(mpage, "Cancelar").click();
        assert.equal(await mpage.getByRole("dialog").count(), 0);
      });
      await mctx.ctx.close();
    }
    await test("all-hidden screen works and does not erase data", async () => {
      await open(page);
      for (const checkbox of await page.locator('[role="dialog"] input[type="checkbox"]').all()) {
        if (await checkbox.isChecked()) await checkbox.uncheck();
      }
      await button(page, "Favoritos").click();
      while (await page.locator('[role="dialog"] input[type="checkbox"]').count()) {
        await page.locator('[role="dialog"] input[type="checkbox"]').first().click();
      }
      await save(page);
      await page.getByText("Un inicio despejado", { exact: true }).waitFor();
      assert.deepEqual(await widgetIds(page), []);
      assert.deepEqual(await favoriteIds(page), []);
      assert.equal(writes.length, 0);
    });
    await test("reset original selections and navigate favorite", async () => {
      await open(page);
      await button(page, "Restablecer").click();
      await save(page);
      assert.equal((await widgetIds(page)).length, 11);
      assert.equal((await favoriteIds(page)).at(-1), "cinema");
      await page.locator('[data-home-favorite="calendar"]').click();
      await page.waitForURL("**/calendario");
    });
    await a.ctx.close();
  } finally {
    await browser.close();
    fs.writeFileSync(
      path.join(out, "results.json"),
      JSON.stringify({ results, errors, writes, blocked }, null, 2),
    );
    assert.ok(
      results.every((x) => x.pass) && errors.length === 0 && writes.length === 0,
      JSON.stringify({ failed: results.filter((x) => !x.pass), errors, writes }),
    );
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
