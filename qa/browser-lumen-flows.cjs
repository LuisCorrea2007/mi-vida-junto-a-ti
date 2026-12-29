const {mockHistory,sampleMessages}=require("./aurora-chat/mock-history.cjs");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const fs = require("fs");
const path = require("path");
const out = process.env.QA_OUTPUT_DIR || __dirname;
fs.mkdirSync(out, { recursive: true });
const app = process.env.QA_APP_URL || "http://127.0.0.1:18764";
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
const img1 = {
  id: uid(800),
  user_id: user.id,
  file_path: "qa-1.jpg",
  caption: "Recuerdo alfa",
  is_favorite: false,
  album_id: null,
  created_at: "2026-12-25T19:00:00Z",
};
const img2 = {
  id: uid(801),
  user_id: partner,
  file_path: "qa-2.jpg",
  caption: "Recuerdo beta",
  is_favorite: false,
  album_id: null,
  created_at: "2026-12-26T19:00:00Z",
};
records.set("photos", [img1, img2]);
records.set(
  "private_messages",
  Array.from({ length: 120 }, (_, i) => ({
    id: uid(i + 1),
    user_id: i % 2 === 0 ? user.id : partner,
    content: "Mensaje QA " + (i + 1),
    reply_to: null,
    read_at: "2026-12-01T03:00:00Z",
    created_at: new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString(),
  })),
);
records.set("couple_tasks", [
  {
    id: uid(900),
    user_id: user.id,
    title: "Pendiente sintético",
    category: "casa",
    assigned_to: user.id,
    is_done: false,
    due_date: null,
    done_by: null,
    done_at: null,
    created_at: "2026-12-25T19:00:00Z",
  },
]);
records.set("events", [
  {
    id: uid(910),
    user_id: partner,
    title: "Plan sintético",
    date: "2027-01-02",
    time: "17:00:00",
    category: "romantica",
    description: "QA",
    location: "Lugar de prueba",
    countdown_enabled: true,
  },
]);

