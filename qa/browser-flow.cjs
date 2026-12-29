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
let failNotification = false,
  failMessage = false,
  failResponse = false;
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

    if(u.pathname.endsWith("/rpc/ne_chat_history_v1")) return route.fulfill({status:200,headers,json:mockHistory(records.get("private_messages")||[],req.postDataJSON())});
    if(u.pathname.endsWith("/rpc/ne_chat_send_v1")){
      writes.push("POST private_messages");
      if(failMessage)return route.fulfill({status:403,headers,json:{message:"QA rechazo simulado",code:"42501"}});
      const a=req.postDataJSON(),rows=records.get("private_messages")||[];
      if(rows.some(m=>m.id===a.p_id))return route.fulfill({status:200,headers,json:false});
      records.set("private_messages",[...rows,{id:a.p_id,user_id:user.id,content:a.p_content,reply_to:a.p_reply,read_at:null,created_at:new Date().toISOString()}]);
      return route.fulfill({status:200,headers,json:true});
    }
    if (u.pathname.includes("/rpc/")) return route.fulfill({ status: 200, headers, json: null });
    const tab = u.pathname.split("/").pop();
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
        [...u.searchParams.entries()].every(
          ([k, v]) => !v.startsWith("eq.") || String(row[k]) === v.slice(3),
        );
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
        records.set(
          tab,
          data.filter((v) => !matches(v)),
        );
        data = [];
      } else if (req.method() === "GET") {
        data = data.filter(matches);
        if (u.searchParams.get("order")?.startsWith("created_at.desc"))
          data = [...data].sort(
            (a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id),
          );
        const offset = Number(u.searchParams.get("offset") || 0),
          limit = Number(u.searchParams.get("limit") || data.length);
        data = data.slice(offset, offset + limit);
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
  await test("Chat carga últimos 50 y permite recuperar los anteriores", async () => {
    await page.goto(app + "/mensajes");
    await page.getByText("Mensaje QA 120", { exact: true }).waitFor();
    if (await page.getByText("Mensaje QA 1", { exact: true }).count())
      throw Error("Loaded oldest prematurely");
    await page.getByRole("button", { name: "Cargar más mensajes" }).click();
    await page.getByText("Mensaje QA 21",{exact:true}).waitFor();
    await page.getByRole("button", { name: "Cargar más mensajes" }).click();
    await page.getByText("Mensaje QA 1", { exact: true }).waitFor();
    if ((await page.getByText("Mensaje QA 120", { exact: true }).count()) !== 1)
      throw Error("Duplicate message");
  });
  await test("Chat conserva texto al fallar insert y no repite guardado cuando falla aviso", async () => {
    const composer = page.getByRole("textbox", { name: "Escribir mensaje" });
    await composer.fill("QA mensaje que debe persistir");
    failMessage = true;
    await page.getByRole("button", { name: "Enviar", exact: true }).click();
    await page.getByRole("button", {name:"Reintentar envío"}).waitFor();
    if ((await composer.inputValue()) !== "QA mensaje que debe persistir")
      throw Error("Lost draft");
    failMessage = false;
    failNotification = true;
    await page.getByRole("button", { name: "Reintentar envío" }).click();
    await page.getByText("QA mensaje que debe persistir", { exact: true }).waitFor();
    if(!writes.includes("POST notifications"))throw Error("Missing notification attempt");
    if (
      records.get("private_messages").filter((r) => r.content === "QA mensaje que debe persistir")
        .length !== 1
    )
      throw Error("Duplicate");
    if ((await composer.inputValue()) !== "") throw Error("Saved draft not cleared");
    failNotification = false;
    await page.screenshot({ path: path.join(out, "flow-chat.png") });
  });
  await test("Galería: visor estable, teclado, permisos y retorno de foco", async () => {
    await page.goto(app + "/galeria");
    const beta = page.getByRole("button", { name: "Abrir foto: Recuerdo beta" });
    await beta.click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await dialog.getByRole("heading", { name: "Recuerdo 1 de 2" }).waitFor();
    if (!(await dialog.getByRole("button", { name: "Recuerdo beta", exact: true }).isDisabled()))
      throw Error("Partner editing allowed");
    await page.keyboard.press("ArrowRight");
    await dialog.getByRole("heading", { name: "Recuerdo 2 de 2" }).waitFor();
    const favorite = dialog.getByRole("button", { name: "Favorita" });
    await favorite.click();
    await dialog.getByRole("button", { name: "Favorita", pressed: true }).waitFor();
    if (!records.get("photos").some((r) => r.id === img1.id && r.is_favorite))
      throw Error("Star did not persist");
    await page.screenshot({ path: path.join(out, "flow-lightbox.png") });
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    if (!(await beta.evaluate((el) => el === document.activeElement)))
      throw Error("Focus not restored");
  });
  await test("Calendario: día elegido se precarga y rechazo de respuesta es visible", async () => {
    await page.goto(app + "/calendario");
    await page.getByRole("button", { name: "Siguiente", exact: true }).click();
    const day = page.getByRole("button", { name: "2 de enero de 2027", exact: true });
    await day.click();
    await page.getByText("Plan sintético", { exact: true }).last().waitFor();
    await page.getByRole("button", { name: "Proponer plan", exact: true }).click();
    if ((await page.locator("#ed").inputValue()) !== "2027-01-02") throw Error("Date not selected");
    await page.keyboard.press("Escape");
    failResponse = true;
    await page.getByRole("button", { name: "Acepto", exact: true }).click();
    await page.getByText("No se pudo guardar tu respuesta").waitFor();
    failResponse = false;
    await page.getByRole("button", { name: "Acepto", exact: true }).click();
    await page.getByRole("button", { name: "Acepto", pressed: true }).waitFor();
    if (records.get("event_responses")?.[0]?.response_status !== "aceptada")
      throw Error("Persistence failure");
    await page.screenshot({ path: path.join(out, "flow-calendar.png") });
  });
  await test("Lista: progreso real, completar, revertir, búsqueda vacía", async () => {
    await page.goto(app + "/tareas");
    await page.getByText("Pendiente sintético", { exact: true }).waitFor();
    const progress = page.getByRole("progressbar", { name: "Progreso compartido" });
    if ((await progress.getAttribute("value")) !== "0") throw Error("Wrong initial count");
    await page.getByRole("button", { name: "Marcar hecho", exact: true }).click();
    await page.getByRole("button", { name: "Hechas", exact: true }).click();
    await page.getByText("Pendiente sintético", { exact: true }).waitFor();
    if ((await progress.getAttribute("value")) !== "1") throw Error("Progress did not update");
    await page.screenshot({ path: path.join(out, "flow-tasks.png") });
    await page.getByRole("button", { name: "Marcar pendiente", exact: true }).click();
    await page.getByRole("button", { name: "Pendientes", exact: true }).click();
    await page.getByRole("textbox", { name: "Buscar pendiente" }).fill("nada inexistente");
    await page.getByText("No hay pendientes que coincidan con tu búsqueda.").waitFor();
    if ((await progress.getAttribute("value")) !== "0") throw Error("Undo failed");
    if (records.get("couple_tasks")?.[0]?.is_done !== false)
      throw Error("Undo did not persist to mock server");
  });
  await test("Lista: editar un pendiente sin duplicarlo", async () => {
    await page.goto(app + "/tareas");
    await page.getByRole("button", { name: "Pendientes", exact: true }).click();
    await page.getByRole("textbox", { name: "Buscar pendiente" }).fill("");
    await page.getByText("Pendiente sintético", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Editar pendiente" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("heading", { name: "Editar pendiente" }).waitFor({ timeout: 3000 });
    await page.locator("#t-title").fill("Pendiente QA actualizado");
    await dialog.getByRole("button", { name: "Guardar cambios" }).click();
    await page.getByText("Pendiente QA actualizado", { exact: true }).waitFor();
    const saved = records.get("couple_tasks");
    if (saved.length !== 1 || saved[0].title !== "Pendiente QA actualizado")
      throw Error("Edit duplicated or lost record");
  });
  await test("Galería: cancelar eliminación no toca la foto", async () => {
    await page.goto(app + "/galeria");
    await page.getByRole("button", { name: "Abrir foto: Recuerdo alfa" }).click();
    const viewer = page.getByRole("dialog");
    await viewer.getByRole("button", { name: "Eliminar", exact: true }).click();
    const confirmation = page
      .getByRole("dialog")
      .filter({ has: page.getByRole("heading", { name: "¿Eliminar este recuerdo?" }) });
    await confirmation.waitFor({ timeout: 3000 });
    await page.keyboard.press("ArrowLeft");
    await confirmation.getByRole("button", { name: "Cancelar", exact: true }).click();
    await page.getByRole("heading", { name: "Recuerdo 2 de 2" }).waitFor({ timeout: 3000 });
    if (!records.get("photos").some((p) => p.id === img1.id)) throw Error("Deleted on cancel");
    await page.keyboard.press("Escape");
  });
  await test("Promesas: guardado confirmado aunque falle el aviso de la pareja", async () => {
    await page.goto(app + "/promesas");
    await page.getByPlaceholder("¿Qué prometes?").fill("QA promesa sin aviso");
    failNotification = true;
    await page.getByRole("button", { name: "Hacer promesa" }).click();
    await page.getByText("QA promesa sin aviso", { exact: true }).waitFor();
    await page.getByText("Guardado, pero no se pudo enviar el aviso", { exact: true }).waitFor();
    failNotification = false;
    if (records.get("promises")?.filter((x) => x.title === "QA promesa sin aviso").length !== 1)
      throw Error("Duplicate promise");
  });
  await test("Movimiento reducido y móvil", async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(app + "/galeria");
    await page.getByRole("button", { name: "Abrir foto: Recuerdo beta" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    if ((await dialog.evaluate((el) => getComputedStyle(el).animationName)) !== "none")
      throw Error("Reduced motion ignored");
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1))
      throw Error("Overflow");
    await page.screenshot({ path: path.join(out, "flow-mobile-lightbox.png") });
  });
  await browser.close();
  fs.writeFileSync(
    path.join(out, "flow-results.json"),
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
