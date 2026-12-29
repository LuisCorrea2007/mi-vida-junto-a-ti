// Synthetic browser QA only; never connects to a real service.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const app = process.env.QA_APP_URL || "http://127.0.0.1:18924";
const backend = process.env.QA_BACKEND_URL || "http://127.0.0.1:18765";
const out = process.env.QA_OUTPUT_DIR || "/tmp/aurora-memory-edit";
assert(/^http:\/\/127\.0\.0\.1:\d+$/.test(app) && /^http:\/\/127\.0\.0\.1:\d+$/.test(backend));
fs.mkdirSync(out, { recursive: true });
const me = "11111111-1111-4111-8111-111111111111",
  partner = "22222222-2222-4222-8222-222222222222",
  couple = "33333333-3333-4333-8333-333333333333";
const user = {
  id: me,
  email: "qa-memory@example.invalid",
  aud: "authenticated",
  role: "authenticated",
  app_metadata: { provider: "email" },
  user_metadata: { name: "QA" },
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};
const jwt =
  [
    { alg: "HS256", typ: "JWT" },
    {
      sub: me,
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
const uid = (n) => "aaaaaaaa-aaaa-4aaa-8aaa-" + String(n).padStart(12, "0");
const outsider = "99999999-9999-4999-8999-999999999999";
const version = "2026-01-01T00:00:00Z";
const records = {
  profiles: [
    { id: me, name: "Persona QA", avatar_url: null, anniversary_date: "2024-02-14" },
    { id: partner, name: "Pareja QA", avatar_url: null, anniversary_date: null },
  ],
  couple_members: [
    { id: "44444444-4444-4444-8444-444444444441", couple_id: couple, user_id: me },
    { id: "44444444-4444-4444-8444-444444444442", couple_id: couple, user_id: partner },
  ],
  couples: [{ id: couple, code: "synthetic", created_by: me }],
  milestones: [
    {
      id: uid(1),
      user_id: me,
      title: "Primer viaje",
      description: "A la playa",
      date: "2025-01-02",
      updated_at: version,
    },
    {
      id: uid(2),
      user_id: partner,
      title: "Su viaje",
      description: "A las montañas",
      date: "2025-01-03",
      updated_at: version,
    },
    {
      id: uid(9),
      user_id: outsider,
      title: "OUTSIDER PRIVATE",
      description: "No",
      date: "2025-01-03",
      updated_at: version,
    },
  ],
  notes: [
    {
      id: uid(3),
      user_id: me,
      title: "Café mío",
      category: "amor",
      content: "Recuerdo",
      is_favorite: false,
      is_archived: false,
      created_at: version,
      scheduled_date: null,
    },
    {
      id: uid(4),
      user_id: partner,
      title: "Café de mi pareja",
      category: "amor",
      content: "Recuerdo",
      is_favorite: true,
      is_archived: false,
      created_at: version,
      scheduled_date: null,
    },
  ],
};
const results = [],
  writes = [],
  errors = [],
  unexpected = [],
  reads = [];
let conflict = false,
  failedNotes = false,
  revokeOnSave = false,
  failedNoteReads = 0;
(async () => {
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true,
    args: ["--mute-audio", "--disable-background-networking", "--disable-features=MediaRouter"],
  });
  const ctx = await browser.newContext({
    viewport: { width: 280, height: 740 },
    deviceScaleFactor: 4,
    hasTouch: true,
    isMobile: true,
    serviceWorkers: "block",
  });
  await ctx.route("**/*", async (route) => {
    const req = route.request(),
      u = new URL(req.url()),
      method = req.method();
    if (u.origin === app)
      return ["GET", "HEAD"].includes(method)
        ? route.continue()
        : route.fulfill({ status: 200, json: {} });
    if (u.origin !== backend) {
      unexpected.push(u.origin);
      return route.abort();
    }
    const headers = {
      "access-control-allow-origin": app,
      "access-control-allow-headers": "*",
      "access-control-allow-methods": "GET,POST,PATCH,DELETE,OPTIONS",
      "access-control-expose-headers": "content-range",
      "content-range": "0-0/0",
    };
    if (method === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (u.pathname === "/auth/v1/token")
      return route.fulfill({ status: 200, headers, json: session });
    if (u.pathname === "/auth/v1/user") return route.fulfill({ status: 200, headers, json: user });
    if (u.pathname.includes("/rpc/")) return route.fulfill({ status: 200, headers, json: null });
    const table = u.pathname.split("/").pop();
    if (method === "GET") reads.push({ table, filters: Object.fromEntries(u.searchParams) });
    if (failedNotes && table === "notes" && method === "GET") {
      failedNoteReads++;
      return route.fulfill({ status: 503, headers, json: { message: "Simulated outage" } });
    }
    const rows = records[table] || [];
    const matches = (r) =>
      [...u.searchParams.entries()].every(([k, v]) =>
        v.startsWith("eq.")
          ? String(r[k]) === v.slice(3)
          : v.startsWith("in.(")
            ? v.slice(4, -1).split(",").includes(String(r[k]))
            : true,
      );
    let selected = rows.filter(matches);
    if (method === "PATCH" || method === "DELETE") {
      if (table === "milestones" && conflict) {
        conflict = false;
        records.milestones[0].updated_at = "2026-02-02T00:00:00Z";
        selected = rows.filter(matches);
      }
      selected = selected.filter((r) => r.user_id === me);
      writes.push({
        table,
        method,
        count: selected.length,
        filters: Object.fromEntries(u.searchParams),
        body: req.postDataJSON(),
      });
      if (method === "PATCH") selected.forEach((r) => Object.assign(r, req.postDataJSON()));
      else records[table] = rows.filter((r) => !selected.includes(r));
    } else if (method === "POST") {
      selected = [
        {
          id: uid(100 + writes.length),
          updated_at: version,
          created_at: version,
          is_favorite: false,
          is_archived: false,
          ...req.postDataJSON(),
        },
      ];
      records[table] = [...rows, ...selected];
      writes.push({ table, method, count: 1, body: req.postDataJSON() });
      if (table === "notes" && revokeOnSave) {
        revokeOnSave = false;
        records.couple_members = records.couple_members.filter((r) => r.user_id === me);
      }
    }
    headers["content-range"]=selected.length?`0-${selected.length-1}/${selected.length}`:"*/0";
    const single = (req.headers().accept || "").includes("vnd.pgrst.object");
    return route.fulfill({ status: 200, headers, json: single ? (selected[0] ?? null) : selected });
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  page.on("pageerror", (e) => errors.push(String(e)));
  async function test(name, fn) {
    try {
      await fn();
      results.push({ name, ok: true });
    } catch (e) {
      results.push({ name, ok: false, error: String(e).slice(0, 800) });
      await page
        .screenshot({ path: path.join(out, "fail-" + results.length + ".png") })
        .catch(() => {});
      // Capture geometry before dismissing failed dialogs and resetting font.
      // This prevents unrelated later groups from inheriting a failed modal.
      const visibleDialog = page.locator('[role="dialog"]:visible');
      if (await visibleDialog.count()) {
        const diag = await visibleDialog
          .first()
          .evaluate((el) =>
            [el, ...el.querySelectorAll("*")].map((node) => {
              const rect = node.getBoundingClientRect(),
                style = getComputedStyle(node);
              return {
                tag: node.tagName,
                className: typeof node.className === "string" ? node.className : "svg",
                scrollWidth: node.scrollWidth,
                clientWidth: node.clientWidth,
                x: rect.x,
                width: rect.width,
                gridColumns: style.gridTemplateColumns,
                minWidth: style.minWidth,
                paddingLeft: style.paddingLeft,
                paddingRight: style.paddingRight,
                wrap: style.overflowWrap,
                whiteSpace: style.whiteSpace,
              };
            }),
          )
          .catch(() => []);
        fs.writeFileSync(
          path.join(out, "dialog-diagnostic-" + results.length + ".json"),
          JSON.stringify(diag, null, 2),
        );
        const cancel = visibleDialog.first().getByRole("button", { name: "Cancelar", exact: true });
        const close = visibleDialog.first().getByRole("button", { name: "Cerrar", exact: true });
        if (await cancel.count()) await cancel.click({ timeout: 2000 }).catch(() => {});
        else if (await close.count()) await close.click({ timeout: 2000 }).catch(() => {});
      }
      await page.evaluate(() => (document.documentElement.style.fontSize = "")).catch(() => {});
    }
    console.log(JSON.stringify(results.at(-1)));
  }
  const btn = (name) => page.getByRole("button", { name, exact: true });
  const dialog = () => page.getByRole("dialog");
  await test("Synthetic sign-in", async () => {
    await page.goto(app + "/auth");
    await page.locator("#li-email").fill(user.email);
    await page.locator("#li-pass").fill("Synthetic1234!");
    await page
      .locator("form")
      .filter({ has: page.locator("#li-email") })
      .locator("button[type=submit]")
      .click();
    await page.waitForURL("**/panel");
  });
  await test("Diary: only owner can edit & delete", async () => {
    await page.goto(app + "/diario");
    await page.getByText("Primer viaje", { exact: true }).waitFor();
    assert.equal(await page.getByText("OUTSIDER PRIVATE", { exact: true }).count(), 0);
    assert(
      reads.some((x) => x.table === "milestones" && x.filters.user_id === `in.(${me},${partner})`),
    );
    assert.equal(await btn("Editar momento").count(), 1);
    assert.equal(await btn("Eliminar momento").count(), 1);
    await btn("Editar momento").click();
    await dialog().getByText("Editar momento").waitFor();
    assert.equal(await page.locator("#mt").inputValue(), "Primer viaje");
    await page.locator("#mt").fill("Viaje corregido");
    await btn("Guardar cambios").click();
    await page.getByText("Viaje corregido", { exact: true }).waitFor();
    assert.equal(writes.at(-1).count, 1);
    assert.equal(writes.at(-1).filters.user_id, "eq." + me);
    assert.equal(writes.at(-1).filters.updated_at, "eq." + version);
  });
  await test("Diary: stale edit cannot overwrite", async () => {
    await btn("Editar momento").click();
    await page.locator("#mt").fill("No guardar");
    conflict = true;
    await btn("Guardar cambios").click();
    await page
      .getByText(/El momento cambió o ya no/)
      .last()
      .waitFor();
    assert.equal(writes.at(-1).count, 0);
    assert.equal(records.milestones[0].title, "Viaje corregido");
    await dialog().getByRole("button", { name: "Cerrar", exact: true }).click();
  });
  await test("Diary destructive confirmation fits 280px DPR4 at text 200%", async () => {
    await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
    await btn("Eliminar momento").click();
    await dialog()
      .getByText(/No se puede deshacer/)
      .waitFor();
    const dims = await dialog().evaluate((el) => ({
      scroll: el.scrollWidth,
      width: el.clientWidth,
    }));
    assert(dims.scroll <= dims.width + 1, JSON.stringify(dims));
    const buttonBox = await btn("Eliminar definitivamente").boundingBox(),
      dialogBox = await dialog().boundingBox();
    assert(
      buttonBox &&
        dialogBox &&
        buttonBox.x >= dialogBox.x - 1 &&
        buttonBox.x + buttonBox.width <= dialogBox.x + dialogBox.width + 1,
    );
    const headingBox = await dialog()
      .getByRole("heading", { name: "¿Eliminar este momento?" })
      .boundingBox();
    const closeBox = await dialog()
      .getByRole("button", { name: "Cerrar", exact: true })
      .boundingBox();
    assert(
      headingBox &&
        closeBox &&
        (headingBox.x + headingBox.width <= closeBox.x + 1 ||
          headingBox.y + headingBox.height <= closeBox.y + 1),
      "dialog heading must not overlap accessible close control",
    );
    await page.screenshot({ path: path.join(out, "destructive-dialog-280-text200.png") });
    await btn("Cancelar").click();
    await page.evaluate(() => (document.documentElement.style.fontSize = ""));
  });
  await test("Diary: cancel then confirm stale deletion", async () => {
    await page.goto(app + "/diario");
    await page.getByText("Viaje corregido", { exact: true }).waitFor();
    await btn("Eliminar momento").click();
    await dialog()
      .getByText(/No se puede deshacer/)
      .waitFor();
    const count = writes.length;
    await btn("Cancelar").click();
    assert.equal(writes.length, count);
    await btn("Eliminar momento").click();
    records.milestones[0].updated_at = "2026-04-03T00:00:00Z";
    await btn("Eliminar definitivamente").click();
    await page
      .getByText(/Revisa el diario de nuevo/)
      .last()
      .waitFor();
    assert.equal(writes.at(-1).count, 0);
    assert.equal(records.milestones.length, 3);
    await btn("Cancelar").click();
    await btn("Eliminar momento").click();
    await btn("Eliminar definitivamente").click();
    await page.getByText("Momento eliminado", { exact: true }).last().waitFor();
    assert.equal(records.milestones.length, 2);
    assert.equal(records.milestones[0].user_id, partner);
  });
  await test("Notes: accent search + actual author selector + empty filter", async () => {
    await page.goto(app + "/notas");
    await page.getByText("Café mío", { exact: true }).waitFor();
    await page.getByPlaceholder("Buscar en las notas").fill("CAFE");
    assert.equal(await page.getByText("Café de mi pareja", { exact: true }).count(), 1);
    await page.getByRole("combobox", { name: "Autor de la nota" }).click();
    await page.getByRole("option", { name: "De mi pareja" }).click();
    await page.getByText("Café de mi pareja", { exact: true }).waitFor();
    assert.equal(await page.getByText("Café mío", { exact: true }).count(), 0);
    assert.equal(await page.getByRole("article").locator("a button").count(), 0);
    await page.getByPlaceholder("Buscar en las notas").fill("no-match");
    await page.getByText("No encontramos notas con esos filtros").waitFor();
    await btn("Limpiar filtros").click();
    await page.getByText("Café mío", { exact: true }).waitFor();
  });
  await test("Notes: owner-only archive/favorite, no unintended navigation", async () => {
    const own = page.getByRole("article").filter({ hasText: "Café mío" }),
      other = page.getByRole("article").filter({ hasText: "Café de mi pareja" });
    assert.equal(await other.getByRole("button").count(), 0);
    await own.getByRole("button", { name: "Favorita", exact: true }).click();
    await own.getByRole("button", { name: "Quitar", exact: true }).waitFor();
    assert.equal(writes.at(-1).filters.user_id, "eq." + me);
    assert.equal(writes.at(-1).filters.is_favorite, "eq.false");
    await own.getByRole("button", { name: "Archivar", exact: true }).click();
    await page.getByText("Nota archivada", { exact: true }).last().waitFor();
    assert(page.url().includes("/notas"));
    await btn("Archivadas").click();
    await own.getByRole("button", { name: "Restaurar", exact: true }).click();
    await page.getByText("Nota restaurada", { exact: true }).last().waitFor();
  });
  await test("Note save: generic notice only to current partner; revoke during save skips notice", async () => {
    if (!(await page.getByText("Café mío", { exact: true }).count()))
      await page.goto(app + "/notas");
    async function newNote(title) {
      await btn("Nueva nota").click();
      await page.locator("#t").fill(title);
      await page.locator("#c").fill("PRIVATE QA BODY");
      await btn("Guardar nota").click();
      await page.getByText("Nota guardada", { exact: true }).last().waitFor();
      await dialog().waitFor({ state: "hidden" });
    }
    await newNote("PRIVATE QA TITLE");
    const notices = writes.filter((x) => x.table === "notifications" && x.method === "POST");
    assert.equal(notices.length, 1);
    assert.equal(notices[0].body.user_id, partner);
    assert.equal(notices[0].body.link, "/notas");
    assert(!JSON.stringify(notices).includes("PRIVATE QA"));
    revokeOnSave = true;
    await newNote("PRIVATE QA SECOND");
    assert.equal(
      writes.filter((x) => x.table === "notifications" && x.method === "POST").length,
      1,
    );
    records.couple_members.push({ id: "44444444-4444-4444-8444-444444444442", couple_id: couple, user_id: partner });
    await page.goto(app + "/notas");
    await page.getByText("Café de mi pareja", { exact: true }).waitFor();
  });
  await test("280 CSS px DPR4 / 200% text, no document overflow", async () => {
    for (const route of ["/notas", "/diario"]) {
      await page.goto(app + route);
      await page.locator("h1").first().waitFor();
      await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
      await page.waitForTimeout(150);
      const dims = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        width: document.documentElement.clientWidth,
        dpr: devicePixelRatio,
      }));
      assert(dims.scroll <= dims.width + 1, JSON.stringify(dims));
      assert.equal(dims.dpr, 4);
      await page.screenshot({
        path: path.join(out, route.slice(1) + "-280-text200.png"),
        fullPage: true,
      });
    }
  });
  await test("Recuerdos timeline: all five queries are pair scoped", async () => {
    await page.goto(app + "/recuerdos");
    const timeline = page.getByRole("region", { name: "Línea de tiempo" });
    await timeline.getByText("Su viaje", { exact: true }).waitFor();
    assert.equal(await timeline.getByText("OUTSIDER PRIVATE", { exact: true }).count(), 0);
    for (const table of ["milestones", "notes", "photos", "events", "videos_diarios"]) {
      assert(
        reads.some((x) => x.table === table && x.filters.user_id === `in.(${me},${partner})`),
        `Missing scope: ${table}`,
      );
    }
  });
  await test("Former partner hidden on active timeline after membership refresh, then diary/notes", async () => {
    const timeline = page.getByRole("region", { name: "Línea de tiempo" });
    await timeline.getByText("Su viaje", { exact: true }).waitFor();
    records.couple_members = records.couple_members.filter((r) => r.user_id === me);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await timeline.getByText("Su viaje", { exact: true }).waitFor({ state: "hidden" });
    // Wait for the scoped membership refresh to settle before inspecting other routes.
    await timeline.getByText("Café mío", { exact: true }).waitFor();
    assert.equal(await timeline.getByText("Café de mi pareja", { exact: true }).count(), 0);
    await page.goto(app + "/diario");
    const ownRemaining = records.milestones.find((r) => r.user_id === me);
    if (ownRemaining) await page.getByText(ownRemaining.title, { exact: true }).waitFor();
    else await page.getByText("Su historia empieza aquí").waitFor();
    assert(reads.some((x) => x.table === "milestones" && x.filters.user_id === `in.(${me})`));
    assert.equal(await page.getByText("Su viaje", { exact: true }).count(), 0);
    assert.equal(await page.getByText("OUTSIDER PRIVATE", { exact: true }).count(), 0);
    await page.goto(app + "/notas");
    await page.getByText("Café mío", { exact: true }).waitFor();
    assert.equal(await page.getByText("Café de mi pareja", { exact: true }).count(), 0);
  });
  await test("Notes: genuine load error rather than misleading empty", async () => {
    failedNotes = true;
    const beforeFailed = failedNoteReads;
    try {
      await page.goto(app + "/notas");
      // PostgREST 503 GET retry delays 1s+2s+4s, then React Query repeats
      // once (15s+ total); allow the real configured retry budget.
      await page
        .getByRole("alert")
        .filter({ hasText: "No se pudieron cargar las notas" })
        .waitFor({ timeout: 30000 });
      assert(
        failedNoteReads - beforeFailed >= 8,
        "expected both SDK/query retry rounds before error",
      );
      assert.equal(await page.getByText("Café mío", { exact: true }).count(), 0);
    } finally {
      failedNotes = false;
    }
    await btn("Reintentar").click();
    await page.getByText("Café mío", { exact: true }).waitFor();
  });
  await browser.close();
  const summary = {
    passed: results.filter((x) => x.ok).length,
    total: results.length,
    results,
    writes,
    errors,
    unexpected,
  };
  fs.writeFileSync(path.join(out, "result.json"), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary));
  assert(results.every((x) => x.ok));
  assert.equal(errors.length, 0);
  assert.equal(unexpected.length, 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
