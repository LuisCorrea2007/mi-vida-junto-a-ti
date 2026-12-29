const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const app = process.env.QA_APP_URL || "http://127.0.0.1:18907";
if (new URL(app).hostname !== "127.0.0.1") throw Error("Only local QA");
const backend = "http://127.0.0.1:18765";
const a = "11111111-1111-4111-8111-111111111111",
  b = "22222222-2222-4222-8222-222222222222",
  outsider = "33333333-3333-4333-8333-333333333333",
  cid = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  movie = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  rid = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const watchId = "11111111-1111-4111-8111-111111111112",
  ma = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa11",
  mb = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa22";
const watchRows = [
  {
    id: watchId,
    user_id: b,
    title: "Película sintética",
    kind: "pelicula",
    platform: "Synthetic platform – never contacted",
    watched: false,
    rating: null,
  },
];
const pinned = [];
let holdSelectedActor = null,
  selectedReached,
  selectedRelease;
let memberReads = 0;
const source = "https://films.example.com/silence.webm",
  sourceEn = "https://films.example.com/silence-en.webm";
const films = [
  {
    id: movie,
    user_id: a,
    title: "Película sintética",
    source_es: source,
    source_en: sourceEn,
    file_path: null,
    is_favorite: false,
    watched: false,
    created_at: "2026-12-28T12:00:00Z",
  },
];
const ids = [a, b, outsider];
const profiles = ids.map((id, i) => ({
  id,
  name: "Persona QA " + i,
  email: `qa${i}@example.invalid`,
  avatar_url: null,
  anniversary_date: null,
  location: null,
}));
let room = null,
  revoked = false;
const storageDeletes = [],
  storageUploads = [];
const writes = [],
  mediaLoads = [],
  pageErrors = [];
