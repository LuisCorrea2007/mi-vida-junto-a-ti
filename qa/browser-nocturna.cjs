/* Aurora Nocturna synthetic workflow and route audit. No real account or production data. */
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const { mockHistory, sampleMessages } = require("./aurora-chat/mock-history.cjs");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const app = process.env.QA_APP_URL || "http://127.0.0.1:18764";
const backend = process.env.QA_BACKEND_URL || "http://127.0.0.1:18765";
const output = process.env.QA_OUTPUT_DIR || "/tmp/qa-nocturna";
const ids = ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"];
const key = (i) => "ne-visual-appearance-v2:" + ids[i],
  legacy = "ne-visual-appearance-v1";
const users = ids.map((id, i) => ({
  id,
  email: "visual-qa-" + i + "@example.invalid",
  aud: "authenticated",
  role: "authenticated",
  app_metadata: { provider: "email" },
  user_metadata: { name: "Persona QA " + i },
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
}));
const sessions = users.map((user) => ({
  user,
  access_token:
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
      .join(".") + ".synthetic",
  refresh_token: "synthetic-" + user.id,
  token_type: "bearer",
  expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + 3600,
}));
const profiles = users.map((u) => ({
  id: u.id,
  name: u.user_metadata.name,
  email: u.email,
  avatar_url: null,
  anniversary_date: "2024-02-14",
  created_at: "2026-01-01T00:00:00Z",
  location: null,
  latitude: null,
  longitude: null,
  location_shares_until: null,
  location_updated_at: null,
}));
let who = 0;
const errors = [],
  writes = [],
  blocked = [],
  results = [],
  expiryCleanup = [];
const button = (page, name) => page.getByRole("button", { name, exact: true });
const read = (page, i) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), key(i));
const info = (page) =>
  page.evaluate(() => {
    const html = document.documentElement,
      style = getComputedStyle(html),
      header = document.querySelector(".glass-header"),
      surface = document.querySelector(".visual-studio") || document.querySelector(".surface");
    return {
      mode: html.dataset.glassPreference,
      active: html.dataset.neVisual,
      shape: html.dataset.neShape,
      density: html.dataset.neDensity,
      film: html.dataset.neFilm,
      primary: style.getPropertyValue("--primary").trim(),
      muted: style.getPropertyValue("--muted-foreground").trim(),
      canvas: style.getPropertyValue("--ne-visual-canvas").trim(),
      bloom: style.getPropertyValue("--ne-visual-bloom").trim(),
      opticalShade: style.getPropertyValue("--ne-optical-shade").trim(),
      opticalCool: style.getPropertyValue("--ne-optical-cool").trim(),
      opticalWarm: style.getPropertyValue("--ne-optical-warm").trim(),
      panel: style.getPropertyValue("--ne-visual-panel").trim(),
      tint: style.getPropertyValue("--ne-visual-tint").trim(),
      secondary: style.getPropertyValue("--secondary").trim(),
      blur: header ? getComputedStyle(header).backdropFilter : null,
      radius: surface ? getComputedStyle(surface).borderTopLeftRadius : null,
      docWidth: html.scrollWidth,
      width: innerWidth,
      dpr: devicePixelRatio,
    };
  });
