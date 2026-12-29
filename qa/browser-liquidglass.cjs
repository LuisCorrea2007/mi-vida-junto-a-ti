/* Synthetic accounts and loopback-only network. No real account or production data. */
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const { mockHistory, sampleMessages } = require("./aurora-chat/mock-history.cjs");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const app = process.env.QA_APP_URL || "http://127.0.0.1:18764";
const backend = process.env.QA_BACKEND_URL || "http://127.0.0.1:18765";
const output = process.env.QA_OUTPUT_DIR || "/tmp/qa-liquidglass";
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
  results = [];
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
    if (req.method() !== "GET") {
      writes.push(req.method() + " " + u.pathname);
      return route.fulfill({ json: [], headers });
    }
    const tab = u.pathname.split("/").pop();
    let data =
      tab === "profiles"
        ? profiles
        : tab === "couple_members"
          ? ids.map((id, i) => ({ id: i === 0 ? "44444444-4444-4444-8444-444444444441" : "44444444-4444-4444-8444-444444444442", couple_id: "33333333-3333-4333-8333-333333333333", user_id: id }))
          : tab === "couples"
            ? [{ id: "33333333-3333-4333-8333-333333333333", code: "synthetic", created_by: ids[0] }]
            : [];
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
  await test("V1 fallback; owner verified v2 only", async () => {
    await page.goto(app + "/auth");
    await page.evaluate((key) => localStorage.setItem(key, "solid"), legacy);
    await login(page, 0);
    await settings(page);
    assert.equal((await info(page)).mode, "solid");
    assert.equal(await read(page, 0), null);
  });
  await test("Draft live preview and cancel; no edit stored", async () => {
    await page.getByRole("button", { name: /Liquid Glass/ }).click();
    await button(page, "Cielo").click();
    await button(page, "Curva").click();
    await button(page, "Amplio").click();
    await button(page, "Helado").click();
    const s = await info(page);
    assert.equal(s.mode, "glass");
    assert.equal(s.shape, "round");
    assert.equal(s.density, "airy");
    assert.equal(s.film, "frosted");
    contrast(s);
    assert.equal(await read(page, 0), null);
    await button(page, "Cancelar").click();
    assert.equal((await info(page)).mode, "solid");
    assert.equal((await info(page)).shape, "soft");
    assert.equal(await read(page, 0), null);
  });
  await test("All four preset tokens meet AA; extreme custom seed safe", async () => {
    for (const name of ["Aurora", "Cielo", "Brisa", "Pétalo"]) {
      await button(page, name).click();
      contrast(await info(page));
    }
    const color = page.locator('input[type="color"]');
    for (const seed of ["#ffffff", "#000000", "#ffff00", "#ff00ff", "#00ff00"]) {
      await color.fill(seed);
      contrast(await info(page));
    }
    await color.fill("#e7a99b");
    contrast(await info(page));
    await page.getByRole("button", { name: /Liquid Glass/ }).click();
    await button(page, "Curva").click();
    await button(page, "Amplio").click();
    await button(page, "Helado").click();
    await button(page, "Aplicar").click();
    const stored = await read(page, 0);
    assert.equal(stored.custom, "#e7a99b");
    assert.equal(stored.palette, "custom");
    assert.equal(stored.shape, "round");
    assert.equal(await page.evaluate((k) => localStorage.getItem(k), legacy), "solid");
    await page.reload();
    await page.locator(".visual-studio").waitFor();
    const s = await info(page);
    assert.equal(s.shape, "round");
    assert.equal(s.film, "frosted");
    contrast(s);
    assert(
      (await page.locator(".visual-live-preview").boundingBox()).width >= 230,
      "desktop preview should breathe",
    );
    await page.screenshot({ path: path.join(output, "desktop-custom.png"), fullPage: true });
  });
  await test("Navigating with unsaved preview discards changes", async () => {
    const before = await info(page);
    await button(page, "Aurora").click();
    await button(page, "Recta").click();
    await page
      .getByRole("navigation", { name: "Navegación principal" })
      .getByRole("link", { name: "Inicio" })
      .click();
    await page.waitForURL("**/panel");
    const after = await info(page);
    assert.equal(after.primary, before.primary);
    assert.equal(after.shape, before.shape);
    await settings(page);
  });
  await test("Physical CSS shape, density and material; OS override", async () => {
    await media("prefers-reduced-transparency", "no-preference");
    const before = await info(page);
    assert.notEqual(before.blur, "none");
    await button(page, "Recta").click();
    await button(page, "Compacto").click();
    const compact = await info(page);
    assert.equal(compact.radius, "12px");
    assert.notEqual(compact.radius, before.radius);
    await media("prefers-reduced-transparency", "reduce");
    assert.equal((await info(page)).blur, "none");
    await media("prefers-reduced-transparency", "no-preference");
    await page.emulateMedia({ reducedMotion: "reduce" });
    const duration = await page
      .locator(".area-nav-list")
      .evaluate((e) => getComputedStyle(e, "::before").transitionDuration);
    assert(duration.split(",").every((x) => parseFloat(x) === 0));
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await button(page, "Cancelar").click();
  });
  await test("Optical lens is floating, bounded and switchable with OS transparency", async () => {
    for (const viewport of [
      { width: 280, height: 640 },
      { width: 390, height: 844 },
      { width: 1366, height: 900 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto(app + "/panel");
      await page.locator("main[data-screen=panel]").waitFor();
      await media("prefers-reduced-transparency", "no-preference");
      const lens = () =>
        page.evaluate(() => {
          const header = document.querySelector(".glass-header"),
            nav = document.querySelector(".area-nav"),
            h = header.getBoundingClientRect(),
            n = nav.getBoundingClientRect();
          const visibleBlur = [...document.querySelectorAll(".prisma-app *")]
            .filter((e) => {
              const r = e.getBoundingClientRect(),
                s = getComputedStyle(e);
              return (
                r.width > 0 &&
                r.height > 0 &&
                r.top < innerHeight &&
                r.bottom > 0 &&
                s.visibility !== "hidden" &&
                s.display !== "none" &&
                s.backdropFilter !== "none"
              );
            })
            .map((e) => e.className);
          return {
            h: { left: h.left, right: h.right, top: h.top },
            n: { left: n.left, right: n.right },
            width: innerWidth,
            filter: getComputedStyle(header).backdropFilter,
            edge: getComputedStyle(header, "::after").display,
            edgePointer: getComputedStyle(header, "::after").pointerEvents,
            shadow: getComputedStyle(header).boxShadow,
            visibleBlur,
            ambient: getComputedStyle(document.querySelector(".prisma-app"), "::before")
              .backgroundImage,
          };
        });
      const v = await lens();
      assert(v.h.left >= 3 && v.h.right <= v.width - 3 && v.h.top >= 4, JSON.stringify(v));
      assert(v.n.left > 0 && v.n.right < v.width, JSON.stringify(v));
      assert.notEqual(v.filter, "none");
      assert.notEqual(v.edge, "none");
      assert.equal(v.edgePointer, "none");
      assert(v.shadow.includes("inset"));
      assert(v.ambient.includes("radial-gradient"));
      assert(v.visibleBlur.length <= 3, JSON.stringify(v));
      await page.evaluate(() =>
        window.scrollTo(0, Math.min(230, document.documentElement.scrollHeight - innerHeight)),
      );
      const scrolled = await lens();
      assert(
        scrolled.h.top >= 4 && scrolled.h.top < 30,
        "sticky header vanished while scrolling " + JSON.stringify(scrolled),
      );
      assert(scrolled.visibleBlur.length <= 3, JSON.stringify(scrolled));
      await page.screenshot({ path: path.join(output, viewport.width + "-optical-scroll.png") });
      const frames = await page.evaluate(
        () =>
          new Promise((resolve) => {
            const start = performance.now(),
              d = [];
            let prior = start;
            function frame(now) {
              d.push(now - prior);
              prior = now;
              if (now - start < 500) requestAnimationFrame(frame);
              else resolve(d.slice(1));
            }
            requestAnimationFrame(frame);
          }),
      );
      const sorted = frames.slice().sort((a, b) => a - b);
      fs.writeFileSync(
        path.join(output, viewport.width + "-optical-metrics.json"),
        JSON.stringify(
          {
            viewport,
            visibleBlur: v.visibleBlur,
            frameCount: frames.length,
            p95Ms: sorted[Math.floor(sorted.length * 0.95)],
            evidence:
              "Local headless Chrome synthetic page, static post-scroll sample; no universal FPS claim",
          },
          null,
          2,
        ),
      );
      assert(frames.length >= 5, "rAF sample incomplete");
      await media("prefers-reduced-transparency", "reduce");
      const reduced = await lens();
      assert.equal(reduced.filter, "none");
      assert.equal(reduced.edge, "none");
      await media("prefers-reduced-transparency", "no-preference");
    }
    await settings(page);
  });
  await test("Opaque compatibility branch when color-mix is unsupported, plus vivid live preview", async () => {
    // CSSOM exposes the exact production @supports block. Apply those rules
    // outside the feature-query for a deterministic older-engine simulation;
    // this verifies declarations, not a claim of running Safari.
    const css = await page.evaluate(() => {
      for (const sheet of document.styleSheets)
        try {
          for (const r of sheet.cssRules)
            if (
              r instanceof CSSSupportsRule &&
              r.conditionText.includes("color-mix") &&
              r.conditionText.includes("not")
            ) {
              return [...r.cssRules].map((rule) => rule.cssText).join("\n");
            }
        } catch {}
      return "";
    });
    assert(css && css.includes("visual-preview-dock"), "compatibility rules absent");
    const fallback = await page.addStyleTag({ content: css });
    const values = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          ".glass-header,.area-nav,.visual-preview-chrome,.visual-preview-dock",
        ),
      ].map((e) => ({
        class: e.className,
        background: getComputedStyle(e).backgroundColor,
        blur: getComputedStyle(e).backdropFilter,
        edge: getComputedStyle(e, "::after").display,
      })),
    );
    assert.equal(values.length, 4);
    for (const v of values) {
      assert(/^rgb\(/.test(v.background), JSON.stringify(v));
      assert.equal(v.blur, "none");
    }
    assert.equal(values.find((v) => v.class === "glass-header").edge, "none");
    await fallback.evaluate((e) => e.remove());
    assert.notEqual((await info(page)).blur, "none");
    const ordered = await page.evaluate(() => {
      const rules = [...document.styleSheets].flatMap((sheet) => {
        try {
          return [...sheet.cssRules];
        } catch {
          return [];
        }
      });
      const fallback = rules.findIndex(
        (r) =>
          r instanceof CSSSupportsRule &&
          r.conditionText.includes("color-mix") &&
          r.conditionText.includes("not") &&
          r.cssText.includes("visual-preview-dock"),
      );
      const forced = rules.findIndex(
        (r) =>
          r instanceof CSSMediaRule &&
          r.conditionText.includes("forced-colors") &&
          r.cssText.includes("visual-preview-dock"),
      );
      return { fallback, forced };
    });
    assert(
      ordered.fallback >= 0 && ordered.forced > ordered.fallback,
      "forced colors must override compatibility fallback",
    );
    await page.emulateMedia({ forcedColors: "active" });
    const getForcedValues = () =>
      page.evaluate(() => {
        const sample = document.createElement("span");
        sample.style.backgroundColor = "Canvas";
        document.body.append(sample);
        const canvas = getComputedStyle(sample).backgroundColor;
        sample.remove();
        const selectors = [
          ".glass-header",
          ".area-nav",
          ".visual-preview-chrome",
          ".visual-preview-dock",
        ];
        return {
          canvas,
          values: selectors.map((selector) => {
            const el = document.querySelector(selector);
            return {
              selector,
              background: getComputedStyle(el).backgroundColor,
              blur: getComputedStyle(el).backdropFilter,
            };
          }),
        };
      });
    for (const mode of ["glass", "solid"]) {
      if (mode === "solid") await page.getByRole("button", { name: /Sólido/ }).click();
      const forcedValues = await getForcedValues();
      for (const v of forcedValues.values) {
        assert.equal(v.background, forcedValues.canvas, JSON.stringify({ mode, ...v }));
        assert.equal(v.blur, "none");
      }
    }
    await button(page, "Cancelar").click();
    await page.screenshot({ path: path.join(output, "desktop-forced-colors.png") });
    await page.emulateMedia({ forcedColors: "none" });
    await button(page, "Cielo").click();
    await button(page, "Claro").click();
    await page.locator(".visual-studio").evaluate((e) => e.scrollIntoView({ block: "start" }));
    await page.screenshot({ path: path.join(output, "desktop-vivid-clear.png") });
    await button(page, "Cancelar").click();
  });
  await test("280 CSS px at DPR4, 200% text and landscape; keyboard", async () => {
    await page.setViewportSize({ width: 280, height: 640 });
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 280,
      height: 640,
      deviceScaleFactor: 4,
      mobile: false,
    });
    await overflow(page, 280);
    assert.equal((await info(page)).dpr, 4);
    await page.locator(".visual-studio").evaluate((el) => el.scrollIntoView({ block: "start" }));
    await page.screenshot({ path: path.join(output, "280-dpr4.png") });
    await page.addStyleTag({ content: "html {font-size:200%!important}" });
    await overflow(page, 280);
    const geometry = await page.locator(".glass-header").evaluate((el) => {
      const h = el.getBoundingClientRect(),
        profile = el.querySelector('button[aria-label="Mi perfil"]'),
        a = profile.firstElementChild.getBoundingClientRect();
      const controls = [...el.querySelectorAll("button")]
        .map((e) => e.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.height > 0);
      return {
        header: { left: h.left, right: h.right, top: h.top, bottom: h.bottom },
        avatar: { left: a.left, right: a.right, width: a.width, height: a.height },
        controls: controls.map((r) => ({
          left: r.left,
          right: r.right,
          top: r.top,
          bottom: r.bottom,
        })),
        scrollPadding: parseFloat(
          getComputedStyle(document.documentElement).scrollPaddingBlockStart,
        ),
      };
    });
    assert.equal(geometry.avatar.width, 34);
    assert.equal(geometry.avatar.height, 34);
    assert(
      geometry.avatar.right <= geometry.header.right &&
        geometry.controls.every(
          (r) => r.left >= geometry.header.left - 1 && r.right <= geometry.header.right + 1,
        ),
      JSON.stringify(geometry),
    );
    assert(geometry.scrollPadding >= geometry.header.bottom, JSON.stringify(geometry));
    const profile = page.getByRole("button", { name: "Cambiar foto" });
    assert(await profile.isVisible(), "profile photo button remains available");
    const profileGeometry = await profile.evaluate((el) => {
      const header = el.closest(".settings-profile-header"),
        avatar = header.firstElementChild,
        label = el.querySelector("span");
      const button = el.getBoundingClientRect(),
        holder = header.getBoundingClientRect(),
        image = avatar.getBoundingClientRect();
      const text = label.firstChild,
        words = label.textContent.trim().split(/\s+/);
      let start = 0;
      const wordRects = words.map((word) => {
        const offset = text.textContent.indexOf(word, start);
        const range = document.createRange();
        range.setStart(text, offset);
        range.setEnd(text, offset + word.length);
        start = offset + word.length;
        return [...range.getClientRects()].map((r) => ({
          x: r.x,
          right: r.right,
          y: r.y,
          bottom: r.bottom,
        }));
      });
      return {
        holder: { x: holder.x, right: holder.right },
        button: {
          x: button.x,
          right: button.right,
          y: button.y,
          bottom: button.bottom,
          height: button.height,
        },
        image: { x: image.x, right: image.right, y: image.y, bottom: image.bottom },
        wordRects,
        label: label.textContent.trim(),
      };
    });
    assert.equal(profileGeometry.label, "Cambiar foto");
    const { holder, button: photoBox, image: avatarBox, wordRects } = profileGeometry;
    assert(
      photoBox.x >= holder.x - 1 && photoBox.right <= holder.right + 1 && photoBox.height >= 44,
      JSON.stringify(profileGeometry),
    );
    assert(
      photoBox.y >= avatarBox.bottom - 1 || photoBox.x >= avatarBox.right - 1,
      "avatar and action overlap",
    );
    assert(
      wordRects.every(
        (rects) =>
          rects.length === 1 &&
          rects[0].x >= photoBox.x - 1 &&
          rects[0].right <= photoBox.right + 1 &&
          rects[0].y >= photoBox.y - 1 &&
          rects[0].bottom <= photoBox.bottom + 1,
      ),
      JSON.stringify(profileGeometry),
    );
    await profile.evaluate((el) => el.scrollIntoView({ block: "start" }));
    const anchor = await profile.evaluate((el) => ({
      y: el.getBoundingClientRect().top,
      header: document.querySelector(".glass-header").getBoundingClientRect().bottom,
    }));
    assert(
      anchor.y >= anchor.header + 2,
      "scroll anchor clipped by floating header " + JSON.stringify(anchor),
    );
    await page.screenshot({ path: path.join(output, "280-text200-profile.png") });
    await button(page, "Recta").focus();
    await page.keyboard.press("Space");
    assert.equal((await info(page)).shape, "crisp");
    await button(page, "Cancelar").click();
    await page.screenshot({ path: path.join(output, "280-text200.png") });
    await page.setViewportSize({ width: 568, height: 320 });
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 568,
      height: 320,
      deviceScaleFactor: 3,
      mobile: false,
    });
    await overflow(page, 568);
    await cdp.send("Emulation.clearDeviceMetricsOverride");
    await page.setViewportSize({ width: 1366, height: 900 });
    await page.reload();
    await page.locator(".visual-studio").waitFor();
  });
  await test("Liquid Glass on dashboard and calendar at actual desktop and mobile layouts", async () => {
    for (const viewport of [
      { width: 1366, height: 900 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(viewport);
      for (const route of ["panel", "calendario"]) {
        await page.goto(app + "/" + route);
        await page.locator('main[data-screen="' + route + '"]').waitFor();
        await page.waitForFunction(() => document.documentElement.dataset.neVisual === "1");
        const s = await info(page);
        assert.equal(s.shape, "round");
        assert.equal(s.mode, "glass");
        assert.notEqual(s.blur, "none");
        contrast(s);
        assert(s.docWidth <= viewport.width + 1, route + " " + JSON.stringify(s));
        await page.locator("main").evaluate((el) =>
          Promise.all(
            el
              .getAnimations({ subtree: true })
              .filter((a) => a.effect?.getTiming().iterations !== Infinity)
              .map((a) => a.finished.catch(() => {})),
          ),
        );
        await page.screenshot({ path: path.join(output, viewport.width + "-" + route + ".png") });
      }
    }
    await page.setViewportSize({ width: 1366, height: 900 });
    await settings(page);
  });
  await test("Grouped Home, native preference checkbox, and actual module composition", async () => {
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 1366, height: 900 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto(app + "/panel");
      await page.locator("main[data-screen=panel]").waitFor();
      const launchpad = page.locator(".prisma-shortcuts");
      const group = await launchpad.evaluate((el) => ({
        gap: getComputedStyle(el).gap,
        columns: getComputedStyle(el).gridTemplateColumns.split(" ").length,
        children: [...el.querySelectorAll(".glass-shortcut")].map((x) => ({
          r: getComputedStyle(x).borderRadius,
          shadow: getComputedStyle(x).boxShadow,
          box: x.getBoundingClientRect().width,
        })),
      }));
      assert.equal(group.gap, "1px");
      assert.equal(group.columns, viewport.width === 390 ? 2 : 3);
      assert(
        group.children.length >= 2 &&
          group.children.every((x) => x.r === "0px" && x.shadow === "none" && x.box > 100),
        JSON.stringify(group),
      );
      await page.screenshot({ path: path.join(output, viewport.width + "-companion-home.png") });
      await page.getByRole("button", { name: "Personalizar inicio" }).click();
      const dialog = page.getByRole("dialog");
      await dialog.waitFor();
      const pref = dialog.locator("input.ne-preference-toggle").first();
      await pref.waitFor();
      const checked = await pref.isChecked();
      assert.equal(await pref.evaluate((e) => getComputedStyle(e).appearance), "none");
      await pref.focus();
      await page.keyboard.press("Space");
      assert.equal(await pref.isChecked(), !checked);
      await page.screenshot({
        path: path.join(output, viewport.width + "-companion-preferences.png"),
      });
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
    }
  });
  await test("Actual two-sided chat, grouped settings and calendar with legible selected day", async () => {
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 1366, height: 900 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto(app + "/mensajes");
      await page.getByRole("log", { name: "Conversación privada" }).waitFor();
      await page.locator(".chat-bubble-mine").first().waitFor();
      await page.locator(".chat-bubble-other").first().waitFor();
      const bubbles = await page.evaluate(() =>
        [".chat-bubble-mine", ".chat-bubble-other"].map((sel) => {
          const e = document.querySelector(sel),
            s = getComputedStyle(e);
          return {
            bg: s.backgroundColor,
            color: s.color,
            bl: s.borderBottomLeftRadius,
            br: s.borderBottomRightRadius,
          };
        }),
      );
      assert.notEqual(bubbles[0].bg, bubbles[1].bg);
      assert.equal(bubbles[0].br, "5px");
      assert.equal(bubbles[1].bl, "5px");
      const composer = await page
          .getByRole("button", { name: "Enviar", exact: true })
          .boundingBox(),
        nav = await page.locator(".area-nav").boundingBox();
      assert(
        composer &&
          nav &&
          (viewport.width >= 1100
            ? composer.x >= nav.x + nav.width - 1
            : composer.y + composer.height <= nav.y + 2),
      );
      await page.screenshot({ path: path.join(output, viewport.width + "-companion-chat.png") });
      await page.goto(app + "/calendario");
      await page.locator(".calendar-board").waitFor();
      const day = page.locator(".calendar-day").first();
      await day.focus();
      await page.keyboard.press("Space");
      assert.equal(await day.getAttribute("aria-pressed"), "true");
      assert.equal(await day.evaluate((e) => getComputedStyle(e).color), "rgb(255, 255, 255)");
      await page.screenshot({
        path: path.join(output, viewport.width + "-companion-calendar-selected.png"),
      });
      await settings(page);
      const fields = page.locator(".companion-fields");
      assert.equal(await fields.locator(".companion-field-row").count(), 3);
      await fields.evaluate((e) => e.scrollIntoView({ block: "start" }));
      await page.screenshot({
        path: path.join(output, viewport.width + "-companion-settings.png"),
      });
    }
  });
  await test("Semantic destructive hover remains distinguishable in a real task row", async () => {
    await page.setViewportSize({ width: 1366, height: 900 });
    await page.goto(app + "/tareas");
    await page.getByText("Pendiente sintético de diseño").waitFor();
    const target = page.getByRole("button", { name: "Borrar pendiente" });
    await target.waitFor();
    const idle = await target.evaluate((el) => getComputedStyle(el).color);
    await target.hover();
    const hover = await target.evaluate((el) => {
      const probe = document.createElement("span");
      probe.style.color = "var(--destructive)";
      document.body.append(probe);
      const destructive = getComputedStyle(probe).color;
      probe.remove();
      return { actual: getComputedStyle(el).color, destructive };
    });
    assert.notEqual(idle, hover.actual);
    assert.equal(hover.actual, hover.destructive, JSON.stringify(hover));
    await page.screenshot({ path: path.join(output, "1366-companion-destructive-hover.png") });
  });
  await test("Native-like menu and dense form sheet: 280 DPR4 text200, keyboard and touch geometry", async () => {
    // Context-level deviceScaleFactor is stable across navigation and screenshots;
    // CDP viewport overrides alone are not: Playwright restores context metrics.
    try {
      for (const viewport of [
        { width: 390, height: 844, dpr: 3, text: 100 },
        { width: 1366, height: 900, dpr: 1, text: 100 },
        { width: 280, height: 640, dpr: 4, text: 200 },
      ]) {
        const deviceCtx = await browser.newContext({
          viewport: { width: viewport.width, height: viewport.height },
          deviceScaleFactor: viewport.dpr,
          hasTouch: viewport.width < 500,
          serviceWorkers: "block",
          permissions: [],
        });
        await deviceCtx.route("**/*", routeSynthetic);
        const mobile = await deviceCtx.newPage();
        mobile.setDefaultTimeout(12000);
        mobile.on("pageerror", (e) => errors.push(e.message));
        try {
          await login(mobile, 0);
          await mobile.goto(app + "/calendario");
          await mobile.locator(".calendar-board").waitFor();
          assert.equal(await mobile.evaluate(() => devicePixelRatio), viewport.dpr);
          if (viewport.text === 200)
            await mobile.addStyleTag({ content: "html {font-size:200%!important}" });
          const trigger = mobile.getByRole("button", { name: "Mi perfil" });
          await trigger.focus();
          await mobile.keyboard.press("Enter");
          const menu = mobile.getByRole("menu");
          await menu.waitFor();
          await menu.evaluate((el) =>
            Promise.all(
              el
                .getAnimations({ subtree: true })
                .filter((a) => a.effect?.getTiming().iterations !== Infinity)
                .map((a) => a.finished.catch(() => {})),
            ),
          );
          const mm = await menu.evaluate((el) => ({
            left: el.getBoundingClientRect().left,
            right: el.getBoundingClientRect().right,
            width: el.scrollWidth,
            client: el.clientWidth,
            items: [...el.querySelectorAll("[role=menuitem]")].map(
              (x) => x.getBoundingClientRect().height,
            ),
            dpr: devicePixelRatio,
          }));
          assert.equal(mm.dpr, viewport.dpr);
          assert(
            mm.left >= -1 &&
              mm.right <= viewport.width + 1 &&
              mm.width <= mm.client + 1 &&
              mm.items.every((x) => x >= 44),
            JSON.stringify(mm),
          );
          await mobile.screenshot({
            path: path.join(output, viewport.width + "-companion-menu.png"),
          });
          await mobile.keyboard.press("Escape");
          await menu.waitFor({ state: "hidden" });
          await button(mobile, "Proponer plan").click();
          const form = mobile.getByRole("dialog");
          await form.waitFor();
          await form.evaluate((el) =>
            Promise.all(
              el
                .getAnimations({ subtree: true })
                .filter((a) => a.effect?.getTiming().iterations !== Infinity)
                .map((a) => a.finished.catch(() => {})),
            ),
          );
          const geometry = await form.evaluate((el) => {
            const box = el.getBoundingClientRect(),
              title = el.querySelector(".ne-dialog-title").getBoundingClientRect(),
              close = el.querySelector(".ne-dialog-close").getBoundingClientRect();
            const fields = [...el.querySelectorAll("button,input,select,textarea")]
              .map((x) => ({ el: x, rect: x.getBoundingClientRect() }))
              .filter(({ rect }) => rect.width > 0 && rect.height > 0)
              .map(({ el, rect }) => ({
                label:
                  el.getAttribute("aria-label") || el.id || el.textContent?.trim().slice(0, 40),
                left: rect.left,
                right: rect.right,
              }));
            return {
              left: box.left,
              right: box.right,
              width: el.scrollWidth,
              client: el.clientWidth,
              title: { right: title.right, top: title.top, bottom: title.bottom },
              close: {
                left: close.left,
                right: close.right,
                width: close.width,
                height: close.height,
              },
              fields,
              dpr: devicePixelRatio,
            };
          });
          assert(
            geometry.left >= -1 &&
              geometry.right <= viewport.width + 1 &&
              geometry.width <= geometry.client + 1,
            JSON.stringify(geometry),
          );
          assert(
            geometry.title.right <= geometry.close.left + 1 &&
              geometry.close.width === 44 &&
              geometry.close.height === 44,
            JSON.stringify(geometry),
          );
          assert(
            geometry.fields.every(
              (e) => e.left >= geometry.left - 1 && e.right <= geometry.right + 1,
            ),
            JSON.stringify(geometry),
          );
          assert.equal(geometry.dpr, viewport.dpr);
          await mobile.getByLabel("Título").fill("Cita de laboratorio");
          await mobile.getByLabel("Detalles").fill("Contenido sintético no guardado.");
          await mobile.getByLabel("Título").evaluate((e) => e.scrollIntoView({ block: "center" }));
          assert.equal(await mobile.evaluate(() => devicePixelRatio), viewport.dpr);
          await mobile.screenshot({
            path: path.join(output, viewport.width + "-companion-plan-form.png"),
          });
          await mobile.keyboard.press("Escape");
          await form.waitFor({ state: "hidden" });
        } finally {
          await deviceCtx.close();
        }
      }
    } finally {
      await page.setViewportSize({ width: 1366, height: 900 });
      await settings(page);
    }
  });
  await test("Account B shares only legacy mode, not account A visual; logout clears runtime", async () => {
    await page.getByRole("button", { name: "Cerrar sesión" }).click();
    await page.waitForURL("**/auth");
    assert.equal((await info(page)).active, undefined);
    await login(page, 1);
    await settings(page);
    const s = await info(page);
    assert.equal(s.mode, "solid");
    assert.equal(s.shape, "soft");
    assert.equal(s.density, "comfortable");
    assert.equal(s.primary, "#58438d");
    assert.equal(await read(page, 1), null);
    await button(page, "Brisa").click();
    await button(page, "Aplicar").click();
    assert.equal((await read(page, 1)).palette, "mint");
    assert.equal((await read(page, 0)).palette, "custom");
    await page.getByRole("button", { name: "Cerrar sesión" }).click();
    await page.waitForURL("**/auth");
    await login(page, 0);
    await settings(page);
    assert.equal((await read(page, 0)).palette, "custom");
    assert.equal((await info(page)).shape, "round");
  });
  await test("Reset only persists on apply, defaults after reload", async () => {
    await button(page, "Restablecer").click();
    assert.equal((await info(page)).shape, "soft");
    assert.equal((await read(page, 0)).palette, "custom");
    await button(page, "Aplicar").click();
    await page.reload();
    await page.locator(".visual-studio").waitFor();
    const stored = await read(page, 0);
    assert.deepEqual(stored, {
      mode: "system",
      scheme: "light",
      palette: "aurora",
      custom: "#58438d",
      shape: "soft",
      density: "comfortable",
      film: "balanced",
    });
    contrast(await info(page));
    await page.screenshot({ path: path.join(output, "desktop-default.png"), fullPage: true });
  });
  await browser.close();
  fs.writeFileSync(
    path.join(output, "liquidglass-results.json"),
    JSON.stringify({ results, errors, writes, blocked: [...new Set(blocked)] }, null, 2),
  );
  console.log(
    "SUMMARY",
    results.filter((x) => x.pass).length,
    results.filter((x) => !x.pass).length,
    "pageerrors",
    errors.length,
    "backend writes",
    writes.length,
  );
  if (results.some((x) => !x.pass) || errors.length || writes.length) process.exitCode = 1;
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
