const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const fs = require("fs");
const path = require("path");
const out = process.env.QA_OUTPUT_DIR || __dirname;
fs.mkdirSync(out, { recursive: true });
const app = process.env.QA_APP_URL || "http://127.0.0.1:18923";
if (new URL(app).hostname !== "127.0.0.1") throw Error("Only loopback QA allowed");
const user = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "qa-a@example.invalid",
  aud: "authenticated",
  role: "authenticated",
  app_metadata: { provider: "email" },
  user_metadata: { name: "Persona QA A" },
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};
const partner = "22222222-2222-4222-8222-222222222222",
  couple = "33333333-3333-4333-8333-333333333333";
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
const session = {
  access_token: jwt,
  refresh_token: "synthetic-refresh",
  token_type: "bearer",
  expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  user,
};
const profiles = [
  {
    id: user.id,
    name: "Persona QA A",
    email: user.email,
    avatar_url: null,
    anniversary_date: "2024-02-14",
    location: null,
    latitude: null,
    longitude: null,
    location_shares_until: null,
    location_updated_at: null,
  },
  {
    id: partner,
    name: "Persona QA B",
    email: "qa-b@example.invalid",
    avatar_url: null,
    anniversary_date: "2024-02-14",
    location: null,
    latitude: null,
    longitude: null,
    location_shares_until: null,
    location_updated_at: null,
  },
];
const reqs = [],
  writes = [],
  errors = [],
  blocked = [],
  results = [],
  records = new Map();
const routes = [];
const bookDedicationReads = [];
let blockedBookSelects = 0;
let failNotification = false,
  failMessage = false,
  failResponse = false;
let failSearch = false;
const uid = (n) => "aaaaaaaa-aaaa-4aaa-8aaa-" + String(n).padStart(12, "0");