records.set(
  "notifications",
  Array.from({ length: 36 }, (_, i) => ({
    id: uid(1000 + i),
    user_id: user.id,
    title: "Aviso QA " + (i + 1),
    message: "Ficticio",
    link: "/galeria",
    is_read: false,
    created_at: new Date(Date.UTC(2026, 11, 27, 0, i)).toISOString(),
    type: "qa",
  })),
);
records.set("trivia_questions", [
  {
    id: uid(1100),
    user_id: partner,
    question: "QA pregunta de pareja",
    answer: "Azul",
    guess: null,
    correct: null,
    created_at: "2026-12-27T00:00:00Z",
  },
  {
    id: uid(1101),
    user_id: user.id,
    question: "QA mi pregunta",
    answer: "Lila",
    guess: "Lila",
    correct: null,
    created_at: "2026-12-27T01:00:00Z",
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
    viewport: { width: 1366, height: 900 },
    serviceWorkers: "block",
    permissions: [],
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
      return route.fulfill({status: 200, headers, json: b && (b.user_id === user.id || Date.parse(b.unlock_at) <= Date.now()) ? b.dedication : null});
    }

    if(u.pathname.endsWith("/rpc/ne_chat_history_v1")) return route.fulfill({status:200,headers,json:mockHistory(records.get("private_messages")||[],req.postDataJSON())});
    if (u.pathname.includes("/rpc/")) return route.fulfill({ status: 200, headers, json: null });
    const tab = u.pathname.split("/").pop();
    if (tab === "dedicated_books" && req.method() === "GET" && /(?:^|,)dedication(?:,|$)|\*/.test(u.searchParams.get("select") || "*")) {
      blockedBookSelects++;
      return route.fulfill({status: 403, headers, json: {message:"QA columna privada",code:"42501"}});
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
        records.set(tab, [...data, ...next]);
        data = next;
      } else if (req.method() === "PATCH") {
        writes.push("PATCH " + tab);
        let body = req.postDataJSON();
        let updated = data.filter(matches).map((v) => ({ ...v, ...body }));
        records.set(
          tab,
          data.map((v) => (matches(v) ? { ...v, ...body } : v)),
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
        if (tab === "dedicated_books") data = data.map(({dedication, ...metadata}) => metadata);
        if (tab === "dedicated_book_chapters") data = data.filter(c => {
          const b = (records.get("dedicated_books") || []).find(b => b.id === c.book_id);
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
  page.setDefaultTimeout(10000);
  page.on("pageerror", (e) =>
    errors.push({ url: page.url().replace(app, ""), message: e.message.slice(0, 300) }),
  );
  async function test(name, fn) {
    if (process.env.QA_FOCUS && name !== "Login sintético" && !name.includes(process.env.QA_FOCUS)) return;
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
  });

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
  await test("Buscador de secciones: inmediato, sin consulta de contenido y navegación segura", async () => {
    await goto("panel");
    await page.getByRole("button", { name: "Buscar en todo" }).click();
    await page.getByRole("button", { name: "Secciones", exact: true }).click();
    const field = page.getByRole("textbox", { name: "Buscar en Nuestro Espacio" });
    await field.fill("cine juntos");
    await page.getByRole("button", { name: /Cine juntos/i }).click();
    await page.waitForURL("**/cine");
    await page.getByRole("heading", { name: /Cine juntos/i }).first().waitFor();
    await goto("mundo");
    await page.waitForURL("**/juntos");
    if (await page.getByText(/Sala de juegos retro/i).count()) throw new Error("retired Retro still in navigation");
  });
  await test("Buscador de contenido: fallo parcial no esconde resultado", async () => {
    await goto("panel");
    await page.getByRole("button", { name: "Buscar en todo" }).click();
    failSearch = true;
    await page
      .getByRole("textbox", { name: "Buscar en Nuestro Espacio" })
      .fill("Pendiente sintético");
    await page.getByText(/Algunas secciones/).waitFor();
    await page.getByRole("button", { name: /Pendiente sintético/ }).click();
    await page.waitForURL("**/tareas#*");
    await page.getByText("Pendiente sintético", { exact: true }).waitFor();
    failSearch = false;
  });
  await test("Notificaciones: contador exacto, carga adicional y confirmar lectura", async () => {
    await goto("panel");
    const bell = page.getByRole("button", { name: "Notificaciones, 36 sin leer" });
    await bell.waitFor();
    await bell.click();
    await page.getByRole("button", { name: "Sin leer", exact: true }).click();
    await page.getByRole("button", { name: "Cargar más avisos" }).click();
    await page.getByText("Aviso QA 1", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Marcar todas", exact: true }).click();
    await page.getByText("No tienes avisos sin leer.").waitFor();
    if (records.get("notifications").filter((n) => !n.is_read).length)
      throw Error("Unread rows remain");
  });
  await test("Pelis: añadir, corregir título, buscar, marcar y valorar", async () => {
    await goto("pelis");
    await page.getByRole("textbox", { name: "Título", exact: true }).fill("QA película");
    await page.getByRole("button", { name: "Agregar", exact: true }).click();
    await assertRecord("watchlist", (r) => r.title === "QA película");
    await page.getByRole("button", { name: "Editar título" }).click();
    await page.getByRole("textbox", { name: "Título", exact: true }).fill("QA película corregida");
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await page.getByText("QA película corregida", { exact: true }).waitFor();
    if (records.get("watchlist").length !== 1) throw Error("Duplicate movie");
    await page.getByRole("textbox", { name: "Buscar película o serie" }).fill("corregida");
    await page.getByRole("button", { name: "La vimos" }).click();
    await page.getByRole("button", { name: /Vistas/ }).click();
    await page.getByRole("button", { name: "5 estrellas" }).click();
    await assertRecord("watchlist", (r) => r.watched && r.rating === 5);
  });
  await test("Recetas: lista ingredientes, editar y contar cocinadas", async () => {
    await goto("recetas");
    await page.getByRole("button", { name: "Nueva receta" }).click();
    await page.getByRole("textbox", { name: "Nombre del plato" }).fill("QA ensalada");
    await page.getByRole("textbox", { name: "Ingredientes" }).fill("Tomate\nLechuga");
    await page.getByRole("button", { name: "Guardar receta" }).click();
    await page.getByText("QA ensalada", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Ver receta" }).click();
    await page.getByRole("button", { name: "Tomate", exact: true }).click();
    await page.getByText("Ingredientes · 1/2").waitFor();
    await page.getByRole("button", { name: "Editar receta" }).click();
    await page.getByRole("textbox", { name: "Nombre del plato" }).fill("QA ensalada corregida");
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await page.getByText("QA ensalada corregida", { exact: true }).waitFor();
    await page.getByRole("button", { name: "La cocinamos" }).click();
    await assertRecord(
      "recipes",
      (r) => r.title === "QA ensalada corregida" && r.cooked_count === 1,
    );
  });
  await test("Metas: editar sin duplicar y registrar aporte", async () => {
    await goto("metas");
    await page.getByRole("button", { name: "Nueva meta" }).click();
    await page.getByLabel("¿Qué quieren lograr?").fill("QA objetivo");
    await page.getByLabel("Cuánto cuesta").fill("50");
    await page.getByRole("button", { name: "Guardar meta" }).click();
    await page.getByText("QA objetivo", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Editar meta" }).click();
    await page.getByLabel("¿Qué quieren lograr?").fill("QA objetivo revisado");
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await page.getByText("QA objetivo revisado", { exact: true }).waitFor();
    await page.getByPlaceholder("Monto", { exact: true }).fill("10");
    await page.getByRole("button", { name: "Guardar", exact: true }).click();
    await assertRecord("goal_contributions", (r) => r.amount === 10);
    if (records.get("couple_goals").length !== 1) throw Error("Duplicated goal");
  });
  await test("Trivia: respuesta y calificación verificadas", async () => {
    await goto("trivia");
    await page.getByRole("button", { name: "Por responder", exact: true }).click();
    await page.getByPlaceholder("¿Qué crees que respondió?").fill("Azul");
    await page.getByRole("button", { name: "Revelar" }).click();
    await assertRecord("trivia_questions", (r) => r.id === uid(1100) && r.guess === "Azul");
    await page.getByRole("button", { name: "Acertó", exact: true }).click();
    await assertRecord("trivia_questions", (r) => r.id === uid(1101) && r.correct === true);
  });
  await test("Cartas: crear carta privada sintética", async () => {
    await goto("cartas");
    await page.getByRole("textbox", { name: "Título", exact: true }).fill("Carta QA");
    await page.getByRole("textbox", { name: "Carta", exact: true }).fill("Contenido ficticio");
    await page.getByRole("button", { name: "Cerrar el sobre y enviar" }).click();
    await assertRecord("love_letters", (r) => r.title === "Carta QA");
  });
  await test("Cumplidos: guardar y buscar", async () => {
    await goto("cumplidos");
    await page.getByPlaceholder("Escribe algo bonito para tu pareja…").fill("Cumplido QA");
    await page.locator("button[type=submit]").first().click();
    await assertRecord("compliments", (r) => r.text === "Cumplido QA");
  });
  await test("Sorpresas: crear sello con fecha", async () => {
    await goto("sorpresas");
    await page.getByRole("button", { name: "Nueva sorpresa" }).click();
    await page.getByPlaceholder("Título (ej. Para nuestro aniversario)").fill("Sorpresa QA");
    await page.getByPlaceholder("Escribe el mensaje que verá ese día…").fill("Ficticio");
    await page.locator("input[type=date]").fill("2027-01-02");
    await page.getByRole("button", { name: "Guardar sorpresa" }).click();
    await assertRecord("surprises", (r) => r.title === "Sorpresa QA");
  });
  await test("Lugar: añadir lugar sin geolocalización", async () => {
    await goto("lugares");
    await page.getByPlaceholder("Nombre del lugar").fill("Lugar QA");
    await page.getByPlaceholder("Ciudad o zona (opcional)").fill("Ciudad ficticia");
    await page.locator("button[type=submit]").first().click();
    await assertRecord("places", (r) => r.name === "Lugar QA");
  });
  await test("Deseos: añadir deseo por diálogo", async () => {
    await goto("deseos");
    await page.getByRole("button", { name: "Nuevo deseo" }).click();
    await page.getByLabel("¿Qué queremos?").fill("Deseo QA");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /Guardar|Añadir/ })
      .click();
    await assertRecord("wishes", (r) => r.title === "Deseo QA");
  });
  await test("Diario: añadir momento con fecha", async () => {
    await goto("diario");
    await page.getByRole("button", { name: "Añadir momento" }).click();
    await page.getByLabel("¿Qué pasó?").fill("Momento QA");
    await page.getByRole("dialog").getByRole("button", { name: "Guardar", exact: true }).click();
    await assertRecord("milestones", (r) => r.title === "Momento QA");
  });
  await test("Cupones: crear cupón con límite", async () => {
    await goto("cupones");
    await page.getByRole("button", { name: "Crear cupón" }).click();
    await page.getByLabel("¿Qué regala el cupón?").fill("Cupón QA");
    await page.getByLabel("Veces que se puede usar").fill("3");
    await page.getByRole("button", { name: "Regalar cupón" }).click();
    await assertRecord("coupons", (r) => r.title === "Cupón QA" && r.uses_total === 3);
  });
  await test("Libro seguro: portada bloqueada visible y dedicatoria solicitada solo al abrir", async () => {
    const openId=uid(3301), lockedId=uid(3302);
    records.set("dedicated_books", [
      {id:openId,user_id:partner,title:"Libro abierto QA",subtitle:"Portada abierta",dedication:"Dedicatoria privada QA",author:"QA",cover_color:"rose",unlock_at:"2020-01-01T00:00:00Z",created_at:"2020-01-01T00:00:00Z",is_test:false},
      {id:lockedId,user_id:partner,title:"Libro cerrado QA",subtitle:"Portada visible",dedication:"Secreto antes de fecha QA",author:"QA",cover_color:"rose",unlock_at:"2099-01-01T00:00:00Z",created_at:"2020-01-01T00:00:00Z",is_test:false},
    ]);
    records.set("dedicated_book_chapters", [
      {id:uid(3303),book_id:openId,position:0,title:"Capítulo abierto QA",text:"Texto permitido"},
      {id:uid(3304),book_id:lockedId,position:0,title:"Capítulo sellado QA",text:"Texto sellado"},
    ]);
    await goto("libros");
    await page.getByRole("button", {name:/Libro cerrado QA: se abre/}).waitFor({timeout:4000});
    if (!await page.getByRole("button", {name:/Libro cerrado QA: se abre/}).isDisabled()) throw Error("Portada bloqueada permite abrir");
    if (bookDedicationReads.length || blockedBookSelects) throw Error("La lista solicitó una dedicatoria privada");
    await page.getByRole("button", {name:"Leer Libro abierto QA"}).click();
    await page.getByRole("dialog").getByText("Dedicatoria privada QA",{exact:true}).waitFor({timeout:4000});
    if (bookDedicationReads.length!==1 || bookDedicationReads[0]!==openId) throw Error("RPC de lectura no limitado al libro permitido");
    if (await page.getByText("Secreto antes de fecha QA",{exact:true}).count()) throw Error("Secreto visible");
    await page.keyboard.press("Escape");
  });
  await test("Libro dedicado: guardar portada y capítulo en tablas nuevas simuladas", async () => {
    await goto("libros");
    await page.getByRole("button", { name: "Crear libro" }).click();
    await page.getByPlaceholder("Título del libro").fill("Libro QA");
    await page.getByPlaceholder("Título del capítulo").fill("Capítulo QA");
    await page.getByPlaceholder("Escribe aquí el capítulo…").fill("Texto ficticio");
    await page.getByRole("button", { name: "Guardar y dedicar libro" }).click();
    await assertRecord("dedicated_books", (r) => r.title === "Libro QA");
    await assertRecord("dedicated_book_chapters", (r) => r.title === "Capítulo QA");
  });
  await test("Canciones: añadir referencia sin reproducir música", async () => {
    await goto("canciones");
    await page.getByRole("button", { name: "Añadir canción" }).click();
    await page.getByLabel("Canción", { exact: true }).fill("Tema ficticio QA");
    await page.getByRole("dialog").getByRole("button", { name: "Guardar", exact: true }).click();
    await assertRecord("songs", (r) => r.title === "Tema ficticio QA");
  });
  await test("Cápsulas: fecha futura, guardado y sello", async () => {
    await goto("capsulas");
    await page.getByRole("button", { name: "Nueva cápsula" }).click();
    await page.getByLabel("Título", { exact: true }).fill("Cápsula QA");
    await page.getByLabel("Mensaje", { exact: true }).fill("Contenido ficticio");
    await page.getByLabel("¿Cuándo se abre?").fill("2027-02-01T09:00");
    await page.getByRole("button", { name: "Sellar cápsula" }).click();
    await assertRecord("time_capsules", (r) => r.title === "Cápsula QA");
  });
  await test("Retos: crear reto compartido", async () => {
    await goto("retos");
    await page.getByRole("button", { name: "Crear reto" }).click();
    await page.getByLabel("Reto", { exact: true }).fill("Reto QA");
    await page.getByRole("dialog").getByRole("button", { name: "Guardar", exact: true }).click();
    await assertRecord("challenges", (r) => r.title === "Reto QA");
  });
  await test("Diversión: agregar chiste ficticio", async () => {
    await goto("diversion");
    await page.getByRole("button", { name: "Agregar", exact: true }).click();
    await page.getByLabel("Contenido", { exact: true }).fill("Chiste QA completamente ficticio");
    await page.getByRole("dialog").getByRole("button", { name: "Guardar", exact: true }).click();
    await assertRecord("fun_items", (r) => r.content === "Chiste QA completamente ficticio");
  });
  await test("Rituales: crear y editar ritual", async () => {
    await goto("rituales");
    await page.getByRole("button", { name: "Nuevo ritual" }).click();
    await page.getByRole("textbox", { name: "Título", exact: true }).fill("Ritual QA");
    await page.getByRole("textbox", { name: "Detalle", exact: true }).fill("Ficticio");
    await page.getByRole("button", { name: "Guardar para los dos" }).click();
    await assertRecord("couple_rituals", (r) => r.title === "Ritual QA");
  });
  await test("Cuidarnos: compartir detalle privado ficticio", async () => {
    await goto("cuidarnos");
    await page.getByRole("button", { name: "Compartir un cuidado" }).click();
    await page.getByRole("textbox", { name: "Título", exact: true }).fill("Cuidado QA");
    await page.getByRole("textbox", { name: "Detalle", exact: true }).fill("Contenido ficticio");
    await page.getByRole("button", { name: "Guardar para los dos" }).click();
    await assertRecord("care_cards", (r) => r.title === "Cuidado QA");
  });
  await test("Conexión: gratitud en el módulo compartido", async () => {
    await goto("conexion");
    await page.getByRole("tab", { name: "Gratitud" }).click();
    await page.getByPlaceholder("Hoy te agradezco por...").fill("Gracias QA");
    await page.getByRole("button", { name: "Enviar gracias" }).click();
    await assertRecord("gratitudes", (r) => r.content === "Gracias QA");
  });
  await test("Notas: escribir nota y localizarla", async () => {
    await goto("notas");
    await page.getByRole("button", { name: "Nueva nota" }).click();
    await page.getByRole("dialog").getByLabel("Título", { exact: true }).fill("Nota Lumen QA");
    await page
      .getByRole("dialog")
      .getByLabel("Contenido", { exact: true })
      .fill("Contenido ficticio");
    await page.getByRole("button", { name: "Guardar nota" }).click();
    await assertRecord("notes", (r) => r.title === "Nota Lumen QA");
  });
  await test("Dedicatorias: crear carta sin adjuntos", async () => {
    await goto("dedicatorias");
    await page.getByRole("button", { name: "Dedicar algo", exact: true }).click();
    const d = page.getByRole("dialog");
    await d.getByLabel("Título", { exact: true }).fill("Dedicatoria QA");
    await d.getByLabel("Tu carta").fill("Texto ficticio");
    await d.getByRole("button", { name: "Guardar para siempre" }).click();
    await assertRecord("dedications", (r) => r.title === "Dedicatoria QA");
  });
  await test("Inputs nuevos: foco visible, lectura reducida y sin desbordamiento móvil", async () => {
    await page.setViewportSize({ width: 320, height: 640 });
    await goto("pelis");
    const field = page.getByRole("textbox", { name: "Título", exact: true });
    await field.focus();
    const styles = await field.evaluate((el) => ({
      outline: getComputedStyle(el).outlineStyle,
      radius: getComputedStyle(el).borderRadius,
      font: getComputedStyle(el).fontSize,
    }));
    if (styles.outline === "none" || parseFloat(styles.font) < 16 || parseFloat(styles.radius) < 12)
      throw Error(JSON.stringify(styles));
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1))
      throw Error("Mobile overflow");
    await page.screenshot({ path: path.join(out, "lumen-mobile-input.png") });
  });
  await browser.close();
  fs.writeFileSync(
    path.join(out, "lumen-flow-results.json"),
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
