// Synthetic only. Existing app local preview with mocked Supabase fixture.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const app = process.env.QA_APP_URL,
  out = process.env.QA_OUTPUT_DIR,
  backend = "http://127.0.0.1:18765";
if (!app || !/^http:\/\/127\.0\.0\.1:\d+$/.test(app) || !out)
  throw Error("loopback and output required");
fs.mkdirSync(out, { recursive: true });
const owner = "11111111-1111-4111-8111-111111111111",
  partner = "22222222-2222-4222-8222-222222222222",
  couple = "33333333-3333-4333-8333-333333333333",
  outsider = "99999999-9999-4999-8999-999999999999";
const id = (n) => "aaaaaaaa-aaaa-4aaa-8aaa-" + String(n).padStart(12, "0");
const user = {
  id: owner,
  email: "qa-a@example.invalid",
  aud: "authenticated",
  role: "authenticated",
  app_metadata: { provider: "email" },
  user_metadata: { name: "QA A" },
  created_at: "2026-01-01T00:00:00Z",
};
const jwt =
  [
    { alg: "HS256", typ: "JWT" },
    {
      sub: owner,
      aud: "authenticated",
      role: "authenticated",
      exp: Math.floor(Date.now() / 1000) + 3600,
    },
  ]
    .map((x) => Buffer.from(JSON.stringify(x)).toString("base64url"))
    .join(".") + ".synthetic";
const session = {
  access_token: jwt,
  refresh_token: "synthetic-refresh",
  token_type: "bearer",
  expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  user,
};
const records = {
  recipes: [
    { id: id(1), user_id: owner, title: "QA pasta favorita", minutes: 30, favorite: true },
    { id: id(2), user_id: owner, title: "QA receta muy larga", minutes: 180, favorite: true },
  ],
  watchlist: [
    { id: id(3), user_id: partner, title: "QA película compartida secreta", watched: false },
    { id: id(4), user_id: outsider, title: "QA outsider forbidden", watched: false },
  ],
  places: [
    {
      id: id(5),
      user_id: owner,
      name: "QA parque",
      city: "Ciudad QA",
      kind: "naturaleza",
      visited: false,
      rating: null,
    },
  ],
  wishes: [
    {
      id: id(6),
      user_id: owner,
      title: "QA deseo caro",
      category: "experiencia",
      budget: 30,
      is_completed: false,
    },
    {
      id: id(7),
      user_id: owner,
      title: "QA paseo",
      category: "experiencia",
      budget: 0,
      is_completed: false,
    },
  ],
  wish_votes: [{ wish_id: id(7), user_id: partner }],
  couple_goals: [
    { id: id(8), user_id: owner, title: "QA meta", is_completed: false, target_amount: 1000 },
  ],
  events: [],
};
let solo = false,
  failPlaces = false,
  uncertain = true,
  failReadback = false,
  memberGeneration = 1,
  heldRecipe = null,
  holdRecipe = false,
  failCalendar = false;
const requests = [],
  writes = [],
  errors = [],
  blocked = [],
  results = [];
