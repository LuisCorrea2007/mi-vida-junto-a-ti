export const BACKUP_MAX_BYTES = 6 * 1024 * 1024;
const ROW_LIMIT = 2000,
  PAGE = 200;
const ENCODER = new TextEncoder(),
  DECODER = new TextDecoder();
const ITERATIONS = 600_000;
export type BackupData = {
  version: 1;
  owner: string;
  createdAt: string;
  sections: Record<string, Record<string, string | number | boolean | null>[]>;
};
export type BackupEnvelope = {
  version: 1;
  algorithm: "PBKDF2-SHA256/AES-256-GCM";
  salt: string;
  iv: string;
  ciphertext: string;
};
const tables = [
  ["profiles", "id", "id,name,anniversary_date,created_at,updated_at", "perfil"],
  [
    "notes",
    "user_id",
    "id,user_id,title,content,category,created_at,updated_at,is_archived,is_favorite,scheduled_date",
    "notas",
  ],
  [
    "events",
    "user_id",
    "id,user_id,title,description,category,date,time,is_recurring,recurrence_rule,reminder_minutes,created_at,updated_at",
    "citas",
  ],
  [
    "couple_tasks",
    "user_id",
    "id,user_id,title,category,due_date,is_done,repeat_rule,created_at,updated_at",
    "tareas",
  ],
  [
    "couple_goals",
    "user_id",
    "id,user_id,title,description,target_amount,currency,deadline,is_completed,created_at,updated_at",
    "metas",
  ],
  [
    "wishes",
    "user_id",
    "id,user_id,title,description,category,priority,deadline,is_completed,budget,created_at,updated_at",
    "deseos",
  ],
  [
    "promises",
    "user_id",
    "id,user_id,title,detail,due_date,kept_at,created_at,updated_at",
    "promesas",
  ],
  ["private_messages", "user_id", "id,user_id,content,created_at", "mensajes_enviados"],
] as const;
export type BackupTable = (typeof tables)[number][0];
export type BackupFetcher = (
  table: BackupTable,
  columns: string,
  ownerColumn: string,
  owner: string,
  from: number,
  to: number,
) => Promise<unknown[]>;
function primitive(v: unknown): v is string | number | boolean | null {
  return (
    v === null ||
    typeof v === "string" ||
    typeof v === "boolean" ||
    (typeof v === "number" && Number.isFinite(v))
  );
}
export async function collectBackup(
  owner: string,
  fetcher: BackupFetcher,
  isCurrent: () => boolean,
  signal?: AbortSignal,
): Promise<BackupData> {
  if (!owner) throw new Error("Sin sesión");
  const assertCurrent = () => {
    if (!isCurrent() || signal?.aborted) throw new Error("Sesión cambiada o copia cancelada");
  };
  const sections: BackupData["sections"] = {};
  let size = 0;
  for (const [table, ownerCol, columns, section] of tables) {
    const own: BackupData["sections"][string] = [];
    const allowed = columns.split(",");
    const seen = new Set<string>();
    for (let offset = 0; offset <= ROW_LIMIT; offset += PAGE) {
      assertCurrent();
      const page = await fetcher(table, columns, ownerCol, owner, offset, offset + PAGE - 1);
      assertCurrent();
      if (!Array.isArray(page) || page.length > PAGE || offset + page.length > ROW_LIMIT)
        throw new Error("Se superó el límite de exportación");
      for (const raw of page) {
        if (!raw || typeof raw !== "object") throw new Error("Respuesta inválida");
        const row = raw as Record<string, unknown>;
        if (row[ownerCol] !== owner || typeof row["id"] !== "string" || seen.has(row["id"]))
          throw new Error("La propiedad o la consistencia de la copia no pudo verificarse");
        seen.add(row["id"]);
        const copy: Record<string, string | number | boolean | null> = {};
        for (const field of allowed) {
          const value = row[field];
          if (primitive(value)) copy[field] = value;
        }
        size += ENCODER.encode(JSON.stringify(copy)).byteLength + 2;
        if (size > BACKUP_MAX_BYTES)
          throw new Error("La copia supera 6 MiB; no se guardó ningún archivo incompleto");
        own.push(copy);
      }
      if (page.length < PAGE) break;
    }
    sections[section] = own;
  }
  assertCurrent();
  return { version: 1, owner, createdAt: new Date().toISOString(), sections };
}
function b64(bytes: Uint8Array) {
  let str = "";
  for (let i = 0; i < bytes.length; i += 8192)
    str += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(str);
}
function unb64(str: unknown, max: number): Uint8Array<ArrayBuffer> {
  if (
    typeof str !== "string" ||
    str.length > Math.ceil(max / 3) * 4 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(str)
  )
    throw new Error("Copia inválida");
  const decoded = atob(str);
  if (decoded.length > max) throw new Error("Copia demasiado grande");
  return Uint8Array.from(decoded, (c) => c.charCodeAt(0));
}
function checkPassword(password: string) {
  if (password.length < 12 || password.length > 256)
    throw new Error("Usa una contraseña de 12 a 256 caracteres");
}
async function keyFor(password: string, salt: Uint8Array<ArrayBuffer>) {
  const material = await crypto.subtle.importKey(
    "raw",
    ENCODER.encode(password),
    { name: "PBKDF2" },
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: ITERATIONS },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
const aad = (owner: string) => ENCODER.encode("nuestro-espacio-backup/v1:" + owner);
export async function encryptBackup(data: BackupData, password: string): Promise<BackupEnvelope> {
  checkPassword(password);
  const plain = ENCODER.encode(JSON.stringify(data));
  if (plain.byteLength > BACKUP_MAX_BYTES) throw new Error("Copia demasiado grande");
  const salt = crypto.getRandomValues(new Uint8Array(16)),
    iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await keyFor(password, salt);
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: aad(data.owner) },
    key,
    plain,
  );
  return {
    version: 1,
    algorithm: "PBKDF2-SHA256/AES-256-GCM",
    salt: b64(salt),
    iv: b64(iv),
    ciphertext: b64(new Uint8Array(ciphertext)),
  };
}
export async function decryptBackup(
  envelope: unknown,
  password: string,
  owner: string,
): Promise<BackupData> {
  checkPassword(password);
  if (!envelope || typeof envelope !== "object") throw new Error("Copia inválida");
  const e = envelope as Partial<BackupEnvelope>;
  if (e.version !== 1 || e.algorithm !== "PBKDF2-SHA256/AES-256-GCM")
    throw new Error("Formato desconocido");
  const salt = unb64(e.salt, 16),
    iv = unb64(e.iv, 12),
    ciphertext = unb64(e.ciphertext, BACKUP_MAX_BYTES + 16);
  if (salt.length !== 16 || iv.length !== 12 || ciphertext.length < 17)
    throw new Error("Copia inválida");
  try {
    const key = await keyFor(password, salt);
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv, additionalData: aad(owner) },
      key,
      ciphertext,
    );
    const data = JSON.parse(DECODER.decode(plain)) as BackupData;
    if (
      data.version !== 1 ||
      data.owner !== owner ||
      typeof data.createdAt !== "string" ||
      !Number.isFinite(Date.parse(data.createdAt)) ||
      !data.sections ||
      typeof data.sections !== "object" ||
      Array.isArray(data.sections)
    )
      throw new Error("Copia inválida");
    const validSections = new Set<string>(tables.map((t) => t[3]));
    for (const [section, rows] of Object.entries(data.sections)) {
      if (
        !validSections.has(section) ||
        !Array.isArray(rows) ||
        rows.length > ROW_LIMIT ||
        rows.some(
          (row) =>
            !row ||
            typeof row !== "object" ||
            Array.isArray(row) ||
            !Object.values(row).every(primitive),
        )
      )
        throw new Error("Copia inválida");
    }
    return data;
  } catch {
    throw new Error("Contraseña incorrecta, copia modificada o cuenta diferente");
  }
}