const auth = (id) => {
  const user = {
    id,
    email: profiles.find((x) => x.id === id).email,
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
    args: ["--mute-audio", "--disable-background-networking", "--disable-features=MediaRouter"],
  });
  try {
    // Create a fresh silent original canvas video entirely inside isolated browser.
    const generator = await browser.newContext();
    const gen = await generator.newPage();
    const raw = await gen.evaluate(async () => {
      const canvas = document.createElement("canvas");
      canvas.width = 128;
      canvas.height = 72;
      const ctx = canvas.getContext("2d");
      const stream = canvas.captureStream(10);
      const recorder = new MediaRecorder(stream, { mimeType: "video/webm;codecs=vp8" });
      const chunks = [];
      const finished = new Promise((resolve) => (recorder.onstop = resolve));
      recorder.ondataavailable = (e) => chunks.push(e.data);
      recorder.start();
      for (let i = 0; i < 120; i++) {
        ctx.fillStyle = i % 2 ? "#6d658c" : "#394c69";
        ctx.fillRect(0, 0, 128, 72);
        ctx.fillStyle = "#fff";
        ctx.fillRect(i, 20, 10, 10);
        await new Promise((r) => setTimeout(r, 100));
      }
      recorder.stop();
      await finished;
      stream.getTracks().forEach((t) => t.stop());
      return Array.from(
        new Uint8Array(await new Blob(chunks, { type: "video/webm" }).arrayBuffer()),
      );
    });
    await generator.close();
    const silent = Buffer.from(raw);
    assert(silent.length > 100);
    async function create(id, width = 390, dpr = 3) {
      const ctx = await browser.newContext({
        viewport: { width, height: 844 },
        deviceScaleFactor: dpr,
        hasTouch: true,
        isMobile: true,
        serviceWorkers: "block",
      });
      const session = auth(id);
      await ctx.route("**/*", async (route) => {
        const req = route.request(),
          u = new URL(req.url()),
          method = req.method();
        if (u.origin === app)
          return method === "GET" || method === "HEAD"
            ? route.continue()
            : route.fulfill({ status: 200, json: { sent: 0 } });
        if (u.href === source || u.href === sourceEn) {
          assert.equal(
            req.headers().authorization,
            undefined,
            "Do not send backend bearer to external media",
          );
          mediaLoads.push({ id, url: u.href });
          return route.fulfill({
            status: 200,
            contentType: "video/webm",
            body: silent,
            headers: { "accept-ranges": "bytes" },
          });
        }
        if (u.origin !== backend) return route.abort();
        const headers = {
          "access-control-allow-origin": app,
          "access-control-allow-headers": "*",
          "access-control-allow-methods": "GET,POST,PATCH,DELETE,OPTIONS",
          "access-control-expose-headers": "content-range",
          "content-range": "0-0/0",
        };
        const send = (json, status = 200) => route.fulfill({ status, headers, json });
        if (method === "OPTIONS") return route.fulfill({ status: 204, headers });
        if (u.pathname === "/auth/v1/token") return send(session);
        if (u.pathname === "/auth/v1/user") return send(session.user);
        if (u.pathname === "/auth/v1/logout") return route.fulfill({ status: 204, headers });
        if (u.pathname.startsWith("/storage/v1/object/")) {
          if (method === "POST")
            pinned.push(req.headers().authorization === `Bearer ${session.access_token}`);
          if (method === "DELETE") {
            storageDeletes.push(req.postDataJSON());
            return send([]);
          }
          if (method === "POST") {
            storageUploads.push(u.pathname);
            return send({ error: "Upload failure", message: "Upload failure" }, 409);
          }
        }
        if (u.pathname.startsWith("/storage/v1/object/") && method === "POST")
          pinned.push(req.headers().authorization === `Bearer ${session.access_token}`);
        const pair = id !== outsider && !revoked,
          table = u.pathname.split("/").at(-1),
          one = (req.headers().accept || "").includes("vnd.pgrst.object");
        if (
          [
            "couple_members",
            "cinema_movies",
            "watchlist",
            "aurora_cinema_rooms",
            "ne_cinema_start",
            "ne_cinema_change",
          ].includes(table) &&
          (u.searchParams.get("select") === "id,user_id,couple_id" ||
            [
              "cinema_movies",
              "watchlist",
              "aurora_cinema_rooms",
              "ne_cinema_start",
              "ne_cinema_change",
            ].includes(table))
        )
          pinned.push(req.headers().authorization === `Bearer ${session.access_token}`);
        if (u.pathname.includes("/rpc/")) {
          if (table === "ne_cinema_start") {
            const p = req.postDataJSON();
            writes.push({ id, table, p });
            if (!pair) return send({ code: "42501", message: "denied" }, 403);
            room ??= {
              id: rid,
              couple_id: cid,
              member_a: a,
              member_b: b,
              movie_id: movie,
              revision: 0,
              position: 0,
              playing: false,
              language: "es",
              updated_at: new Date().toISOString(),
              actor_id: id,
            };
            return send(room);
          }
          if (table === "ne_cinema_change") {
            const p = req.postDataJSON();
            writes.push({ id, table, p });
            if (!pair) return send({ code: "42501", message: "denied" }, 403);
            if (p._revision !== room.revision)
              return send({ code: "40001", message: "stale" }, 409);
            room = {
              ...room,
              revision: room.revision + 1,
              position: p._position,
              playing: p._action === "play" ? true : p._action === "pause" ? false : room.playing,
              language: p._language,
              updated_at: new Date().toISOString(),
              actor_id: id,
            };
            return send(room);
          }
          return send(null);
        }
        let data = [];
        if (table === "profiles")
          data = u.searchParams.has("id")
            ? profiles.filter((x) => u.searchParams.get("id").includes(x.id))
            : profiles;
        if (table === "couple_members" && u.searchParams.get("select") === "id,user_id,couple_id")
          memberReads++;
        if (table === "couple_members")
          data = pair
            ? [
                { id: ma, couple_id: cid, user_id: a },
                { id: mb, couple_id: cid, user_id: b },
              ]
            : [];
        if (table === "couples" && pair) data = [{ id: cid, code: "synthetic", created_by: a }];
        if (table === "watchlist")
          data = watchRows.filter(
            (x) =>
              (x.user_id === id || pair) &&
              (!u.searchParams.has("id") || u.searchParams.get("id").includes(x.id)),
          );
        if (table === "cinema_movies") {
          if (
            method === "GET" &&
            holdSelectedActor === id &&
            u.searchParams.get("select") === "*" &&
            u.searchParams.get("id")?.includes(movie)
          ) {
            holdSelectedActor = null;
            selectedReached();
            await new Promise((resolve) => {
              selectedRelease = resolve;
            });
            // Request may already have been aborted by the bounded timeout.
            try {
              return await send(films.find((f) => f.id === movie) || null);
            } catch {
              return;
            }
          }
          data = films.filter((x) => x.user_id === id || pair);
          if (method === "POST") {
            let p = req.postDataJSON();
            if (p.user_id !== id) return send({ message: "denied" }, 403);
            p = {
              ...p,
              id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
              watched: false,
              is_favorite: false,
              created_at: new Date().toISOString(),
            };
            films.push(p);
            writes.push({ id, table, p });
            return send(null);
          }
          if (method === "DELETE") {
            const idx = films.findIndex(
              (x) => u.searchParams.get("id")?.includes(x.id) && x.user_id === id,
            );
            const removed = idx < 0 ? null : films.splice(idx, 1)[0];
            return send(removed ? { id: removed.id } : null);
          }
          if (method === "PATCH") {
            let p = req.postDataJSON();
            const target = films.find(
              (x) => u.searchParams.get("id")?.includes(x.id) && x.user_id === id,
            );
            if (target) Object.assign(target, p);
            return send(target ? { id: target.id } : null);
          }
          if (u.searchParams.has("id"))
            data = data.filter((x) => u.searchParams.get("id").includes(x.id));
        }
        if (table === "aurora_cinema_rooms" && pair && room) data = [room];
        if (u.searchParams.has("limit")) data = data.slice(0, Number(u.searchParams.get("limit")));
        if (req.headers().prefer?.includes("count=exact"))
          headers["content-range"] = `0-${Math.max(0, data.length - 1)}/${data.length}`;
        if (method === "HEAD") return route.fulfill({ status: 200, headers, body: "" });
        return send(one ? data[0] || null : data);
      });
      const page = await ctx.newPage();
      page.on("pageerror", (e) => pageErrors.push({ id, message: e.message }));
      await page.goto(app + "/auth", { waitUntil: "domcontentloaded", timeout: 120000 });
      await page.locator("#li-email").fill(session.user.email);
      await page.locator("#li-pass").fill("Synthetic1234!");
      await page
        .locator("form")
        .filter({ has: page.locator("#li-email") })
        .locator("button[type=submit]")
        .click();
      await page.waitForURL("**/panel", { timeout: 60000 });
      await page.goto(app + "/cine", { waitUntil: "domcontentloaded", timeout: 120000 });
      await page
        .getByRole("heading", { name: "Cine juntos", exact: true })
        .waitFor({ timeout: 60000 });
      return { ctx, page };
    }
    const A = await create(a, 280, 4),
      B = await create(b, 390, 3);
    await A.page.getByText("Película sintética").waitFor();
    await B.page.getByText("Película sintética").waitFor();
    assert.equal(
      await A.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      true,
      "280px viewport overflow",
    );
    assert.equal(await A.page.evaluate(() => devicePixelRatio), 4);
    await A.page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
    await A.page.waitForTimeout(400);
    assert.equal(
      await A.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      true,
      "200% text overflow",
    );
    await A.page.evaluate(() => (document.documentElement.style.fontSize = ""));
    console.log("PASS narrow 280 DPR4 and 200% text");
    await A.page.goto(app + "/pelis");
    const idea = A.page.locator("li").filter({ hasText: "Película sintética" });
    await idea.getByRole("link", { name: "Buscar en Cine" }).click();
    await A.page.waitForURL("**/cine?watch=" + watchId);
    const ideaPanel = A.page.getByRole("region", { name: "Idea de la lista" });
    await ideaPanel.getByRole("button", { name: "Abrir este video" }).waitFor();
    assert.equal(mediaLoads.length, 0);
    assert.equal(writes.length, 0);
    assert.equal(await A.page.locator("video").count(), 0);
    const dupe = { ...films[0], id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbc", user_id: b };
    films.push(dupe);
    await A.page.reload();
    await A.page.waitForFunction(
      () => document.querySelectorAll('section[aria-label="Idea de la lista"] li').length === 2,
    );
    assert.equal(
      await A.page.locator("video").count(),
      0,
      "duplicate candidate requires a deliberate choice",
    );
    films.pop();
    await A.page.goto(app + "/cine");
    await A.page.getByText("Película sintética").waitFor();
    console.log(
      "PASS watch idea UUID-only navigation, deliberate compatible candidates and no fetch/write",
    );

    await A.page.getByRole("button", { name: "Ver juntos" }).click();
    await B.page.getByRole("button", { name: "Ver juntos" }).click();
    await A.page.getByRole("button", { name: "Abrir sala compartida" }).click();
    await A.page.getByRole("button", { name: "Cargar video" }).waitFor();
    await B.page.getByRole("button", { name: "Cargar video" }).waitFor({ timeout: 12000 });
    assert.equal(mediaLoads.length, 0, "no source fetch prior to consent");
    await A.page.getByRole("button", { name: "Cargar video" }).click();
    await B.page.getByRole("button", { name: "Cargar video" }).click();
    await A.page.getByRole("button", { name: "Reproducir juntos" }).waitFor();
    await B.page.getByRole("button", { name: "Reproducir juntos" }).waitFor();
    await A.page.getByRole("button", { name: "Reproducir juntos" }).click();
    await A.page.waitForFunction(() => !document.querySelector("video")?.paused);
    await B.page.waitForFunction(
      () => !document.querySelector("video")?.paused,
      {},
      { timeout: 12000 },
    );
    assert.equal(room.playing, true);
    await B.page.getByRole("button", { name: "Pausar juntos" }).click();
    await A.page.waitForFunction(
      () => document.querySelector("video")?.paused === true,
      {},
      { timeout: 12000 },
    );
    assert.equal(room.playing, false);
    console.log("PASS silent real media, two independent peers: play and pause synchronized");
    const commandsBeforeLocal = writes.length;
    await A.page.getByRole("button", { name: "Silenciar audio local" }).click();
    assert.equal(await A.page.locator("video").evaluate((v) => v.muted), true);
    assert.equal(await B.page.locator("video").evaluate((v) => v.muted), false);
    await A.page.getByRole("button", { name: "Sincronizar aquí" }).click();
    assert.equal(
      writes.length,
      commandsBeforeLocal,
      "local synchronization must not send shared command",
    );
    await A.page.evaluate(() => {
      window.__oldCinemaVideo = document.querySelector("video");
    });
    await A.ctx.setOffline(true);
    await A.page.locator("video").waitFor({ state: "detached" });
    assert.equal(
      await A.page.evaluate(
        () =>
          window.__oldCinemaVideo.paused && window.__oldCinemaVideo.getAttribute("src") === null,
      ),
      true,
      "detached video must pause and release source",
    );
    await A.ctx.setOffline(false);
    await A.page.getByRole("button", { name: "Cargar video" }).waitFor({ timeout: 20000 });
    const beforeReload = mediaLoads.length;
    await A.page.waitForTimeout(400);
    assert.equal(mediaLoads.length, beforeReload, "reconnect must not fetch media automatically");
    await A.page.getByRole("button", { name: "Cargar video" }).click();
    await A.page.locator("video").waitFor();
    console.log(
      "PASS local mute/sync, offline unload, same-scope reconnect and explicit source reload",
    );
    const beforeMemberReads = memberReads;
    await A.page.evaluate(() => {
      window.__staleCinemaVideo = document.querySelector("video");
    });
    const selectedBlocked = new Promise((resolve) => {
      selectedReached = resolve;
    });
    holdSelectedActor = a;
    await Promise.race([
      selectedBlocked,
      new Promise((_, reject) =>
        setTimeout(() => reject(Error("Selected film barrier timeout")), 12000),
      ),
    ]);
    try {
      await A.page.locator("video").waitFor({ state: "detached", timeout: 12500 });
      assert.equal(
        await A.page.evaluate(
          () =>
            window.__staleCinemaVideo.paused &&
            window.__staleCinemaVideo.getAttribute("src") === null,
        ),
        true,
      );
      assert(
        memberReads > beforeMemberReads,
        "Membership kept verifying while selected film read stalled",
      );
    } finally {
      selectedRelease();
    }
    await A.page.getByRole("button", { name: "Cargar video" }).waitFor({ timeout: 20000 });
    await A.page.getByRole("button", { name: "Cargar video" }).click();
    await A.page.locator("video").waitFor();
    console.log(
      "PASS independent selected-film timeout/lease disables direct playback while membership remains healthy",
    );
    await A.page.getByLabel("Idioma de la película").selectOption("en");
    await B.page.getByRole("button", { name: "Cargar video" }).waitFor({ timeout: 12000 });
    assert.equal(room.language, "en");
    assert(!mediaLoads.some((x) => x.url === sourceEn), "new source requires consent");
    await B.page.getByRole("button", { name: "Cargar video" }).click();
    await A.page.getByRole("button", { name: "Cargar video" }).click();
    // The authenticated RPC verifies scope asynchronously. Wait for the real
    // intercepted B command and accepted revision; currentTime>=0 is not a
    // synchronization barrier. First reset to zero so forward movement is
    // observable on the twelve-second generated fixture.
    const seekFromB=async(name)=>{
      const revision=room.revision,before=writes.length;
      await B.page.getByRole("button",{name}).click();
      for(let i=0;i<200&&room.revision===revision;i++)await new Promise(r=>setTimeout(r,50));
      const command=writes.slice(before).find(x=>x.id===b&&x.table==="ne_cinema_change"&&x.p._action==="seek");
      assert(command,"Authenticated peer seek reached intercepted RPC");
      assert.equal(command.p._revision,revision);
      assert.equal(room.revision,revision+1,"Shared seek was accepted exactly once");
      assert.equal(room.actor_id,b);
      return command.p._position;
    };
    const resetPosition=await seekFromB("Retroceder 10 segundos");
    assert.equal(resetPosition,0);
    await A.page.waitForFunction(()=>{const v=document.querySelector("video");return v&&v.currentTime<0.75;},{},{timeout:12000});
    await B.page.waitForFunction(()=>{const v=document.querySelector("video");return v&&v.currentTime<0.75;},{},{timeout:12000});
    const advanced=await seekFromB("Adelantar 10 segundos");
    assert(advanced>0.5&&advanced<=10.75,"Forward seek requested a positive bounded position");
    await A.page.waitForFunction(target=>{const v=document.querySelector("video");return v&&Math.abs(v.currentTime-target)<0.85;},advanced,{timeout:12000});
    console.log("PASS language coordination and explicit seek");
    await B.page.evaluate(() => {
      window.__deletedCinemaVideo = document.querySelector("video");
    });
    const removedFilm = films.shift();
    await B.page.locator("video").waitFor({ state: "detached", timeout: 12000 });
    await B.page.getByText("La película ya no está disponible.").waitFor();
    assert.equal(
      await B.page.evaluate(
        () =>
          window.__deletedCinemaVideo.paused &&
          window.__deletedCinemaVideo.getAttribute("src") === null,
      ),
      true,
    );
    films.unshift(removedFilm);
    await B.page.getByRole("button", { name: "Cargar video" }).waitFor({ timeout: 20000 });
    await B.page.getByRole("button", { name: "Cargar video" }).click();
    await B.page.locator("video").waitFor();
    console.log("PASS movie deletion shuts down direct playback independently of membership");
    const O = await create(outsider);
    await O.page.getByText("Aún no han añadido su primera película.").waitFor();
    assert.equal(await O.page.getByRole("button", { name: "Ver juntos" }).count(), 0);
    await O.page.goto(app + "/cine?watch=" + watchId);
    await O.page.getByText("La idea no está disponible en este espacio.").waitFor();
    assert.equal(await O.page.getByRole("button", { name: "Abrir este video" }).count(), 0);
    console.log("PASS outsider cannot discover library, idea or room");
    revoked = true;
    await B.page
      .getByText("Puedes ver tus videos individualmente.", { exact: false })
      .waitFor({ timeout: 15000 });
    assert.equal(await B.page.locator("video").count(), 0);
    console.log("PASS revocation unloads the partner video");
    await A.page
      .getByText("Puedes ver tus videos individualmente.", { exact: false })
      .waitFor({ timeout: 15000 });
    await A.page.getByRole("button", { name: "Añadir película" }).click();
    await A.page.getByLabel("Título", { exact: true }).fill("Video propio QA");
    await A.page.getByLabel("Video en español").fill("https://films.example.com/added.webm");
    const submit = A.page.getByRole("button", { name: "Guardar película" });
    assert.equal(await submit.isDisabled(), true);
    await A.page
      .getByRole("checkbox", { name: "Confirmo que tengo derecho", exact: false })
      .check();
    await submit.click();
    await A.page.getByRole("heading", { name: "Video propio QA" }).waitFor();
    const card = A.page.locator("article").filter({ hasText: "Video propio QA" });
    await card.getByRole("button", { name: "Marcar favorita" }).click();
    await card.getByRole("button", { name: "Quitar favorita" }).waitFor();
    await card.getByRole("button", { name: "Marcar vista" }).click();
    await card.getByText("Vista · Español", { exact: true }).waitFor();
    assert.equal(
      mediaLoads.some((x) => x.url.includes("added")),
      false,
    );
    console.log(
      "PASS consent gate, owner library addition, favorites and watched; no source fetch",
    );
    // Two historical rows can refer to the same private object. Deleting one
    // must not remove the object used by the surviving row.
    const duplicatePath = a + "/fefefefe-fefe-4efe-8efe-fefefefefefe.webm";
    for (const [id, title] of [
      ["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1", "Referencia histórica A"],
      ["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2", "Referencia histórica B"],
    ])
      films.push({
        id,
        user_id: a,
        title,
        source_es: null,
        source_en: null,
        file_path: duplicatePath,
        is_favorite: false,
        watched: false,
        created_at: new Date().toISOString(),
      });
    await A.page.reload({ waitUntil: "domcontentloaded", timeout: 120000 });
    const duplicate = A.page.locator("article").filter({ hasText: "Referencia histórica A" });
    await duplicate.getByRole("button", { name: "Eliminar película" }).click();
    await duplicate.getByRole("button", { name: "Eliminar", exact: true }).click();
    await duplicate.waitFor({ state: "detached" });
    await A.page.getByRole("heading", { name: "Referencia histórica B" }).waitFor();
    assert.equal(storageDeletes.length, 0, "file still referenced by historical entry was deleted");
    // Upload failure must never blindly compensate by deleting its path:
    // a duplicate/collision or interrupted upload response is ambiguous.
    await A.page.getByRole("button", { name: "Añadir película" }).click();
    await A.page.getByLabel("Título", { exact: true }).fill("Carga fallida");
    await A.page.locator("input[type=file]").setInputFiles({
      name: "silent-original.webm",
      mimeType: "video/webm",
      buffer: silent,
    });
    await A.page
      .getByRole("checkbox", { name: "Confirmo que tengo derecho", exact: false })
      .check();
    await A.page.getByRole("button", { name: "Guardar película" }).click();
    await A.page.getByRole("button", { name: "Guardar película" }).waitFor();
    await A.page
      .getByText("Si el archivo llegó a subirse, se conserva privado para revisión.", {
        exact: false,
      })
      .waitFor();
    assert.equal(storageUploads.length, 1, "upload failure branch was not exercised");
    assert.equal(storageDeletes.length, 0, "failed upload attempted a destructive cleanup");
    console.log(
      "PASS historical duplicate survives entry deletion; failed upload retains private objects",
    );
    assert.equal(pageErrors.length, 0, JSON.stringify(pageErrors));
    assert(
      pinned.length > 0 && pinned.every(Boolean),
      "Cinema protected metadata and RPC use actor-pinned Authorization",
    );
    assert.equal(writes.filter((x) => x.table === "ne_cinema_start").length, 1);
    console.log(
      JSON.stringify({
        pass: true,
        mediaLoads: mediaLoads.length,
        commands: writes.filter((x) => x.table === "ne_cinema_change").length,
        pageErrors: pageErrors.length,
      }),
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