(async () => {
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true,
    args: ["--disable-background-networking", "--mute-audio"],
  });
  const ctx = await browser.newContext({
    viewport: { width: 280, height: 710 },
    deviceScaleFactor: 4,
    serviceWorkers: "block",
  });
  try {
    await ctx.routeWebSocket("ws://127.0.0.1:18765/realtime/v1/websocket**", (ws) =>
      ws.onMessage((raw) => {
        try {
          const m = JSON.parse(raw.toString());
          if (["phx_join", "heartbeat", "phx_leave"].includes(m.event))
            ws.send(
              JSON.stringify({
                topic: m.topic,
                event: "phx_reply",
                ref: m.ref,
                payload: {
                  status: "ok",
                  response: { postgres_changes: m.payload?.config?.postgres_changes || [] },
                },
              }),
            );
        } catch {}
      }),
    );
    await ctx.route("**/*", async (route) => {
      const req = route.request(),
        u = new URL(req.url());
      if (u.origin === app && ["GET", "HEAD"].includes(req.method())) return route.continue();
      if (u.origin !== backend) {
        blocked.push(u.origin + u.pathname);
        return route.abort();
      }
      const h = {
        "access-control-allow-origin": app,
        "access-control-allow-headers": "*",
        "access-control-allow-methods": "GET,POST,OPTIONS",
        "access-control-expose-headers": "content-range",
        "content-range": "0-0/0",
      };
      if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: h });
      if (u.pathname === "/auth/v1/token")
        return route.fulfill({ status: 200, headers: h, json: session });
      if (u.pathname === "/auth/v1/user")
        return route.fulfill({ status: 200, headers: h, json: user });
      const tab = u.pathname.split("/").pop(),
        method = req.method();
      requests.push({ tab, method, query: u.search });
      if (method === "POST") {
        if (tab !== "events") {
          writes.push({ tab, blocked: true });
          return route.fulfill({
            status: 403,
            headers: h,
            json: { message: "unapproved synthetic write" },
          });
        }
        const row = req.postDataJSON();
        writes.push({ tab, row });
        if (records.events.some((x) => x.id === row.id))
          return route.fulfill({ status: 409, headers: h, json: { code: "23505" } });
        records.events.push({
          ...row,
          countdown_enabled: true,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });
        if (uncertain) {
          uncertain = false;
          failReadback = true;
          return route.fulfill({
            status: 503,
            headers: h,
            json: { message: "synthetic response lost after commit" },
          });
        }
        return route.fulfill({ status: 201, headers: h, body: "" });
      }
      if (failCalendar && tab === "events" && !u.searchParams.has("id"))
        return route.fulfill({
          status: 503,
          headers: h,
          json: { message: "synthetic calendar refresh unavailable" },
        });
      if (failReadback && tab === "events" && u.searchParams.has("id"))
        return route.fulfill({
          status: 503,
          headers: h,
          json: { message: "synthetic readback unavailable" },
        });
      if (holdRecipe && tab === "recipes") {
        holdRecipe = false;
        await new Promise((resolve) => {
          heldRecipe = resolve;
        });
      }
      if (failPlaces && tab === "places")
        return route.fulfill({ status: 503, headers: h, json: { message: "partial source" } });
      let rows = records[tab] || [];
      if (tab === "couple_members")
        rows = solo
          ? [{ id: id(20), couple_id: couple, user_id: owner }]
          : [
              { id: id(20), couple_id: couple, user_id: owner },
              { id: id(21 + memberGeneration), couple_id: couple, user_id: partner },
            ];
      if (tab === "profiles")
        rows = [
          { id: owner, name: "QA A" },
          { id: partner, name: "QA B" },
        ];
      if (tab === "couples") rows = [{ id: couple, created_by: owner, code: "synthetic" }];
      // Deliberately let outsider through watchlist to exercise the client owner defense.
      rows = rows.filter((row) =>
        [...u.searchParams.entries()].every(([k, v]) => {
          if (v.startsWith("eq.")) return String(row[k]) === v.slice(3);
          if (v.startsWith("in.("))
            return tab === "watchlist" && row.user_id === outsider
              ? true
              : v.slice(4, -1).split(",").includes(String(row[k]));
          return true;
        }),
      );
      if (method === "HEAD") return route.fulfill({ status: 200, headers: h, body: "" });
      return route.fulfill({
        status: 200,
        headers: h,
        json: (req.headers().accept || "").includes("vnd.pgrst.object") ? rows[0] || null : rows,
      });
    });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    const test = async (name, fn) => {
      try {
        await fn();
        results.push({ name, pass: true });
      } catch (e) {
        results.push({ name, pass: false, error: String(e.message) });
        await page.screenshot({path:path.join(out,`fail-${results.length}.png`),fullPage:true}).catch(()=>{});
      }
      console.log(results.at(-1));
    };
    await page.goto(app + "/auth");
    await page.locator("#li-email").fill(user.email);
    await page.locator("#li-pass").fill("Synthetic123!");
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.waitForURL("**/panel");
    await page.goto(app + "/planes");
    await test("Planes → Calendario, no source fetch before explicit planner search", async () => {
      await page.getByRole("link", { name: "Encontrar ideas" }).click();
      await page.getByRole("button", { name: "Encontrar plan" }).waitFor();
      const before = requests.length;
      await page.getByRole("button", { name: "Encontrar plan" }).click();
      await page.locator("#idea-pref").waitFor();
      assert.equal(
        requests
          .slice(before)
          .filter((r) =>
            ["places", "recipes", "wishes", "watchlist", "couple_goals"].includes(r.tab),
          ).length,
        0,
      );
      await page.locator("#idea-pref").selectOption("home");
      await page.locator("#idea-time").selectOption("60");
      await page.locator("#idea-budget").fill("0");
      await page.getByRole("button", { name: "Buscar ideas guardadas" }).click();
      await page.getByText("QA pasta favorita", { exact: true }).waitFor();
      await page.getByText("QA película compartida secreta", { exact: true }).waitFor();
      assert.equal(await page.getByText("QA receta muy larga", { exact: true }).count(), 0);
      assert.equal(await page.getByText("QA outsider forbidden", { exact: true }).count(), 0);
      assert.equal(writes.length, 0);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    });
    await test("partner suggestion drafts generic metadata; explicit lost-ack insert is verified once", async () => {
      const card = page.locator("li").filter({ hasText: "QA película compartida secreta" });
      await card.getByRole("button", { name: "Preparar cita" }).click();
      assert.equal(await page.locator("#idea-title").inputValue(), "Nuestra próxima cita");
      assert.equal(await page.locator("#idea-place").inputValue(), "");
      assert.equal(writes.length, 0);
      await page.locator("#idea-title").fill("QA propuesta confirmada");
      await page.getByRole("button", { name: "Confirmar en el calendario" }).click();
      await page.getByRole("button", { name: "Reintentar la misma propuesta" }).waitFor();
      assert.ok(await page.locator("#idea-title").isDisabled());
      assert.ok(await page.getByRole("button", { name: "Descartar borrador" }).isDisabled());
      assert.ok(await page.getByRole("button", { name: "Cerrar ideas" }).isDisabled());
      assert.equal(writes.length, 1);
      const attemptedId = records.events[0].id;
      failReadback = false;
      await page.getByRole("button", { name: "Reintentar la misma propuesta" }).click();
      await page.getByText("Cita propuesta. Está en el calendario.", { exact: true }).waitFor();
      assert.equal(records.events[0].id, attemptedId);
      assert.equal(records.events.length, 1);
      assert.equal(writes.length, 1);
      assert.equal(records.events[0].title, "QA propuesta confirmada");
      assert.ok(!JSON.stringify(records.events[0]).includes("secreta"));
      assert.equal(records.events[0].user_id, owner);
      assert.equal(records.events[0].is_recurring, false);
      assert.equal(writes.filter((w) => w.tab === "notifications").length, 0);
    });
    await test("same-pair replacement clears old draft and delayed result, even identical owner/partner/couple UUIDs", async () => {
      await page.getByRole("button", { name: "Encontrar plan" }).click();
      await page.locator("#idea-pref").selectOption("home");
      await page.getByRole("button", { name: "Buscar ideas guardadas" }).click();
      await page.getByText("QA película compartida secreta", { exact: true }).waitFor();
      await page
        .locator("li")
        .filter({ hasText: "QA película compartida secreta" })
        .getByRole("button", { name: "Preparar cita" })
        .click();
      await page.locator("#idea-title").fill("QA OLD GENERATION PRIVATE DRAFT");
      memberGeneration++;
      await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
      await page.getByRole("button", { name: "Buscar ideas guardadas" }).waitFor();
      assert.equal(await page.locator("#idea-title").count(), 0);
      holdRecipe = true;
      await page.getByRole("button", { name: "Buscar ideas guardadas" }).click();
      for (let i = 0; i < 50 && !heldRecipe; i++) await new Promise((r) => setTimeout(r, 50));
      assert.ok(heldRecipe, "delayed recipe query not started");
      memberGeneration++;
      await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
      await page.getByRole("button", { name: "Buscar ideas guardadas" }).waitFor();
      heldRecipe();
      heldRecipe = null;
      await page.waitForTimeout(300);
      assert.equal(
        await page.getByText("QA película compartida secreta", { exact: true }).count(),
        0,
      );
      assert.equal(await page.getByText("QA pasta favorita", { exact: true }).count(), 0);
      assert.equal(writes.length, 1);
      await page.getByRole("button", { name: "Cerrar ideas" }).click();
    });
    await test("partial error, no invented cost and unlink hides previous partner suggestions", async () => {
      failPlaces = true;
      await page.getByRole("button", { name: "Encontrar plan" }).click();
      await page.locator("#idea-pref").selectOption("home");
      await page.getByRole("button", { name: "Buscar ideas guardadas" }).click();
      await page.getByText("QA película compartida secreta", { exact: true }).waitFor();
      await page.getByText(/Resultados parciales:.*Lugares no disponible/).waitFor();
      solo = true;
      await page.evaluate(() => window.dispatchEvent(new Event("online")));
      await page.getByRole("button", { name: "Buscar ideas guardadas" }).waitFor();
      assert.equal(
        await page.getByText("QA película compartida secreta", { exact: true }).count(),
        0,
      );
      await page.locator("#idea-pref").selectOption("home");
      // Hold a harmless owner-only source while an ordinary exact-scope poll
      // occurs. The previous implementation canceled this read on any poll.
      holdRecipe=true;
      await page.getByRole("button", { name: "Buscar ideas guardadas" }).click();
      for(let i=0;i<100&&!heldRecipe;i++)await new Promise(r=>setTimeout(r,50));
      assert.ok(heldRecipe,"owner recipe read started");
      const scopedReads=()=>requests.filter(x=>x.tab==="couple_members"&&x.query.includes("id%2Ccouple_id%2Cuser_id")).length;
      const beforePoll=scopedReads();
      try{
        for(let i=0;i<220&&scopedReads()===beforePoll;i++)await new Promise(r=>setTimeout(r,50));
        assert.ok(scopedReads()>beforePoll,"ordinary verification occurred while source held");
      }finally{heldRecipe();heldRecipe=null;}
      await page.getByText("QA pasta favorita", { exact: true }).waitFor();
      await page.getByText(/Resultados parciales:.*Lugares no disponible/).waitFor();
      assert.equal(
        await page.getByText("QA película compartida secreta", { exact: true }).count(),
        0,
      );
      assert.equal(writes.length, 1);
    });
    await test("mobile draft controls and 200% text no horizontal overflow", async () => {
      await page
        .locator("li")
        .filter({ hasText: "QA pasta favorita" })
        .getByRole("button", { name: "Preparar cita" })
        .click();
      await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      assert.ok(await page.getByRole("button", { name: "Confirmar en el calendario" }).isVisible());
      await page.screenshot({ path: path.join(out, "date-draft-280-text200.png"), fullPage: true });
      assert.equal(writes.length, 1);
    });
    await test("ambiguous marker survives SPA route leave; offline and failed calendar cannot approve discard", async () => {
      await page.evaluate(() => {
        document.documentElement.style.fontSize = "";
        window.__dateSpaSentinel = "same-document";
      });
      uncertain = true;
      await page.locator("#idea-title").fill("QA second uncertain proposal");
      await page.getByRole("button", { name: "Confirmar en el calendario" }).click();
      await page.getByRole("button", { name: "Reintentar la misma propuesta" }).waitFor();
      assert.equal(writes.length, 2);
      await page.locator('a[href="/planes"]').first().click();
      await page.waitForURL("**/planes");
      await page.getByRole("link", { name: "Encontrar ideas" }).click();
      await page.getByText(/Una propuesta pudo haberse guardado/).waitFor();
      assert.equal(await page.evaluate(() => window.__dateSpaSentinel), "same-document");
      assert.equal(await page.locator("#idea-title").count(), 0);
      assert.ok(await page.getByRole("button", { name: "Ya revisé el calendario" }).isDisabled());
      await ctx.setOffline(true);
      await page.waitForFunction(() => !navigator.onLine);
      assert.ok(
        await page.getByRole("button", { name: "Revisar calendario", exact: true }).isDisabled(),
      );
      assert.ok(await page.getByRole("button", { name: "Ya revisé el calendario" }).isDisabled());
      failCalendar = true;
      await ctx.setOffline(false);
      await page.waitForFunction(() => navigator.onLine);
      await page.getByRole("button", { name: "Revisar calendario", exact: true }).click();
      await page
        .getByText("No se pudo comprobar un calendario actualizado. Reintenta con conexión.", {
          exact: true,
        })
        .waitFor();
      assert.ok(await page.getByRole("button", { name: "Ya revisé el calendario" }).isDisabled());
      failCalendar = false;
      await page.getByRole("button", { name: "Revisar calendario", exact: true }).click();
      await page.getByRole("button", { name: "Ya revisé el calendario" }).waitFor();
      await page.waitForFunction(() =>
        Array.from(document.querySelectorAll("button")).some(
          (b) => b.textContent?.trim() === "Ya revisé el calendario" && !b.disabled,
        ),
      );
      await page.getByRole("button", { name: "Ya revisé el calendario" }).click();
      await page.getByText(/Una propuesta pudo haberse guardado/).waitFor({ state: "hidden" });
      assert.equal(writes.length, 2, "review must not insert or retry anything");
    });
  } finally {
    await browser.close();
    fs.writeFileSync(
      path.join(out, "date-ideas-results.json"),
      JSON.stringify({ results, requests, writes, errors, blocked }, null, 2),
    );
  }
  if (results.some((x) => !x.pass) || errors.length || blocked.length) process.exitCode = 1;
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
