const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const fs = require("fs");
const path = require("path");
const out = process.env.QA_OUTPUT_DIR || __dirname;
fs.mkdirSync(out, { recursive: true });
const app = process.env.QA_APP_URL || "http://127.0.0.1:18784";
const mockOrigin = process.env.QA_BACKEND_ORIGIN || "http://127.0.0.1:18785";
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
const appState = {
  version: 2,
  name: "Nuestro rincón de primavera",
  garden: {
    "3,3": "tree",
    "7,3": "tree",
    "23,3": "tree",
    "4,11": "tree",
    "24,12": "tree",
    "6,14": "rosebush",
    "7,14": "flowers",
    "9,14": "flowers",
    "8,6": "flowers",
    "9,7": "rosebush",
    "18,7": "rosebush",
    "18,8": "flowers",
    "19,6": "sunflower",
    "20,7": "flowers",
    "3,16": "flowers",
    "5,16": "rosebush",
    "6,17": "flowers",
    "17,16": "rosebush",
    "18,18": "flowers",
    "20,12": "flowers",
    "8,9": "bench",
    "18,14": "lamp",
    "7,7": "lamp",
    "9,18": "plant",
    "18,11": "plant",
    "16,13": "plant",
    "8,17": "cat",
    "17,17": "heart",
    "10,15": "flowers",
  },
  home: {
    "8,7": "sofa",
    "15,6": "bed",
    "10,12": "rug",
    "18,10": "bookshelf",
    "20,16": "plant",
    "6,13": "fireplace",
    "14,10": "table",
    "19,13": "chair",
    "9,17": "plant",
    "6,6": "plant",
  },
};
let worldRow = {
  couple_id: couple,
  updated_at: "2026-12-27T20:00:00.000Z",
  world: structuredClone(appState),
};
let version = 0;
let holdSave = false,
  saveArrived = false,
  releaseSave;
let presenceWrites = 0,
  presenceReads = 0,
  failPresence = false;
const appAssets = [];
const versionString = () => new Date(Date.UTC(2026, 11, 27, 20, 1, version++)).toISOString();