const day = new Date();
const key = (d) =>
  [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
const next = new Date(day);
next.setDate(day.getDate() + 1);
const seed = { created_at: "2026-12-25T19:00:00Z", updated_at: "2026-12-25T19:01:00Z" };
records.set("couple_tasks", [
  {
    ...seed,
    id: uid(900),
    user_id: partner,
    title: "Pendiente compartido QA",
    category: "casa",
    assigned_to: partner,
    is_done: false,
    done_by: null,
    done_at: null,
    due_date: key(next),
  },
]);
records.set("couple_goals", [
  {
    ...seed,
    id: uid(902),
    user_id: partner,
    title: "Meta compartida QA",
    description: null,
    emoji: "star",
    target_amount: 100,
    deadline: key(next),
    is_completed: false,
  },
]);
records.set("events", [
  {
    ...seed,
    id: uid(910),
    user_id: partner,
    title: "Plan compartido QA",
    date: key(next),
    time: "17:00:00",
    category: "romantica",
    description: "QA",
    location: "Lugar de prueba",
    countdown_enabled: true,
    is_recurring: false,
    recurrence_rule: null,
    reminder_minutes: null,
  },
]);
(async () => {
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true,
    args: ["--mute-audio", "--disable-background-networking", "--disable-features=MediaRouter"],
  });
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    acceptDownloads: true,
    serviceWorkers: "block",
    permissions: [],
  });
  await ctx.routeWebSocket("ws://127.0.0.1:18765/realtime/v1/websocket**", (ws) => {
    ws.onMessage((raw) => {
      try {
        const m = JSON.parse(raw.toString());
        if (m.event === "phx_join" || m.event === "heartbeat" || m.event === "phx_leave")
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
    });
  });
  await ctx.route("**/*", async (route) => {
    const req = route.request(),
      u = new URL(req.url());
    if (u.origin === app) {
      if (req.method() !== "GET" && req.method() !== "HEAD") {
        blocked.push("local non-GET " + u.pathname);
        return route.fulfill({ status: 200, json: { sent: 0 } });
      }
      return route.continue();
    }
    if (u.origin !== "http://127.0.0.1:18765") {
      blocked.push(u.hostname);
      return route.abort();
    }
    reqs.push(req.method() + " " + u.pathname);
    const headers = {
      "access-control-allow-origin": app,
      "access-control-allow-headers": "*",
      "access-control-allow-methods": "GET,POST,PATCH,DELETE,OPTIONS",
      "access-control-expose-headers": "content-range",
      "content-range": "0-0/0",
    };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (u.pathname === "/auth/v1/token")
      return route.fulfill({ status: 200, headers, json: session });
    if (u.pathname === "/auth/v1/user") return route.fulfill({ status: 200, headers, json: user });
    if (u.pathname === "/auth/v1/logout") return route.fulfill({ status: 204, headers });
    if (u.pathname.includes("/storage/v1/object/sign/") && req.method() === "POST")
      return route.fulfill({
        status: 200,
        headers,
        json: { signedURL: "/object/sign/media/qa-image.jpg?token=synthetic" },
      });
    if (u.pathname.includes("/storage/v1/object/sign/") && req.method() === "GET")
      return route.fulfill({
        status: 200,
        headers: { ...headers, "content-type": "image/jpeg" },
        body: fs.readFileSync(path.join(__dirname, "../src/assets/arcade-room.jpg")),
      });
    if (u.pathname.endsWith("/rpc/ne_read_book_dedication_v1")) {
      const id = req.postDataJSON().p_book_id;
      bookDedicationReads.push(id);
      const b = (records.get("dedicated_books") || []).find((b) => b.id === id);
      return route.fulfill({
        status: 200,
        headers,
        json:
          b && (b.user_id === user.id || Date.parse(b.unlock_at) <= Date.now())
            ? b.dedication
            : null,
      });
    }
    if (u.pathname.includes("/rpc/")) return route.fulfill({ status: 200, headers, json: null });
    const tab = u.pathname.split("/").pop();
    if (
      tab === "dedicated_books" &&
      req.method() === "GET" &&
      /(?:^|,)dedication(?:,|$)|\*/.test(u.searchParams.get("select") || "*")
    ) {
      blockedBookSelects++;
      return route.fulfill({
        status: 403,
        headers,
        json: { message: "QA columna privada", code: "42501" },
      });
    }

    let data = records.get(tab) || [];
    if (tab === "profiles")
      data = u.searchParams.has("id")
        ? profiles.filter((p) => u.searchParams.get("id").includes(p.id))
        : profiles;
    if (tab === "couple_members")
      data = [
        { id: "44444444-4444-4444-8444-444444444441", couple_id: couple, user_id: user.id },
        { id: "44444444-4444-4444-8444-444444444442", couple_id: couple, user_id: partner },
      ];
    if (tab === "couples") data = [{ id: couple, code: "synthetic", created_by: user.id }];
    if (!["profiles", "couple_members", "couples"].includes(tab)) {
      const matches = (row) =>
        [...u.searchParams.entries()].every(([k, v]) => {
          if (v.startsWith("eq.")) return String(row[k]) === v.slice(3);
          if (v === "is.null") return row[k] == null;
          if (v.startsWith("ilike."))
            return String(row[k] ?? "")
              .toLowerCase()
              .includes(v.slice(6).replace(/^%|%$/g, "").toLowerCase());
          if (v.startsWith("in.(")) return v.slice(4, -1).split(",").includes(String(row[k]));
          if (v.startsWith("gte.")) return String(row[k]) >= v.slice(4);
          return true;
        });
      if (
        tab === "places" &&
        failSearch &&
        [...u.searchParams.values()].some((v) => v.startsWith("ilike."))
      )
        return route.fulfill({
          status: 503,
          headers,
          json: { message: "QA fallo parcial", code: "QA" },
        });
      if (req.method() === "HEAD") {
        const count = data.filter(matches).length;
        return route.fulfill({
          status: 200,
          headers: {
            ...headers,
            "content-range": count ? "0-" + (count - 1) + "/" + count : "*/0",
          },
          body: "",
        });
      }

      if (req.method() === "POST") {
        writes.push("POST " + tab);
        if (
          (tab === "notifications" && failNotification) ||
          (tab === "private_messages" && failMessage) ||
          (tab === "event_responses" && failResponse)
        )
          return route.fulfill({
            status: 403,
            headers,
            json: { message: "QA rechazo simulado", code: "42501" },
          });
        let body = req.postDataJSON();
        let next = (Array.isArray(body) ? body : [body]).map((v) => ({
          id: require("crypto").randomUUID(),
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          archived_at: null,
          is_archived: false,
          watched: false,
          kept_at: null,
          cooked_count: 0,
          favorite: false,
          is_favorite: false,
          rating: null,
          guess: null,
          correct: null,
          opened_at: null,
          read_at: null,
          is_read: false,
          is_completed: false,
          is_done: false,
          is_opened: false,
          unlocked: false,
          ...v,
        }));
        if (tab === "event_responses" && u.searchParams.get("on_conflict") === "event_id,user_id") {
          const existing = data.find(
            (r) => r.event_id === next[0].event_id && r.user_id === next[0].user_id,
          );
          if (existing) {
            Object.assign(existing, { response_status: next[0].response_status });
            next = [existing];
          } else data = [...data, ...next];
          records.set(tab, data);
        } else records.set(tab, [...data, ...next]);
        data = next;
      } else if (req.method() === "PATCH") {
        writes.push("PATCH " + tab);
        let body = req.postDataJSON();
        const apply = (v) => ({
          ...v,
          ...body,
          updated_at: new Date().toISOString(),
          ...(tab === "couple_tasks" && "is_done" in body
            ? {
                done_at: body.is_done ? new Date().toISOString() : null,
                done_by: body.is_done ? user.id : null,
              }
            : {}),
        });
        let updated = data.filter(matches).map(apply);
        records.set(
          tab,
          data.map((v) => (matches(v) ? apply(v) : v)),
        );
        data = updated;
      } else if (req.method() === "DELETE") {
        writes.push("DELETE " + tab);
        const removed = data.filter(matches);
        records.set(
          tab,
          data.filter((v) => !matches(v)),
        );
        data = removed;
      } else if (req.method() === "GET") {
        data = data.filter(matches);
        if (u.searchParams.get("order")?.startsWith("created_at.desc"))
          data = [...data].sort(
            (a, b) =>
              String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")) ||
              String(b.id).localeCompare(String(a.id)),
          );
        const offset = Number(u.searchParams.get("offset") || 0),
          limit = Number(u.searchParams.get("limit") || data.length);
        data = data.slice(offset, offset + limit);
        if (tab === "dedicated_books") data = data.map(({ dedication, ...metadata }) => metadata);
        if (tab === "dedicated_book_chapters")
          data = data.filter((c) => {
            const b = (records.get("dedicated_books") || []).find((b) => b.id === c.book_id);
            return b && (b.user_id === user.id || Date.parse(b.unlock_at) <= Date.now());
          });
      }
    }
    if (req.method() === "HEAD") return route.fulfill({ status: 200, headers, body: "" });
    const single = (req.headers().accept || "").includes("vnd.pgrst.object");
    return route.fulfill({ status: 200, headers, json: single ? data[0] || null : data });
  });
  await ctx.addInitScript(() => localStorage.setItem("ne-visual-appearance-v1", "glass"));
  const page = await ctx.newPage();
  page.setDefaultTimeout(18000);
  page.on("console", (m) => {
    if (m.type() === "error") console.log("browser console", m.text().slice(0, 300));
  });
  page.on("pageerror", (e) =>
    errors.push({ url: page.url().replace(app, ""), message: e.message.slice(0, 300) }),
  );
  async function test(name, fn) {
    if (process.env.QA_FOCUS && name !== "Login sintético" && !name.includes(process.env.QA_FOCUS))
      return;
    try {
      await fn();
      results.push({ name, success: true });
    } catch (e) {
      results.push({ name, success: false, detail: e.message.slice(0, 350) });
      await page
        .screenshot({ path: path.join(out, "failure-" + results.length + ".png") })
        .catch(() => {});
    }
    console.log(JSON.stringify(results.at(-1)));
  }
  await test("Login sintético", async () => {
    await page.goto(app + "/auth");
    await page.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(1500);
    await page.locator("#li-email").fill(user.email);
    await page.locator("#li-pass").fill("Synthetic1234!");
    await page
      .locator("form")
      .filter({ has: page.locator("#li-email") })
      .locator("button[type=submit]")
      .click();
    await page.waitForURL("**/panel", { timeout: 25000 });
  });
  if (!results[0]?.success) {
    console.log("Login failed", errors, reqs, blocked);
    await browser.close();
    process.exit(1);
  }

  async function assertRecord(tab, predicate) {
    for (let n = 0; n < 40; n++) {
      if ((records.get(tab) || []).some(predicate)) return;
      await page.waitForTimeout(100);
    }
    throw Error("No persisted record in " + tab);
  }
  async function goto(route) {
    await page.goto(app + "/" + route);
    await page.locator("main[data-screen]").waitFor();
  }

  await test("Collaborative partner task edit, deadline sort, completion, owner-only delete", async () => {
    await goto("tareas");
    await page.getByText("Pendiente compartido QA", { exact: true }).waitFor();
    if ((await page.getByRole("button", { name: "Borrar pendiente" }).count()) !== 0)
      throw Error("Partner delete shown");
    await page.getByRole("button", { name: "Editar pendiente" }).click();
    await page.getByLabel("¿Qué hay que hacer?").fill("Pendiente corregido QA");
    await page.getByRole("button", { name: "Yo", exact: true }).click();
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await assertRecord(
      "couple_tasks",
      (v) =>
        v.title === "Pendiente corregido QA" && v.assigned_to === user.id && v.user_id === partner,
    );
    await page.getByText("Pendiente corregido QA", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Para mí", exact: true }).click();
    await page.getByRole("button", { name: "Marcar hecho" }).click();
    await assertRecord("couple_tasks", (v) => v.is_done && v.done_by === user.id);
    await page.getByRole("button", { name: "Hechas", exact: true }).click();
    await page.getByRole("button", { name: "Marcar pendiente" }).click();
    await assertRecord("couple_tasks", (v) => !v.is_done && v.done_by === null);
    await page.getByRole("button", { name: "Pendientes", exact: true }).click();
    await page.getByLabel("Ordenar").selectOption("category");
    await page.getByLabel("Categoría", { exact: true }).selectOption("compras");
    await page.getByText("No hay pendientes en esta categoría.").waitFor();
  });
  await test("Collaborative goal edit and contribution, owner-only deletion", async () => {
    await goto("metas");
    await page.getByText("Meta compartida QA", { exact: true }).waitFor();
    if ((await page.getByRole("button", { name: "Borrar meta" }).count()) !== 0)
      throw Error("Partner delete shown");
    await page.getByRole("button", { name: "Editar meta" }).click();
    await page.getByLabel("¿Qué quieren lograr?").fill("Meta corregida QA");
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await assertRecord(
      "couple_goals",
      (v) => v.title === "Meta corregida QA" && v.user_id === partner,
    );
    await page.getByPlaceholder("Monto", { exact: true }).fill("15");
    await page.getByRole("button", { name: "Guardar", exact: true }).click();
    await assertRecord("goal_contributions", (v) => v.amount === 15 && v.user_id === user.id);
    await page.getByLabel("Ordenar metas").selectOption("recent");
  });
  await test("Create recurring date with reminder, export native calendar, edit series", async () => {
    await goto("calendario");
    await page.getByRole("button", { name: "Proponer plan", exact: true }).click();
    await page.getByLabel("Título", { exact: true }).fill("Serie QA");
    await page.getByLabel("Fecha", { exact: true }).fill(key(next));
    await page.getByLabel("Hora", { exact: true }).fill("18:00");
    await page.getByLabel("Repetición").selectOption("FREQ=WEEKLY");
    await page.getByLabel("Recordatorio", { exact: true }).selectOption("30");
    await page.getByRole("button", { name: "Proponer", exact: true }).click();
    await assertRecord(
      "events",
      (v) =>
        v.title === "Serie QA" &&
        v.is_recurring &&
        v.reminder_minutes === 30 &&
        v.recurrence_rule === "FREQ=WEEKLY",
    );
    await page.getByRole("heading", { name: "Serie QA", exact: true }).first().waitFor();
    if ((await page.getByRole("heading", { name: "Serie QA", exact: true }).count()) < 2)
      throw Error("Recurring instances not visible");
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Descargar serie .ics", exact: true }).first().click();
    const file = await download;
    const content = fs.readFileSync(await file.path(), "utf8");
    if (!content.includes("RRULE:FREQ=WEEKLY") || !content.includes("TRIGGER:-PT30M"))
      throw Error("ICS missing rule/alarm");
    await page.getByRole("button", { name: "Editar plan", exact: true }).first().click();
    await page.getByLabel("Repetición").selectOption("FREQ=MONTHLY");
    await page.getByRole("button", { name: "Guardar cambios", exact: true }).click();
    await assertRecord(
      "events",
      (v) => v.title === "Serie QA" && v.recurrence_rule === "FREQ=MONTHLY",
    );
    if (records.get("events").filter((v) => v.title === "Serie QA").length !== 1)
      throw Error("Duplicated series");
  });
  await test("RSVP retries idempotent including reject/re-accept", async () => {
    await goto("calendario");
    const plan = page
      .locator("article")
      .filter({ has: page.getByRole("heading", { name: "Plan compartido QA", exact: true }) });
    await plan.getByRole("button", { name: "Acepto", exact: true }).click();
    await assertRecord("event_responses", (v) => v.response_status === "aceptada");
    await plan.getByRole("button", { name: "Ahora no", exact: true }).click();
    await assertRecord("event_responses", (v) => v.response_status === "rechazada");
    await plan.getByRole("button", { name: "Acepto", exact: true }).click();
    await assertRecord("event_responses", (v) => v.response_status === "aceptada");
    if (records.get("event_responses").length !== 1) throw Error("Duplicate RSVP");
  });
  for (const width of [280, 390, 1366]) {
    await test("Responsive plans/tasks/goals width " + width, async () => {
      await page.setViewportSize({ width, height: width < 400 ? 850 : 900 });
      for (const route of ["calendario", "tareas", "metas"]) {
        await goto(route);
        await page.locator("main h1").first().waitFor();
        if (width === 390 || width === 1366)
          await page.screenshot({
            path: path.join(out, route + "-" + width + ".png"),
            fullPage: false,
          });
        if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1))
          throw Error("Overflow " + route);
        if (width === 280) {
          await page
            .getByRole("button", {
              name:
                route === "calendario"
                  ? "Proponer plan"
                  : route === "tareas"
                    ? "Añadir pendiente"
                    : "Nueva meta",
              exact: true,
            })
            .first()
            .click();
          const dialog = page.getByRole("dialog");
          await dialog.waitFor();
          const rect = await dialog.boundingBox();
          if (rect.x < 0 || rect.x + rect.width > width + 1)
            throw Error("Dialog overflow " + route);
          await dialog.getByRole("button", { name: /Cerrar|Close/ }).click();
        }
      }
    });
  }

  await test("320 CSS pixels at 200 percent text sizing", async () => {
    await page.setViewportSize({ width: 320, height: 844 });
    for (const route of ["calendario", "tareas", "metas"]) {
      await goto(route);
      await page.locator("main h1").first().waitFor();
      await page.addStyleTag({ content: "html{font-size:200%!important;}" });
      await page.waitForTimeout(150);
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1))
        throw Error("200% overflow " + route);
      await page.screenshot({ path: path.join(out, route + "-text200.png") });
    }
  });
  await browser.close();
  fs.writeFileSync(
    path.join(out, "plans-results.json"),
    JSON.stringify(
      { results, errors, requests: reqs.length, writes, blocked: [...new Set(blocked)] },
      null,
      2,
    ),
  );
  console.log(
    "SUMMARY",
    results.filter((x) => x.success).length,
    results.filter((x) => !x.success).length,
    "pageerrors",
    errors.length,
    "mock requests",
    reqs.length,
  );
  if (results.some((x) => !x.success) || errors.length) process.exitCode = 1;
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
