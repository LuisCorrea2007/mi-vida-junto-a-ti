/** Loopback-only browser contract; all backend/network requests mocked.
 * Run after dedicated Chromium resource slot. No actual accounts/rows. */
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const app = process.env.QA_APP_URL || "http://127.0.0.1:18937";
if (new URL(app).hostname !== "127.0.0.1") throw Error("Loopback only");
const backend = "http://127.0.0.1:18765";
const A = "11111111-1111-4111-8111-111111111111",
  B = "22222222-2222-4222-8222-222222222222",
  O = "33333333-3333-4333-8333-333333333333",
  cid = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  rid = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const localDate = (d) =>
  [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
const now = new Date(),
  old = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
const today = localDate(now),
  yesterday = localDate(old);
const rituals = [
  {
    id: rid,
    user_id: A,
    title: "Paseo QA",
    detail: "Un momento sintético",
    cadence: "daily",
    created_at: "2026-01-01T00:00:00Z",
  },
];
let marks = [
  { ritual_id: rid, user_id: A, period: yesterday },
  { ritual_id: rid, user_id: O, period: yesterday },
];
let linked = true;
const writes = [],
  historyReads = [],
  errors = [],
  blocked = [];
const session = (id) => {
  const user = {
    id,
    email: `qa-${id.slice(0, 1)}@example.invalid`,
    aud: "authenticated",
    role: "authenticated",
    app_metadata: { provider: "email" },
    user_metadata: { name: "Persona QA" },
    created_at: "2026-01-01T00:00:00Z",
  };
  const token =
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
  return {
    user,
    access_token: token,
    refresh_token: "synthetic",
    token_type: "bearer",
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
  };
};
(async () => {
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true,
    args: ["--disable-background-networking", "--mute-audio"],
  });
  try {
    async function open(id, width = 390, dpr = 3, scopeControl = null) {
      let ritualPage = false;
      const ctx = await browser.newContext({
        viewport: { width, height: 844 },
        deviceScaleFactor: dpr,
        hasTouch: true,
        isMobile: true,
        serviceWorkers: "block",
      });
      const auth = session(id);
      await ctx.route("**/*", async (route) => {
        const r = route.request(),
          u = new URL(r.url()),
          method = r.method();
        if (u.origin === app)
          return method === "GET" || method === "HEAD"
            ? route.continue()
            : route.fulfill({ status: 200, json: { sent: 0 } });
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
        const send = (json, status = 200) => route.fulfill({ status, headers, json });
        if (method === "OPTIONS") return route.fulfill({ status: 204, headers });
        if (u.pathname === "/auth/v1/token") return send(auth);
        if (u.pathname === "/auth/v1/user") return send(auth.user);
        const tab = u.pathname.split("/").at(-1),
          paired = linked && id !== O,
          actors = paired ? [A, B] : [id];
        const one = (r.headers().accept || "").includes("vnd.pgrst.object");
        if (ritualPage && scopeControl) {
          if (tab === "couple_members") {
            if (scopeControl.mode === "delay") await scopeControl.gate;
            if (scopeControl.mode === "deny")
              return send({ code: "57014", message: "synthetic unavailable" }, 503);
          }
          if (
            scopeControl.mode !== "ready" &&
            ["couple_rituals", "ritual_completions"].includes(tab)
          )
            scopeControl.prematureReads++;
        }
        if (u.pathname.includes("/rpc/")) {
          if (tab === "ne_set_ritual_completion_v1") {
            const body = r.postDataJSON();
            writes.push(body);
            if (
              body._actor !== id ||
              body._owner !== A ||
              !actors.includes(A) ||
              body._couple !== (paired ? cid : null) ||
              body._partner !== (paired ? (id === A ? B : A) : null) ||
              body._period !== today ||
              body._cadence !== "daily"
            )
              return send({ code: "42501", message: "denied" }, 403);
            const old = marks.find(
              (m) => m.user_id === id && m.ritual_id === rid && m.period === body._period,
            );
            if (body._done && !old)
              marks.push({ ritual_id: rid, user_id: id, period: body._period });
            if (!body._done)
              marks = marks.filter(
                (m) => !(m.user_id === id && m.ritual_id === rid && m.period === body._period),
              );
            return send(body._done);
          }
          return send(null);
        }
        let data = [];
        if (tab === "profiles")
          data = actors.map((x) => ({
            id: x,
            name: "Persona QA",
            email: "qa@example.invalid",
            avatar_url: null,
            anniversary_date: null,
          }));
        if (tab === "couple_members")
          data = paired
            ? [
                { couple_id: cid, user_id: A },
                { couple_id: cid, user_id: B },
              ]
            : [];
        if (tab === "couples" && paired) data = [{ id: cid, code: "synthetic", created_by: A }];
        if (tab === "couple_rituals") data = rituals.filter((x) => actors.includes(x.user_id));
        if (tab === "ritual_completions") {
          assert.equal(method, "GET", "direct mark write");
          if (
            u.searchParams.has("period") &&
            u.searchParams.getAll("period").some((x) => x.startsWith("gte."))
          )
            historyReads.push({ actor: id, userFilter: u.searchParams.get("user_id") });
          // Intentionally inject a historical old actor row into fixture responses;
          // the UI must not display it even if an upstream response is stale.
          data = marks.filter((x) => actors.includes(x.user_id) || x.user_id === O);
        }
        if (method === "HEAD") return route.fulfill({ status: 200, headers, body: "" });
        return send(one ? (data[0] ?? null) : data);
      });
      const page = await ctx.newPage();
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(app + "/auth");
      await page.locator("#li-email").fill(auth.user.email);
      await page.locator("#li-pass").fill("Synthetic1234!");
      await page
        .locator("form")
        .filter({ has: page.locator("#li-email") })
        .locator("button[type=submit]")
        .click();
      await page.waitForURL("**/panel", { timeout: 45000 });
      ritualPage = true;
      await page.goto(app + "/rituales");

      await page
        .getByRole("heading", { name: "Nuestros rituales", exact: true })
        .waitFor({ timeout: 45000 });
      return { ctx, page };
    }
    // Deterministic slow membership: stable semantic h1 before authorisation,
    // no private rows or actionable control. Then revalidate and recover.
    let releaseScope;
    const pending = {
      mode: "delay",
      gate: new Promise((resolve) => (releaseScope = resolve)),
      prematureReads: 0,
    };
    let waiting;
    try {
      waiting = await open(A, 280, 4, pending);
      const main = waiting.page.locator('main[data-screen="rituales"]');
      await main.getByRole("status").filter({ hasText: "Preparando nuestros rituales" }).waitFor();
      assert.equal(await main.locator(".feature-header").count(), 1);
      assert.equal(
        await main.getByRole("heading", { name: "Nuestros rituales", exact: true }).count(),
        1,
      );
      assert.equal(
        await main.getByRole("button", { name: "Nuevo ritual", exact: true }).count(),
        0,
      );
      assert.equal(await main.getByText("Paseo QA", { exact: true }).count(), 0);
      assert.equal(pending.prematureReads, 0);
      await waiting.page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
      assert(
        await waiting.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      );
    } finally {
      pending.mode = "ready";
      releaseScope();
    }
    await waiting.page.getByText("Paseo QA", { exact: true }).waitFor();
    await waiting.ctx.close();

    const denied = { mode: "deny", prematureReads: 0 };
    const unavailable = await open(A, 1366, 1, denied);
    const refused = unavailable.page.locator('main[data-screen="rituales"]');
    await refused
      .getByRole("alert")
      .filter({ hasText: "No pudimos comprobar tu vínculo" })
      .waitFor();
    assert.equal(await refused.locator(".feature-header").count(), 1);
    assert.equal(
      await refused.getByRole("button", { name: "Nuevo ritual", exact: true }).count(),
      0,
    );
    assert.equal(await refused.getByText("Paseo QA", { exact: true }).count(), 0);
    assert.equal(denied.prematureReads, 0);
    await refused.getByRole("button", { name: "Reintentar", exact: true }).waitFor();
    denied.mode = "ready";
    await refused.getByRole("button", { name: "Reintentar", exact: true }).click();
    await refused.getByText("Paseo QA", { exact: true }).waitFor();
    await unavailable.ctx.close();

    const a = await open(A, 280, 4),
      b = await open(B);
    const cardA = a.page.locator("article").filter({ hasText: "Paseo QA" }),
      cardB = b.page.locator("article").filter({ hasText: "Paseo QA" });
    await cardA.waitFor();
    await cardB.waitFor();
    await cardA.getByRole("button", { name: "Historial de marcas" }).click();
    const history = cardA.getByRole("region", { name: "Historial de Paseo QA" });
    await history.getByText("Tú", { exact: true }).waitFor();
    assert.equal(await history.getByText("Tu amor", { exact: true }).count(), 0);
    assert.equal(await history.locator("li").count(), 1);
    assert(
      historyReads.some(
        (x) =>
          x.actor === A &&
          x.userFilter.includes(A) &&
          x.userFilter.includes(B) &&
          !x.userFilter.includes(O),
      ),
    );
    await a.page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
    await a.page.waitForTimeout(150);
    assert.equal(
      await a.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      true,
    );
    assert.equal(await a.page.evaluate(() => devicePixelRatio), 4);
    await a.page.evaluate(() => (document.documentElement.style.fontSize = ""));
    await cardA.getByRole("button", { name: /Lo viví hoy|Marcar Paseo QA/ }).click();
    await cardA.getByText("Tú: vivido").waitFor();
    assert.equal(writes[0]._done, true);
    assert.equal(writes[0]._actor, A);
    assert.equal(writes[0]._partner, B);
    await cardB.getByText("Tu amor: vivido").waitFor({ timeout: 15000 });
    await cardB.getByRole("button", { name: /Lo viví hoy|Marcar Paseo QA/ }).click();
    await cardA.getByText("Tu amor: vivido").waitFor({ timeout: 15000 });
    await cardA.getByRole("button", { name: /Deshacer mi marca/ }).click();
    await cardA.getByText("Tú: pendiente").waitFor();
    assert.equal(writes.at(-1)._done, false);
    assert(
      marks.some((m) => m.user_id === B && m.period === today) &&
        !marks.some((m) => m.user_id === A && m.period === today),
    );
    const outsider = await open(O);
    await outsider.page.getByText("Todavía no han creado un ritual.").waitFor();
    assert.equal(await outsider.page.getByText("Paseo QA").count(), 0);
    linked = false;
    await b.page
      .getByText("Puedes registrar tus momentos.", { exact: false })
      .waitFor({ timeout: 15000 });
    assert.equal(await b.page.getByText("Paseo QA").count(), 0);
    assert.equal(errors.length, 0, JSON.stringify(errors));
    assert.equal(writes.length, 3);
    console.log(
      JSON.stringify({
        pass: true,
        explicitCommands: writes.length,
        historyScoped: true,
        revoked: true,
        stablePendingHeader: true,
        stableDeniedHeader: true,
        noPrematureRitualReads: true,
        dpi280text200: true,
        pageErrors: errors.length,
      }),
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