(async () => {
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
  await ctx.routeWebSocket("**/*", (ws) => ws.close());
  await ctx.route("**/*", async (route) => {
    const req = route.request(),
      u = new URL(req.url());
    if (u.origin === app) {
      appAssets.push(u.pathname);
      if (req.method() !== "GET" && req.method() !== "HEAD") {
        blocked.push("local non-GET " + u.pathname);
        return route.fulfill({ status: 200, json: { sent: 0 } });
      }
      return route.continue();
    }
    if (u.origin !== mockOrigin) {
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
    if (u.pathname.includes("/rpc/")) return route.fulfill({ status: 200, headers, json: null });
    const tab = u.pathname.split("/").pop();
    let data = records.get(tab) || [];
    if (tab === "profiles")
      data = u.searchParams.has("id")
        ? profiles.filter((p) => u.searchParams.get("id").includes(p.id))
        : profiles;
    if (tab === "couple_members")
      data = [
        { couple_id: couple, user_id: user.id },
        { couple_id: couple, user_id: partner },
      ];
    if (tab === "couples") data = [{ id: couple, code: "synthetic", created_by: user.id }];
    if (tab === "couple_worlds") {
      if (req.method() === "PATCH") {
        writes.push("PATCH couple_worlds");
        saveArrived = true;
        const body = req.postDataJSON(),
          expected = u.searchParams.get("updated_at");
        if (holdSave)
          await new Promise((resolve) => {
            releaseSave = resolve;
          });
        if (expected !== "eq." + worldRow.updated_at) data = [];
        else {
          worldRow = {
            ...worldRow,
            world: structuredClone(body.world),
            updated_at: versionString(),
          };
          data = [{ updated_at: worldRow.updated_at }];
        }
      } else if (req.method() === "GET") data = [structuredClone(worldRow)];
      else throw Error("Unexpected world mutation: " + req.method());
    } else if (tab === "couple_world_players") {
      if (req.method() === "POST") {
        presenceWrites++;
        writes.push("POST couple_world_players");
        data = [];
      } else {
        presenceReads++;
        data = [];
      }
      if (failPresence)
        return route.fulfill({
          status: 404,
          headers,
          json: { code: "PGRST205", message: "synthetic unavailable" },
        });
    }
    if (req.method() === "HEAD") return route.fulfill({ status: 200, headers, body: "" });
    const single = (req.headers().accept || "").includes("vnd.pgrst.object");
    return route.fulfill({ status: 200, headers, json: single ? data[0] || null : data });
  });
  await ctx.addInitScript(() => localStorage.setItem("ne-visual-appearance-v1", "glass"));
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  page.on("pageerror", (e) =>
    errors.push({ url: page.url().replace(app, ""), message: e.message.slice(0, 300) }),
  );
  async function test(name, fn) {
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
    await page.locator("#li-email").fill(user.email);
    await page.locator("#li-pass").fill("Synthetic1234!");
    await page
      .locator("form")
      .filter({ has: page.locator("#li-email") })
      .locator("button[type=submit]")
      .click();
    await page.waitForURL("**/panel");
    if (appAssets.some((url) => url.includes("/retro/mgba-0.3.1/")))
      throw Error("Retro engine loaded before starting game");
  });

  const gba = path.join(out, "synthetic-qa.gba");
  require("node:child_process").execFileSync("python3", [
    path.join(__dirname, "retro-synthetic-rom.py"),
    gba,
  ]);
  const screen = page.locator(".retro-screen canvas");
  const readPixel = () =>
    page.evaluate(() =>
      Array.from(
        document.querySelector(".retro-screen canvas").getContext("2d").getImageData(100, 100, 1, 1)
          .data,
      ),
    );
  const check = async (fn, timeout = 12000) => {
    const t = Date.now();
    while (!(await fn())) {
      if (Date.now() - t > timeout) throw Error("Timed out waiting for state");
      await page.waitForTimeout(100);
    }
  };
  const green = async () => {
    const p = await readPixel();
    return p[1] > 220 && p[0] < 30;
  };
  const red = async () => {
    const p = await readPixel();
    return p[0] > 220 && p[1] < 30;
  };
  const launch = async () => {
    await page.getByLabel("Archivo de cartucho").setInputFiles(gba);
    await page.getByLabel("Confirmo que puedo usar este archivo.").check();
    await page.getByRole("button", { name: "Iniciar juego" }).click();
    await check(green, 25000);
  };
  await test("Sala retro, carga diferida y autorización obligatoria", async () => {
    await page.goto(app + "/mundo");
    await page.getByRole("heading", { name: "Sala de juegos retro" }).waitFor();
    if (appAssets.some((p) => p.includes("/retro/mgba-0.3.1/"))) throw Error("SDK prematuro");
    if (!(await page.getByRole("button", { name: "Iniciar juego" }).isDisabled()))
      throw Error("Missing import guard");
    await page
      .getByLabel("Archivo de cartucho")
      .setInputFiles({
        name: "invalid.zip",
        mimeType: "application/octet-stream",
        buffer: Buffer.alloc(192),
      });
    await page.getByText("Selecciona un archivo .gba, .gb o .gbc, sin comprimir.").waitFor();
    await page.screenshot({ path: path.join(out, "retro-desktop-idle.png") });
  });
  await test("mGBA WASM arranca una ROM ARM original y muestra framebuffer", async () => {
    await launch();
    if (!appAssets.some((p) => p.endsWith("/mgba.wasm"))) throw Error("No WASM asset");
    if ((await screen.count()) !== 1) throw Error("Duplicate canvas");
    await page.screenshot({ path: path.join(out, "retro-desktop-playing.png") });
  });
  await test("Teclado enfocado: A mantenida cambia framebuffer y libera", async () => {
    await screen.focus();
    await page.keyboard.down("x");
    await check(red);
    await page.keyboard.up("x");
    await check(green);
  });
  await test("Control táctil A: pulsación y liberación real", async () => {
    const pad = page.getByRole("button", { name: "A", exact: true });
    await pad.scrollIntoViewIfNeeded();
    const box = await pad.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await check(red);
    await page.mouse.up();
    await check(green);
  });
  await test("Multitouch A+B real, cancela punteros y libera por blur", async () => {
    const a = page.getByRole("button", { name: "A", exact: true }),
      b = page.getByRole("button", { name: "B", exact: true });
    await a.scrollIntoViewIfNeeded();
    await b.scrollIntoViewIfNeeded();
    const p = await page.context().newCDPSession(page);
    const ac = await a.boundingBox(),
      bc = await b.boundingBox();
    const point = (r, id) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2, id });
    await page.evaluate(() => {
      window.__ptr = [];
      document.addEventListener(
        "pointerdown",
        (e) =>
          window.__ptr.push([
            e.pointerId,
            e.pointerType,
            e.target.closest("button")?.getAttribute("aria-label"),
          ]),
        true,
      );
    });
    try {
      await p.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [point(ac, 1), point(bc, 2)],
      });
      await check(async () => {
        const q = await readPixel();
        return q[0] > 220 && q[1] > 220 && q[2] < 30;
      }, 5000);
    } catch (e) {
      throw Error(
        `${e.message}; ptr=${JSON.stringify(await page.evaluate(() => window.__ptr))}; pixel=${JSON.stringify(await readPixel())}`,
      );
    } finally {
      await p.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
      await p.detach();
    }
    await check(green);
    await a.dispatchEvent("pointerdown", {
      pointerId: 151,
      pointerType: "touch",
      button: 0,
      bubbles: true,
    });
    await check(red);
    await b.dispatchEvent("pointerdown", {
      pointerId: 152,
      pointerType: "touch",
      button: 0,
      bubbles: true,
    });
    await check(async () => {
      const q = await readPixel();
      return q[0] > 220 && q[1] > 220 && q[2] < 30;
    });
    await a.dispatchEvent("pointercancel", { pointerId: 151, pointerType: "touch", bubbles: true });
    await check(async () => {
      const q = await readPixel();
      return q[2] > 220 && q[0] < 30;
    });
    await b.dispatchEvent("lostpointercapture", {
      pointerId: 152,
      pointerType: "touch",
      bubbles: true,
    });
    await check(green);
    await screen.focus();
    await page.keyboard.down("x");
    await check(red);
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await check(green);
    await page.keyboard.up("x");
  });
  await test("Fullscreen nativo cuando disponible, no reinicia cartucho", async () => {
    await page.getByRole("button", { name: "Ampliar pantalla", exact: true }).click();
    await page.waitForFunction(
      () => document.querySelector(".retro-console").dataset.immersive !== "none",
    );
    const mode = await page.locator(".retro-console").getAttribute("data-immersive");
    if (
      mode === "native" &&
      !(await page.evaluate(() => document.fullscreenElement?.classList.contains("retro-console")))
    )
      throw Error("Native fullscreen absent");
    await check(green);
    await page.getByRole("button", { name: "Salir de pantalla ampliada" }).click();
    await page.locator('.retro-console[data-immersive="none"]').waitFor();
  });
  await test("Cadencia de frames y DPI 3", async () => {
    const a = Number(await screen.getAttribute("data-frames"));
    const raf = await page.evaluate(
      () =>
        new Promise((resolve) => {
          let last = 0,
            s = [];
          function tick(t) {
            if (last) s.push(t - last);
            last = t;
            if (s.length >= 100) resolve(s);
            else requestAnimationFrame(tick);
          }
          requestAnimationFrame(tick);
        }),
    );
    await page.waitForTimeout(1700);
    const rendered = Number(await screen.getAttribute("data-frames")) - a;
    if (rendered < 60) throw Error("Core frame loop did not advance");
    const cd = await page.context().newCDPSession(page);
    await cd.send("Emulation.setDeviceMetricsOverride", {
      width: 390,
      height: 844,
      deviceScaleFactor: 3,
      mobile: false,
    });
    await page.waitForTimeout(200);
    const m = await page.evaluate(() => {
      let c = document.querySelector(".retro-screen canvas"),
        r = c.getBoundingClientRect();
      return {
        dpr: devicePixelRatio,
        width: c.width,
        height: c.height,
        css: r.width,
        scroll: document.documentElement.scrollWidth,
        viewport: innerWidth,
      };
    });
    if (m.dpr !== 3 || m.width !== 240 || m.height !== 160 || m.scroll > m.viewport + 1)
      throw Error(JSON.stringify(m));
    await page.screenshot({ path: path.join(out, "retro-dpr3.png") });
    await cd.send("Emulation.clearDeviceMetricsOverride");
    await cd.detach();
    await page.setViewportSize({ width: 1366, height: 900 });
    const sorted = raf.slice().sort((a, b) => a - b);
    fs.writeFileSync(
      path.join(out, "retro-performance.json"),
      JSON.stringify(
        { renderedFrames: rendered, rafMedianMs: sorted[50], rafP95Ms: sorted[95], dpi: m },
        null,
        2,
      ),
    );
  });
  await test("Fullscreen fallback portrait and landscape; same canvas, no overflow", async () => {
    await page.evaluate(() => {
      window.__retroCanvas = document.querySelector(".retro-screen canvas");
      document.querySelector(".retro-console").requestFullscreen = () =>
        Promise.reject(new Error("QA fallback"));
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Ampliar pantalla", exact: true }).click();
    await page.locator('.retro-console[data-immersive="modal"]').waitFor();
    for (const size of [
      { width: 320, height: 568 },
      { width: 390, height: 844 },
      { width: 844, height: 390 },
      { width: 1366, height: 768 },
    ]) {
      await page.setViewportSize(size);
      await page.waitForTimeout(100);
      let m = await page.evaluate(() => {
        const el = document.querySelector(".retro-console"),
          canvas = document.querySelector(".retro-screen canvas"),
          r = canvas.getBoundingClientRect();
        return {
          same: window.__retroCanvas === canvas,
          aspect: r.width / r.height,
          overflow: el.scrollWidth > el.clientWidth + 2,
          canvasWidth: r.width,
          canvasHeight: r.height,
        };
      });
      if (!m.same || m.overflow || Math.abs(m.aspect - 1.5) > 0.1 || m.canvasWidth < 180)
        throw Error(JSON.stringify({ size, m }));
      await page.screenshot({
        path: path.join(out, `retro-immersive-${size.width}x${size.height}.png`),
      });
    }
    await page.keyboard.press("Escape");
    await page.locator('.retro-console[data-immersive="none"]').waitFor();
    await page.setViewportSize({ width: 1366, height: 900 });
    await check(green);
  });
  await test("Pausa y reanudación manual", async () => {
    await page.getByRole("button", { name: "Pausa", exact: true }).click();
    await page.getByText("En pausa", { exact: true }).waitFor();
    const before = await screen.getAttribute("data-frames");
    await page.waitForTimeout(350);
    if (before !== (await screen.getAttribute("data-frames"))) throw Error("Still running");
    await page.getByRole("button", { name: "Continuar", exact: true }).click();
    await check(async () => before !== (await screen.getAttribute("data-frames")));
  });
  await test("Pestaña oculta pausa y restaura sin reanudar una pausa manual", async () => {
    await page.getByRole("button", { name: "Pausa", exact: true }).click();
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
      document.dispatchEvent(new Event("visibilitychange"));
      Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.getByText("En pausa", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Continuar", exact: true }).click();
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.getByText("En pausa", { exact: true }).waitFor();
    let f = await screen.getAttribute("data-frames");
    await page.waitForTimeout(350);
    if (f !== (await screen.getAttribute("data-frames"))) throw Error("Hidden loop active");
    await page.evaluate(() => {
      delete document.hidden;
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.getByText("En pausa", { exact: true }).waitFor({ state: "hidden" });
  });
  await test("Guardado local, exportar y cargar ranura", async () => {
    await page.getByRole("button", { name: "Guardar", exact: true }).first().click();
    await page.getByText("Partida guardada en la ranura 1 de este dispositivo.").waitFor();
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Exportar ranura 1" }).click();
    const d = await download;
    if (d.suggestedFilename() !== "partida-retro-1.state") throw Error("Wrong export");
    await page.getByRole("button", { name: "Cargar", exact: true }).first().click();
    await page.getByText("Partida 1 recuperada.").waitFor();
  });
  await test("Cerrar y reabrir misma ROM, persiste guardado sin almacenar ROM", async () => {
    await page.getByRole("button", { name: "Cerrar", exact: true }).click();
    await page.getByText("Sesión cerrada. El archivo de juego no se conserva.").waitFor();
    await launch();
    if (!(await page.getByRole("button", { name: "Cargar", exact: true }).first().isEnabled()))
      throw Error("Local save lost");
    const files = await page.evaluate(async () => {
      const root = await navigator.storage.getDirectory(),
        dir = await root.getDirectoryHandle("mgba"),
        files = [];
      for await (const [ns, item] of dir.entries()) {
        if (item.kind === "directory") for await (const [name] of item.entries()) files.push(name);
      }
      return files;
    });
    if (files.some((f) => f.endsWith(".gba"))) throw Error("ROM persisted");
  });
  for (const width of [768, 390, 320])
    await test(`Responsive ${width}px`, async () => {
      await page.setViewportSize({ width, height: 850 });
      await page.waitForTimeout(200);
      const size = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        width: innerWidth,
        canvas: document.querySelector(".retro-screen canvas").getBoundingClientRect().width,
      }));
      if (size.scroll > width + 1 || size.canvas > width) throw Error(JSON.stringify(size));
      await page.screenshot({ path: path.join(out, `retro-${width}.png`), fullPage: true });
    });
  await test("Game Boy y Game Boy Color arrancan cartuchos originales", async () => {
    for (const ext of ["gb", "gbc"]) {
      await page.getByRole("button", { name: "Cerrar", exact: true }).click();
      await page.getByText("Sesión cerrada. El archivo de juego no se conserva.").waitFor();
      const rom = path.join(out, `synthetic-qa.${ext}`);
      require("node:child_process").execFileSync("python3", [
        path.join(__dirname, "retro-synthetic-rom.py"),
        rom,
      ]);
      await page.getByLabel("Archivo de cartucho").setInputFiles(rom);
      await page.getByLabel("Confirmo que puedo usar este archivo.").check();
      await page.getByRole("button", { name: "Iniciar juego" }).click();
      await check(async () => {
        const f = Number(await screen.getAttribute("data-frames"));
        return f > 60;
      }, 20000);
      if (
        (await screen.getAttribute("width")) !== "160" ||
        (await screen.getAttribute("height")) !== "144"
      )
        throw Error(`Wrong ${ext} dimensions`);
      const idle = await readPixel();
      await screen.focus();
      await page.keyboard.down("x");
      await check(async () => JSON.stringify(await readPixel()) !== JSON.stringify(idle), 5000);
      await page.keyboard.up("x");
      await check(async () => JSON.stringify(await readPixel()) === JSON.stringify(idle), 5000);
      await page.screenshot({ path: path.join(out, `retro-${ext}.png`) });
      fs.unlinkSync(rom);
    }
  });
  await test("Sin tráfico del mundo ni datos de ROM a backend", async () => {
    if (reqs.some((r) => r.includes("couple_world")) || writes.length)
      throw Error("Old world touched");
    if (blocked.some((s) => s.startsWith("local non-GET") && s.includes("retro")))
      throw Error("ROM sent");
  });
  const summary = {
    results,
    errors,
    reqs,
    blocked,
    assets: appAssets.filter((p) => p.includes("/retro/")),
    writes,
  };
  fs.writeFileSync(path.join(out, "retro-results.json"), JSON.stringify(summary, null, 2));
  console.log(
    JSON.stringify({
      tests: results.length,
      passed: results.filter((r) => r.success).length,
      errors: errors.length,
      mockRequests: reqs.length,
      writes: writes.length,
    }),
  );
  await browser.close();
  fs.unlinkSync(gba);
  process.exit(results.every((r) => r.success) && !errors.length ? 0 : 1);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