async function test(name, fn) {
  try {
    await fn();
    results.push({ name, pass: true });
  } catch (error) {
    results.push({ name, pass: false, error: String(error.stack || error).slice(0, 1400) });
  }
  console.log(JSON.stringify(results.at(-1)));
}
function ratio(a, b) {
  const lum = (hex) =>
    [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4))
      .reduce((v, c, i) => v + c * [0.2126, 0.7152, 0.0722][i], 0);
  return (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
}
function contrast(s) {
  for (const bg of [
    "#ffffff",
    s.canvas,
    s.panel,
    s.tint,
    s.secondary,
    s.bloom,
    s.opticalShade,
    s.opticalCool,
    s.opticalWarm,
  ]) {
    assert(ratio(s.primary, bg) >= 4.5, s.primary + " " + bg);
    assert(ratio(s.muted, bg) >= 4.5, s.muted + " " + bg);
  }
}
async function login(page, i) {
  await page.goto(app + "/auth");
  await page.locator("#li-email").fill(users[i].email);
  await page.locator("#li-pass").fill("Synthetic1234!");
  await page
    .locator("form")
    .filter({ has: page.locator("#li-email") })
    .locator("button[type=submit]")
    .click();
  await page.waitForURL("**/panel");
  await page.locator("main[data-screen=panel]").waitFor();
  await page.waitForFunction(() => document.documentElement.dataset.neVisual === "1");
}
async function settings(page) {
  await page.goto(app + "/ajustes");
  await page.getByRole("group", { name: "Estilo visual" }).waitFor();
}
async function overflow(page, width) {
  const actual = await page.evaluate(() => {
    const studio = document.querySelector(".visual-studio");
    return {
      doc: document.documentElement.scrollWidth,
      view: innerWidth,
      overflow: [...studio.querySelectorAll("button,input")]
        .filter((x) => {
          const r = x.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && (r.right > innerWidth + 2 || r.left < -2);
        })
        .map((x) => x.textContent.trim().slice(0, 45)),
    };
  });
  assert.equal(actual.view, width);
  assert(actual.doc <= width + 1, JSON.stringify(actual));
  assert.deepEqual(actual.overflow, []);
}
(async () => {
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true,
    args: ["--mute-audio", "--disable-background-networking", "--disable-features=MediaRouter"],
  });
  const ctx = await browser.newContext({
    viewport: { width: 1366, height: 900 },
    serviceWorkers: "block",
    permissions: [],
  });
  const routeSynthetic = async (route) => {
    const req = route.request(),
      u = new URL(req.url());
    if (u.origin === app) {
      if (!["GET", "HEAD"].includes(req.method())) {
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
    if (u.pathname === "/auth/v1/token") {
      const data = req.postDataJSON();
      if (data?.email)
        who = Math.max(
          0,
          users.findIndex((u) => u.email === data.email),
        );
      return route.fulfill({ json: sessions[who], headers });
    }
    if (u.pathname === "/auth/v1/user") return route.fulfill({ json: users[who], headers });
    if (u.pathname === "/auth/v1/logout") return route.fulfill({ status: 204, headers });
    if (u.pathname.endsWith("/rpc/ne_chat_history_v1"))
      return route.fulfill({
        json: mockHistory(sampleMessages(users[who], ids[1 - who]), req.postDataJSON()),
        headers,
      });
    if (u.pathname.includes("/rpc/")) return route.fulfill({ json: null, headers });
    if (req.method() === "HEAD") return route.fulfill({ status: 200, headers, body: "" });
    if (req.method() === "DELETE" && u.pathname === "/rest/v1/chat_messages") {
      const owner = u.searchParams.get("user_id"),
        expiry = u.searchParams.get("expires_at"),
        cutoff = expiry?.startsWith("lt.") ? expiry.slice(3) : "";
      const keys = [...u.searchParams.keys()].sort(),
        stamp = Date.parse(cutoff),
        now = Date.now();
      let from = "";
      try {
        from = new URL(req.frame().url()).pathname;
      } catch {}
      if (
        from === "/cerca" &&
        owner === "eq." + ids[who] &&
        keys.join(",") === "expires_at,user_id" &&
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(cutoff) &&
        Number.isFinite(stamp) &&
        stamp <= now &&
        now - stamp < 60000
      ) {
        expiryCleanup.push({
          method: req.method(),
          path: u.pathname,
          owner: ids[who],
          cutoff,
          observedAt: new Date(now).toISOString(),
          route: from,
          forwarded: false,
        });
        return route.fulfill({ json: [], headers });
      }
    }
    if (req.method() !== "GET") {
      writes.push(req.method() + " " + u.pathname);
      return route.fulfill({ json: [], headers });
    }
    const tab = u.pathname.split("/").pop();
    let data =
      tab === "profiles"
        ? profiles
        : tab === "couple_members"
          ? ids.map((id,index) => ({ id:index===0?"44444444-4444-4444-8444-444444444441":"44444444-4444-4444-8444-444444444442",couple_id:"33333333-3333-4333-8333-333333333333",user_id:id }))
          : tab === "couples"
            ? [{ id: "33333333-3333-4333-8333-333333333333", code: "synthetic", created_by: ids[0] }]
            : [];
    if (tab === "notes")
      data = [
        {
          id: "44444444-4444-4444-8444-444444444444",
          user_id: ids[who],
          title: "Nota sintética nocturna",
          content: "Contenido sintético no privado",
          category: "general",
          created_at: "2026-01-01T12:00:00Z",
          updated_at: "2026-01-01T12:00:00Z",
          is_archived: false,
        },
      ];
    if (tab === "events")
      data = [
        {
          id: "55555555-5555-4555-8555-555555555555",
          user_id: ids[who],
          title: "Cita sintética nocturna",
          date: "2026-12-29",
          time: "12:00:00",
          category: "cita",
          created_at: "2026-12-28T12:00:00Z",
        },
      ];
    if (tab === "couple_tasks")
      data = [
        {
          id: "a1111111-1111-4111-8111-111111111111",
          user_id: ids[who],
          title: "Pendiente sintético de diseño",
          category: "casa",
          assigned_to: ids[who],
          due_date: null,
          is_done: false,
          done_by: null,
          done_at: null,
          created_at: "2026-01-01T12:00:00Z",
          updated_at: "2026-01-01T12:00:00Z",
        },
      ];
    if (tab === "profiles" && u.searchParams.has("id"))
      data = data.filter((p) => u.searchParams.get("id").includes(p.id));
    if(req.headers().prefer?.includes("count=exact"))headers["content-range"]=data.length?`0-${data.length-1}/${data.length}`:"*/0";
    return route.fulfill({
      json: (req.headers().accept || "").includes("vnd.pgrst.object") ? (data[0] ?? null) : data,
      headers,
    });
  };
  await ctx.route("**/*", routeSynthetic);
  const page = await ctx.newPage();
  page.setDefaultTimeout(12000);
  page.on("pageerror", (e) => errors.push(e.message));
  const cdp = await ctx.newCDPSession(page);
  const media = (name, value) =>
    cdp.send("Emulation.setEmulatedMedia", { features: [{ name, value }] });
  const night = () =>
    page.waitForFunction(() => document.documentElement.dataset.neScheme === "dark");
  const day = () =>
    page.waitForFunction(() => document.documentElement.dataset.neScheme === "light");
  const choose = (name) =>
    page
      .getByRole("group", { name: "Tema de color" })
      .getByRole("button", { name, exact: true })
      .click();
  const save = () => button(page, "Aplicar").click();
  const routes = [
    "panel",
    "nosotros",
    "recuerdos",
    "planes",
    "juntos",
    "mensajes",
    "conexion",
    "cartas",
    "cupones",
    "cumplidos",
    "sorpresas",
    "dedicatorias",
    "libros",
    "rituales",
    "cuidarnos",
    "promesas",
    "calendario",
    "cerca",
    "metas",
    "tareas",
    "deseos",
    "lugares",
    "recetas",
    "pelis",
    "notas",
    "galeria",
    "videos",
    "diario",
    "canciones",
    "capsulas",
    "libro",
    "estadisticas",
    "juegos",
    "dados",
    "ruleta",
    "retos",
    "diversion",
    "trivia",
    "ajustes",
    "cine",
    "notas/44444444-4444-4444-8444-444444444444",
  ];
  async function nightContrast(p) {
    const v = await p.evaluate(() => {
      const s = getComputedStyle(document.documentElement);
      const token = (k) => s.getPropertyValue(k).trim();
      return {
        scheme: document.documentElement.dataset.neScheme,
        schemeCSS: s.colorScheme,
        ink: token("--foreground"),
        muted: token("--muted-foreground"),
        accent: token("--primary"),
        actionInk: token("--primary-foreground"),
        danger: token("--destructive"),
        dangerInk: token("--destructive-foreground"),
        control: token("--ne-visual-control-border"),
        surfaces: [
          "--ne-visual-canvas",
          "--ne-visual-panel",
          "--ne-visual-secondary",
          "--ne-visual-tint",
          "--ne-optical-shade",
          "--ne-optical-cool",
          "--ne-optical-warm",
        ].map(token),
      };
    });
    assert.equal(v.scheme, "dark");
    assert.equal(v.schemeCSS, "dark");
    for (const bg of v.surfaces) {
      for (const text of [v.ink, v.muted, v.accent, v.danger])
        assert(ratio(text, bg) >= 4.6, JSON.stringify({ text, bg, v }));
      assert(ratio(v.control, bg) >= 3);
    }
    assert(ratio(v.actionInk, v.accent) >= 4.6);
    assert(ratio(v.dangerInk, v.danger) >= 4.6);
  }
  await test("Existing accounts stay light even under dark OS; draft/cancel and persistence", async () => {
    await page.emulateMedia({ colorScheme: "dark" });
    await login(page, 0);
    await day();
    await settings(page);
    assert.equal(await read(page, 0), null);
    await choose("Noche");
    await night();
    await nightContrast(page);
    assert.equal(await read(page, 0), null);
    await button(page, "Cancelar").click();
    await day();
    await choose("Noche");
    await save();
    await page.reload();
    await page.locator(".visual-studio").waitFor();
    await night();
    assert.equal((await read(page, 0)).scheme, "dark");
  });
  await test("Follow system only on opt-in; live OS change, cancel, reload and independent material", async () => {
    await choose("Del sistema");
    await night();
    await page.emulateMedia({ colorScheme: "light" });
    await day();
    await page.emulateMedia({ colorScheme: "dark" });
    await night();
    await button(page, "Cancelar").click();
    await page.emulateMedia({ colorScheme: "light" });
    await night();
    assert.equal((await read(page, 0)).scheme, "dark");
    await choose("Del sistema");
    await day();
    await save();
    await page.goto(app + "/panel");
    await day();
    await page.emulateMedia({ colorScheme: "dark" });
    await night();
    await settings(page);
    await choose("Noche");
    await page.getByRole("button", { name: /Liquid Glass/ }).click();
    await night();
    await save();
    await media("prefers-reduced-transparency", "no-preference");
    assert.equal(
      await page.evaluate(() => matchMedia("(prefers-reduced-transparency: reduce)").matches),
      false,
    );
    await page.waitForFunction(
      () =>
        document.documentElement.dataset.glassPreference === "glass" &&
        getComputedStyle(document.querySelector(".glass-header")).backdropFilter !== "none",
    );
    await page.getByRole("button", { name: /Sólido/ }).click();
    assert.equal((await info(page)).blur, "none");
    await nightContrast(page);
    await button(page, "Cancelar").click();
    await page.waitForFunction(
      () =>
        document.documentElement.dataset.glassPreference === "glass" &&
        getComputedStyle(document.querySelector(".glass-header")).backdropFilter !== "none",
    );
    await media("prefers-reduced-transparency", "reduce");
    assert.equal(
      await page.evaluate(() => matchMedia("(prefers-reduced-transparency: reduce)").matches),
      true,
    );
    await page.waitForFunction(
      () => getComputedStyle(document.querySelector(".glass-header")).backdropFilter === "none",
    );
    await night();
    await media("prefers-reduced-transparency", "no-preference");
  });
  await test("Night opaque fallback on engines without optical support; forced colors wins with solid and reduced", async () => {
    const getFallback = (kind) =>
      page.evaluate((kind) => {
        const relevant = [...document.styleSheets].flatMap((sheet) => {
          try {
            return [...sheet.cssRules];
          } catch {
            return [];
          }
        });
        const rule = relevant.find(
          (r) =>
            r instanceof CSSSupportsRule &&
            r.conditionText.includes("not") &&
            r.conditionText.includes(kind) &&
            r.cssText.includes("data-ne-scheme") &&
            r.cssText.includes("visual-preview-dock"),
        );
        return rule ? [...rule.cssRules].map((r) => r.cssText).join("\n") : "";
      }, kind);
    const computed = () =>
      page.evaluate(() => {
        const probe = document.createElement("span");
        probe.style.backgroundColor = "Canvas";
        probe.style.color = "CanvasText";
        document.body.append(probe);
        const canvas = getComputedStyle(probe).backgroundColor,
          canvasText = getComputedStyle(probe).color;
        probe.style.backgroundColor = "Highlight";
        probe.style.color = "HighlightText";
        const highlight = getComputedStyle(probe).backgroundColor,
          highlightText = getComputedStyle(probe).color;
        probe.remove();
        const selectors = [
          "body",
          ".glass-header",
          ".area-nav",
          ".visual-preview-chrome",
          ".visual-preview-dock",
        ];
        const values = selectors.map((selector) => {
          const el = document.querySelector(selector),
            s = getComputedStyle(el);
          return {
            selector,
            bg: s.backgroundColor,
            color: s.color,
            blur: s.backdropFilter,
            edge: getComputedStyle(el, "::after").display,
          };
        });
        const apply = document.querySelector(".visual-actions .glass-action"),
          a = getComputedStyle(apply);
        return {
          canvas,
          canvasText,
          highlight,
          highlightText,
          values,
          apply: { bg: a.backgroundColor, color: a.color, disabled: apply.disabled },
          forced: matchMedia("(forced-colors: active)").matches,
          reduced: matchMedia("(prefers-reduced-transparency: reduce)").matches,
        };
      });
    for (const kind of ["backdrop-filter", "color-mix"]) {
      const css = await getFallback(kind);
      assert(
        css.includes("visual-preview-dock") && css.includes("backdrop-filter"),
        "dark compatibility rule absent " + kind,
      );
      // CSSOM rule simulation verifies production declarations in the current
      // engine, not an actual older Safari/WebView compatibility guarantee.
      const sim = await page.addStyleTag({ content: css });
      try {
        const fallback = await computed();
        for (const v of fallback.values.slice(1)) {
          assert(/^rgb\(/.test(v.bg), JSON.stringify(v));
          assert.equal(v.blur, "none");
        }
        assert.equal(fallback.values.find((v) => v.selector === ".glass-header").edge, "none");
        await page.getByRole("button", { name: /Sólido/ }).click();
        assert.equal((await info(page)).mode, "solid");
        await cdp.send("Emulation.setEmulatedMedia", {
          features: [
            { name: "forced-colors", value: "active" },
            { name: "prefers-reduced-transparency", value: "reduce" },
            { name: "prefers-color-scheme", value: "dark" },
          ],
        });
        const system = await computed();
        assert(system.forced && system.reduced, JSON.stringify(system));
        for (const v of system.values) {
          assert.equal(v.bg, system.canvas, JSON.stringify(v));
          assert.equal(v.color, system.canvasText, JSON.stringify(v));
          assert.equal(v.blur, "none");
        }
        assert.equal(system.apply.disabled, false);
        assert.equal(system.apply.bg, system.highlight);
        assert.equal(system.apply.color, system.highlightText);
        await page.screenshot({ path: path.join(output, "night-forced-solid-" + kind + ".png") });
      } finally {
        await sim.evaluate((el) => el.remove());
        await cdp.send("Emulation.setEmulatedMedia", {
          features: [
            { name: "forced-colors", value: "none" },
            { name: "prefers-reduced-transparency", value: "no-preference" },
            { name: "prefers-color-scheme", value: "dark" },
          ],
        });
        await button(page, "Cancelar").click();
      }
      await night();
      assert.notEqual((await info(page)).blur, "none");
    }
  });
  await test("All four palettes and adversarial custom seeds stay night-contrast safe", async () => {
    for (const name of ["Aurora", "Cielo", "Brisa", "Pétalo"]) {
      await button(page, name).click();
      await nightContrast(page);
    }
    const color = page.locator('input[type="color"]');
    for (const seed of ["#000000", "#ffffff", "#ffff00", "#ff00ff", "#00ff00", "#0000ff"]) {
      await color.fill(seed);
      await nightContrast(page);
    }
    await button(page, "Aurora").click();
    await save();
    await page.screenshot({
      path: path.join(output, "desktop-night-settings.png"),
      fullPage: true,
    });
  });
  const settled = async (p) =>
    p.locator("main").evaluate((el) =>
      Promise.all(
        el
          .getAnimations({ subtree: true })
          .filter((a) => a.effect?.getTiming().iterations !== Infinity)
          .map((a) => a.finished.catch(() => {})),
      ),
    );
  const tabWords = async (p) =>
    p.locator(".section-tabs").evaluateAll((navs) =>
      navs.flatMap((nav) =>
        [...nav.querySelectorAll(".section-chip")].map((el) => {
          const words = el.textContent.trim().split(/\s+/),
            node = el.firstChild;
          let start = 0;
          const parts = words.map((word) => {
            const i = node.textContent.indexOf(word, start),
              r = document.createRange();
            r.setStart(node, i);
            r.setEnd(node, i + word.length);
            start = i + word.length;
            return { word, rects: r.getClientRects().length };
          });
          return { label: el.textContent.trim(), parts };
        }),
      ),
    );
  const rgbHex = (s) => {
    const a = s.match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/);
    return a
      ? "#" +
          a
            .slice(1)
            .map((x) => (+x).toString(16).padStart(2, "0"))
            .join("")
      : null;
  };
  const chatText = async (p) =>
    p.evaluate(() => {
      return [...document.querySelectorAll(".chat-bubble")].map((el) => {
        const style = getComputedStyle(el);
        let opacity = 1;
        for (let x = el; x && x !== document.body; x = x.parentElement)
          opacity *= Number(getComputedStyle(x).opacity);
        const meta = el.querySelector(".chat-message-meta");
        return {
          bg: style.backgroundColor,
          fg: style.color,
          meta: getComputedStyle(meta).color,
          opacity,
        };
      });
    });
  const audit = [];
  const widths = (process.env.QA_DARK_WIDTHS || "390,1366").split(",").map(Number);
  const chosen = process.env.QA_DARK_ROUTES
    ? routes.filter((r) => process.env.QA_DARK_ROUTES.split(",").includes(r))
    : routes;
  for (const width of widths)
    for (const route of chosen)
      await test("Night " + width + " /" + route, async () => {
        await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
        await page.goto(app + "/" + route, { waitUntil: "domcontentloaded" });
        await page
          .locator('main[data-screen="' + (route.startsWith("notas/") ? "nota" : route) + '"]')
          .waitFor();
        await night();
        await nightContrast(page);
        if (route === "mensajes") await page.locator(".chat-bubble-mine").waitFor();
        await settled(page);
        if (route === "mensajes") {
          const messages = await chatText(page);
          assert(messages.length >= 2);
          for (const m of messages) {
            assert(m.opacity >= 0.99, JSON.stringify(m));
            const bg = rgbHex(m.bg);
            assert(
              bg && ratio(rgbHex(m.fg), bg) >= 4.5 && ratio(rgbHex(m.meta), bg) >= 4.5,
              JSON.stringify(m),
            );
          }
        }
        if (route === "dados" || route === "juegos") {
          const words = await tabWords(page);
          assert(
            words.length >= 4 && words.every((t) => t.parts.every((w) => w.rects === 1)),
            JSON.stringify(words),
          );
        }
        const measurements = await page.evaluate(() => {
          const doc = document.documentElement;
          const rgb = (s) => {
            const match = s.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
            return match
              ? [+match[1], +match[2], +match[3], match[4] === undefined ? 1 : +match[4]]
              : null;
          };
          const l = (a) => (a ? (0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2]) / 255 : 0);
          const selectors =
            ".surface,.hub-card,.hub-hero,.glass-panel-hero,.feature-header,.glass-header,.area-nav,.chat-thread,.chat-composer,.ne-menu,.glass-dialog,.calendar-board";
          const surfaces = [...document.querySelectorAll(selectors)]
            .filter((e) => {
              let r = e.getBoundingClientRect();
              return r.width > 0 && r.height > 0 && !e.closest(".nocturna-paper-art");
            })
            .map((e) => {
              const s = getComputedStyle(e);
              return {
                classes: typeof e.className === "string" ? e.className : "",
                background: s.backgroundColor,
                color: s.color,
                image: s.backgroundImage,
                light: l(rgb(s.backgroundColor)) > 0.7 && rgb(s.backgroundColor)?.[3] > 0.8,
              };
            });
          const body = getComputedStyle(document.body);
          const controls = [
            ...document.querySelectorAll(
              ".ne-button.glass-action,.calendar-day[aria-pressed=true]",
            ),
          ]
            .filter((e) => !e.disabled && e.getBoundingClientRect().width > 0)
            .map((e) => {
              const s = getComputedStyle(e);
              return {
                text: e.textContent.trim().slice(0, 40),
                bg: s.backgroundColor,
                color: s.color,
                image: s.backgroundImage,
              };
            });
          return {
            overflow: doc.scrollWidth > innerWidth + 1,
            body: body.backgroundColor,
            surfaces,
            controls,
            text: document.querySelector("main")?.innerText.slice(0, 300),
          };
        });
        audit.push({ route, width, ...measurements });
        assert(!measurements.overflow, JSON.stringify({ route, width, overflow: true }));
        assert(
          !measurements.surfaces.some((s) => s.light),
          JSON.stringify(measurements.surfaces.filter((s) => s.light)),
        );
        assert(
          !/Algo salió mal|Something went wrong|Internal Server Error|Application Error/i.test(
            measurements.text || "",
          ),
        );
        for (const c of measurements.controls) {
          const hex = (s) => {
            const a = s.match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/);
            return a
              ? "#" +
                  a
                    .slice(1)
                    .map((x) => (+x).toString(16).padStart(2, "0"))
                    .join("")
              : null;
          };
          const bg = hex(c.bg),
            fg = hex(c.color);
          if (bg && fg && c.image === "none") assert(ratio(bg, fg) >= 4.5, JSON.stringify(c));
        }
        if (
          [
            "panel",
            "calendario",
            "mensajes",
            "ajustes",
            "galeria",
            "nosotros",
            "libro",
            "cine",
            "dados",
            "tareas",
          ].includes(route)
        )
          await page.screenshot({ path: path.join(output, width + "-night-" + route + ".png") });
      });
  await test("Night menu and dense form at actual 280 CSS px DPR4 text200", async () => {
    const deviceCtx = await browser.newContext({
      viewport: { width: 280, height: 640 },
      deviceScaleFactor: 4,
      hasTouch: true,
      serviceWorkers: "block",
      permissions: [],
    });
    await deviceCtx.route("**/*", routeSynthetic);
    const mobile = await deviceCtx.newPage();
    mobile.setDefaultTimeout(12000);
    mobile.on("pageerror", (e) => errors.push(e.message));
    try {
      await login(mobile, 0);
      await settings(mobile);
      await mobile
        .getByRole("group", { name: "Tema de color" })
        .getByRole("button", { name: "Noche", exact: true })
        .click();
      await button(mobile, "Aplicar").click();
      await mobile.goto(app + "/calendario");
      await mobile.locator(".calendar-board").waitFor();
      await mobile.addStyleTag({ content: "html{font-size:200%!important}" });
      await nightContrast(mobile);
      const trigger = mobile.getByRole("button", { name: "Mi perfil" });
      await trigger.focus();
      await mobile.keyboard.press("Enter");
      const menu = mobile.getByRole("menu");
      await menu.waitFor();
      await menu.evaluate((el) =>
        Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {}))),
      );
      const m = await menu.evaluate((el) => ({
        left: el.getBoundingClientRect().left,
        right: el.getBoundingClientRect().right,
        sw: el.scrollWidth,
        cw: el.clientWidth,
        dpr: devicePixelRatio,
        items: [...el.querySelectorAll("[role=menuitem]")].map(
          (x) => x.getBoundingClientRect().height,
        ),
      }));
      assert(
        m.left >= -1 &&
          m.right <= 281 &&
          m.sw <= m.cw + 1 &&
          m.dpr === 4 &&
          m.items.every((x) => x >= 44),
        JSON.stringify(m),
      );
      await mobile.screenshot({ path: path.join(output, "280-night-menu.png") });
      await mobile.keyboard.press("Escape");
      await menu.waitFor({ state: "hidden" });
      await button(mobile, "Proponer plan").click();
      const form = mobile.getByRole("dialog");
      await form.waitFor();
      await form.evaluate((el) =>
        Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {}))),
      );
      const x = await form.evaluate((el) => {
        const b = el.getBoundingClientRect(),
          t = el.querySelector(".ne-dialog-title").getBoundingClientRect(),
          c = el.querySelector(".ne-dialog-close").getBoundingClientRect();
        return {
          left: b.left,
          right: b.right,
          sw: el.scrollWidth,
          cw: el.clientWidth,
          title: t.right,
          close: c.left,
          width: c.width,
          height: c.height,
          dpr: devicePixelRatio,
        };
      });
      assert(
        x.left >= -1 &&
          x.right <= 281 &&
          x.sw <= x.cw + 1 &&
          x.title <= x.close + 1 &&
          x.width === 44 &&
          x.height === 44 &&
          x.dpr === 4,
        JSON.stringify(x),
      );
      await mobile.getByLabel("Título").fill("Cita sintética nocturna");
      await mobile.screenshot({ path: path.join(output, "280-night-form.png") });
      await mobile.keyboard.press("Escape");
      await form.waitFor({ state: "hidden" });
      await mobile.goto(app + "/dados");
      await mobile.locator('main[data-screen="dados"]').waitFor();
      await mobile.addStyleTag({ content: "html{font-size:200%!important}" });
      await settled(mobile);
      const words = await tabWords(mobile);
      assert(
        words.length >= 4 && words.every((t) => t.parts.every((w) => w.rects === 1)),
        JSON.stringify(words),
      );
      assert.equal(await mobile.evaluate(() => devicePixelRatio), 4);
      await mobile.screenshot({ path: path.join(output, "280-night-game-tabs.png") });
    } finally {
      await deviceCtx.close();
    }
  });
  await test("Account B and anonymous never inherit A night, reset returns light", async () => {
    await page.setViewportSize({ width: 1366, height: 900 });
    await settings(page);
    await page.getByRole("button", { name: "Cerrar sesión" }).click();
    await page.waitForURL("**/auth");
    assert.equal(await page.evaluate(() => document.documentElement.dataset.neScheme), undefined);
    await page.emulateMedia({ colorScheme: "dark" });
    await login(page, 1);
    await day();
    await settings(page);
    assert.equal(await read(page, 1), null);
    assert.equal((await read(page, 0)).scheme, "dark");
    await page.getByRole("button", { name: "Cerrar sesión" }).click();
    await page.waitForURL("**/auth");
    await login(page, 0);
    await night();
    await settings(page);
    await button(page, "Restablecer").click();
    await day();
    await save();
    await page.reload();
    await page.locator(".visual-studio").waitFor();
    await day();
    assert.equal((await read(page, 0)).scheme, "light");
  });
  await test("Only expected scoped synthetic expiry cleanup intercepted; no forwarded or other writes", async () => {
    assert.equal(expiryCleanup.length, chosen.includes("cerca") ? widths.length : 0);
    for (const c of expiryCleanup) {
      assert.equal(c.method, "DELETE");
      assert.equal(c.path, "/rest/v1/chat_messages");
      assert.equal(c.route, "/cerca");
      assert.equal(c.forwarded, false);
      assert(ids.includes(c.owner));
      assert(Date.parse(c.cutoff) <= Date.parse(c.observedAt));
    }
    assert.deepEqual(writes, []);
    assert.deepEqual(blocked, []);
  });
  await browser.close();
  fs.writeFileSync(path.join(output, "night-route-audit.json"), JSON.stringify(audit, null, 2));
  fs.writeFileSync(
    path.join(output, "night-results.json"),
    JSON.stringify(
      { results, errors, writes, expiryCleanup, blocked: [...new Set(blocked)] },
      null,
      2,
    ),
  );
  console.log(
    "SUMMARY",
    results.filter((x) => x.pass).length,
    results.filter((x) => !x.pass).length,
    "pageerrors",
    errors.length,
    "unexpected write attempts",
    writes.length,
    "scoped synthetic expiry cleanup",
    expiryCleanup.length,
  );
  if (results.some((x) => !x.pass) || errors.length || writes.length || blocked.length)
    process.exitCode = 1;
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
