const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const fs = require("node:fs"),
  path = require("node:path");
const app = process.env.QA_APP_URL || "http://127.0.0.1:18904",
  backend = process.env.QA_BACKEND_URL || "http://127.0.0.1:18905";
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(app) || !/^http:\/\/127\.0\.0\.1:\d+$/.test(backend))
  throw Error("Synthetic loopback only");
const ids = [
  "11111111-1111-4111-8111-111111111111",
  "22222222-2222-4222-8222-222222222222",
  "33333333-3333-4333-8333-333333333333",
];
const couple = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
let game = null,
  results = [],
  errors = [],
  requests = [];
const seats = ids.slice(0, 2);
let delayedRead = null,
  delayedMove = null;
function delayGate(id) {
  let started, release;
  return {
    id,
    started: new Promise((r) => (started = r)),
    startedNow: () => started(),
    wait: new Promise((r) => (release = r)),
    release: () => release(),
  };
}
function auth(id) {
  const u = {
    id,
    email: "qa-" + id[0] + "@example.invalid",
    aud: "authenticated",
    role: "authenticated",
    app_metadata: { provider: "email" },
    user_metadata: { name: "QA " + id[0] },
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  };
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const access_token =
    [
      { alg: "HS256", typ: "JWT" },
      { sub: id, role: "authenticated", exp },
    ]
      .map((v) => Buffer.from(JSON.stringify(v)).toString("base64url"))
      .join(".") + ".synthetic";
  return {
    access_token,
    refresh_token: "synthetic",
    token_type: "bearer",
    expires_in: 3600,
    expires_at: exp,
    user: u,
  };
}
function outcome(b) {
  for (const [a, c, d] of [
    [0, 1, 2],
    [3, 4, 5],
    [6, 7, 8],
    [0, 3, 6],
    [1, 4, 7],
    [2, 5, 8],
    [0, 4, 8],
    [2, 4, 6],
  ])
    if (b[a] && b[a] === b[c] && b[a] === b[d]) return b[a];
  return b.every(Boolean) ? "draw" : null;
}
(async () => {
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true,
    args: ["--mute-audio", "--disable-background-networking"],
  });
  async function open(id) {
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: id === ids[0] ? 4 : 3,
      serviceWorkers: "block",
    });
    const session = auth(id);
    await ctx.addInitScript(
      ({ session, app }) => {
        if (location.origin === app)
          localStorage.setItem("sb-127-auth-token", JSON.stringify(session));
      },
      { session, app },
    );
    await ctx.route("**/*", async (route) => {
      const req = route.request(),
        u = new URL(req.url()),
        allowed = seats.includes(id);
      if (["blob:", "data:"].includes(u.protocol)) return route.continue();
      if (u.origin === app && ["GET", "HEAD"].includes(req.method())) return route.continue();
      if (u.origin !== backend) return route.abort();
      const headers = {
        "access-control-allow-origin": app,
        "access-control-allow-headers": "*",
        "access-control-allow-methods": "GET,POST,OPTIONS",
        "access-control-expose-headers": "content-range",
        "content-range": "0-0/0",
      };
      const reply = (json, status = 200) => route.fulfill({ status, headers, json });
      if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      if (u.pathname.endsWith("/auth/v1/user")) return reply(session.user);
      if (u.pathname.endsWith("/auth/v1/token")) return reply(session);
      if (u.pathname.includes("/rpc/")) {
        const fn = u.pathname.split("/").pop();
        if (!fn.startsWith("ne_duel_")) return reply(null);
        requests.push([id, fn]);
        if (!allowed) return reply({ message: "not allowed" }, 403);
        const args = req.postDataJSON() || {};
        if (fn === "ne_duel_start") {
          if (args._couple !== couple || args._partner !== seats.find((x) => x !== id))
            return reply({ message: "pair changed" }, 403);
          if (!game)
            game = {
              id: "synthetic-match:" + seats.join(":"),
              couple_id: couple,
              player_x: seats[0],
              player_o: seats[1],
              board: Array(9).fill(""),
              turn: "X",
              winner: null,
              revision: 0,
              round: 1,
              score_x: 0,
              score_o: 0,
              score_draw: 0,
            };
          return reply(game);
        }
        if (!game || args._id !== game.id || args._revision !== game.revision)
          return reply({ message: "changed" }, 409);
        if (fn === "ne_duel_move") {
          if (
            game.winner ||
            game.board[args._cell] !== "" ||
            id !== (game.turn === "X" ? game.player_x : game.player_o)
          )
            return reply({ message: "invalid" }, 403);
          game.board[args._cell] = game.turn;
          game.winner = outcome(game.board);
          game.turn = game.turn === "X" ? "O" : "X";
          game.revision++;
          if (game.winner) game["score_" + { X: "x", O: "o", draw: "draw" }[game.winner]]++;
          if (delayedMove?.id === id) {
            const gate = delayedMove;
            delayedMove = null;
            const snapshot = structuredClone(game);
            gate.startedNow();
            await gate.wait;
            return reply(snapshot).catch(() => {});
          }
          return reply(game);
        }
        if (fn === "ne_duel_reset" && game.winner) {
          game.board = Array(9).fill("");
          game.turn = "X";
          game.winner = null;
          game.round++;
          game.revision++;
          return reply(game);
        }
        return reply({ message: "invalid" }, 403);
      }
      const tab = u.pathname.split("/").pop();
      let data = [];
      if (tab === "profiles")
        data = ids
          .map((x) => ({
            id: x,
            name: "QA " + x[0],
            email: "qa-" + x[0] + "@example.invalid",
            anniversary_date: "2025-01-01",
          }))
          .filter((x) => !u.searchParams.has("id") || u.searchParams.get("id").includes(x.id));
      if (tab === "couple_members" && allowed)
        data = seats.map((user_id) => ({ user_id, couple_id: couple }));
      if (tab === "aurora_duels" && allowed && game) {
        if (
          (!u.searchParams.has("player_x") ||
            u.searchParams.get("player_x") === "eq." + game.player_x) &&
          (!u.searchParams.has("player_o") ||
            u.searchParams.get("player_o") === "eq." + game.player_o)
        )
          data = [game];
      }
      const single = (req.headers().accept || "").includes("vnd.pgrst.object");
      if (tab === "aurora_duels" && delayedRead?.id === id) {
        const gate = delayedRead;
        delayedRead = null;
        const snapshot = structuredClone(single ? (data[0] ?? null) : data);
        gate.startedNow();
        await gate.wait;
        return reply(snapshot).catch(() => {});
      }
      return reply(single ? (data[0] ?? null) : data);
    });
    const p = await ctx.newPage();
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(app + "/juegos");
    await p.getByRole("button", { name: /Duelo en línea/ }).click({ timeout: 60000 });
    return { p, ctx };
  }
  async function check(name, fn) {
    try {
      await fn();
      results.push({ name, ok: true });
    } catch (e) {
      results.push({ name, ok: false, error: e.message });
    }
    console.log(results.at(-1));
  }
  const a = await open(ids[0]),
    b = await open(ids[1]),
    c = await open(ids[2]);
  await check("A inicia; B recupera partida automáticamente", async () => {
    await a.p.getByRole("button", { name: "Empezar partida en pareja" }).click();
    await a.p.getByText("Tu turno", { exact: true }).waitFor();
    await b.p.getByText("Turno de tu pareja", { exact: true }).waitFor({ timeout: 15000 });
    if (!(await b.p.getByRole("button", { name: "Casilla 1: vacía" }).isDisabled()))
      throw Error("B juega fuera de turno");
  });
  await check("A/B turnos alternos, tablero sincroniza sin recrear ni recargar", async () => {
    const cell = (p, n) => p.getByRole("button", { name: `Casilla ${n}: vacía` });
    delayedRead = delayGate(ids[0]);
    const readGate = delayedRead;
    await a.p.getByRole("button", { name: "Actualizar" }).click();
    await readGate.started;
    await cell(a.p, 1).click();
    await a.p.getByRole("button", { name: "Casilla 1: X" }).waitFor();
    readGate.release();
    await a.p.waitForTimeout(300);
    if (!(await a.p.getByRole("button", { name: "Casilla 1: X" }).isVisible()))
      throw Error("late SELECT regressed board");
    await b.p.getByText("Tu turno", { exact: true }).waitFor({ timeout: 15000 });
    await cell(b.p, 4).click();
    await a.p.getByText("Tu turno", { exact: true }).waitFor({ timeout: 15000 });
    await cell(a.p, 2).click();
    await b.p.getByText("Tu turno", { exact: true }).waitFor({ timeout: 15000 });
    await cell(b.p, 5).click();
    await a.p.getByText("Tu turno", { exact: true }).waitFor({ timeout: 15000 });
    await cell(a.p, 3).click();
    await a.p.getByText("¡Ganaste!", { exact: true }).waitFor();
    await b.p.getByText("¡Tu pareja ganó!", { exact: true }).waitFor({ timeout: 15000 });
    if (game.score_x !== 1 || game.revision !== 5) throw Error("score/revision incorrectos");
  });
  await check("Tercero sin pareja no ve ni puede iniciar el duelo", async () => {
    await c.p.getByText("Vincula a tu pareja para compartir una partida privada.").waitFor();
    if (await c.p.getByRole("button", { name: /Casilla/ }).count())
      throw Error("tablero visible al tercero");
  });
  await check("Nueva ronda preserva puntuación, móvil 280 DPR4", async () => {
    await b.p.getByRole("button", { name: "Jugar otra ronda" }).click();
    await a.p.getByText("Ronda 2", { exact: true }).waitFor({ timeout: 15000 });
    await a.p.setViewportSize({ width: 280, height: 640 });
    const sizes = await a.p.evaluate(() => ({
      doc: document.documentElement.scrollWidth,
      w: innerWidth,
      dpr: devicePixelRatio,
    }));
    if (sizes.w !== 280 || sizes.dpr !== 4 || sizes.doc > sizes.w + 2) throw Error(JSON.stringify(sizes));
    if (game.score_x !== 1 || game.round !== 2) throw Error("score perdido");
  });
  await check(
    "Reemplazo en vivo y RPC atrasada: ni ex pareja ni nuevo vínculo heredan tablero",
    async () => {
      const former = game.id;
      delayedMove = delayGate(ids[0]);
      const moveGate = delayedMove;
      await a.p.getByRole("button", { name: "Casilla 1: vacía" }).click();
      await moveGate.started;
      seats[1] = ids[2];
      game = null;
      await b.p
        .getByText("Vincula a tu pareja para compartir una partida privada.")
        .waitFor({ timeout: 15000 });
      await a.p
        .getByRole("button", { name: "Empezar partida en pareja" })
        .waitFor({ timeout: 15000 });
      await c.p
        .getByRole("button", { name: "Empezar partida en pareja" })
        .waitFor({ timeout: 15000 });
      moveGate.release();
      await a.p.waitForTimeout(350);
      if (await a.p.getByRole("button", { name: /Casilla/ }).count())
        throw Error("former response restored private board");
      await a.p.getByRole("button", { name: "Empezar partida en pareja" }).click();
      await c.p.getByRole("button", { name: "Casilla 1: vacía" }).waitFor({ timeout: 15000 });
      if (
        game.id === former ||
        game.player_o !== ids[2] ||
        game.score_x !== 0 ||
        game.revision !== 0
      )
        throw Error("replacement game invalid");
    },
  );
  await browser.close();
  const out = process.env.QA_OUTPUT_DIR || __dirname;
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(
    path.join(out, "online-duel-results.json"),
    JSON.stringify({ results, errors, requests }, null, 2),
  );
  if (results.some((r) => !r.ok) || errors.length) process.exitCode = 1;
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
