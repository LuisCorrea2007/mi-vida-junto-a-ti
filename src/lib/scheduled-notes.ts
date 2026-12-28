// Runtime boundary for the separate, private scheduled-notes RPCs. Never infer
// availability from the device clock or hydrate an unverified response.
export type ScheduledBox = "owned" | "received";
export type ScheduledStatus = "pending" | "available" | "cancelled" | "link_changed";
export type ScheduledCategory = "amor" | "recuerdo" | "plan" | "gracias" | "perdon" | "otro";
export type ScheduledBinding = {
  couple_id: string;
  owner_member_id: string;
  recipient_member_id: string;
  recipient_id: string;
};
export type ScheduledTimeOption = { instant: string; offset_minutes: number };
export type ScheduledCivil = { local: string; zone: string };
export type ScheduledNoteSummary = {
  id: string;
  revision: number;
  title: string;
  category: ScheduledCategory;
  release_at: string;
  original_release_at: string;
  local_time: string;
  zone_name: string;
  status: ScheduledStatus;
  created_at: string;
  updated_at: string;
  is_owner: boolean;
  recipient_id?: string;
};
export type ScheduledNoteDetail = ScheduledNoteSummary & { content: string };
export type ScheduledNotePage = { server_now: string; items: ScheduledNoteSummary[] };
export type ScheduledReceipt = { id: string; revision: number };

const invalid = (): never => {
  throw new Error("Respuesta de notas programadas no válida. Vuelve a verificar.");
};
function record(raw: unknown): Record<string, unknown> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return invalid();
  return raw as Record<string, unknown>;
}
function exactKeys(value: Record<string, unknown>, expected: readonly string[]) {
  if (Object.keys(value).length !== expected.length || expected.some((key) => !Object.hasOwn(value, key))) invalid();
}
const uuid = (value: unknown): value is string =>
  typeof value === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
const revision = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0;
const length = (value: string) => Array.from(value).length;
const categories = ["amor", "recuerdo", "plan", "gracias", "perdon", "otro"] as const;
const statuses = ["pending", "available", "cancelled", "link_changed"] as const;

export function validCivilMinute(value: unknown): value is string {
  if (typeof value !== "string" || value.length !== 16) return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!m) return false;
  const year=Number(m[1]), month=Number(m[2]), day=Number(m[3]), hour=Number(m[4]), minute=Number(m[5]);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return year > 0 && month >= 1 && month <= 12 && day >= 1 && day <= (days[month - 1] ?? 0) && hour < 24 && minute < 60;
}
export function validScheduledZone(value: unknown): value is string {
  return typeof value === "string" && value.length <= 128 && !/\s/.test(value) &&
    (value === "UTC" || /^[A-Za-z][A-Za-z0-9_.+-]*(\/[A-Za-z0-9_.+-]+)+$/.test(value)) &&
    !/^(posix|right|SystemV)\//.test(value);
}
function timestamp(value: unknown): value is string {
  if (typeof value !== "string" || !validCivilMinute(value.slice(0, 16)) || /\s/.test(value)) return false;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:[0-5]\d(?:\.\d{1,6})?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/.test(value)) return false;
  return Number.isFinite(Date.parse(value));
}
const civilStored = (value: unknown): value is string =>
  typeof value === "string" && validCivilMinute(value.slice(0, 16)) && (value.length === 16 || value.slice(16) === ":00");

export function parseScheduledBinding(raw: unknown): ScheduledBinding | null {
  if (raw === null) return null;
  const r = record(raw);
  exactKeys(r, ["couple_id", "owner_member_id", "recipient_member_id", "recipient_id"]);
  if (!uuid(r["couple_id"]) || !uuid(r["owner_member_id"]) || !uuid(r["recipient_member_id"]) || !uuid(r["recipient_id"]) || r["owner_member_id"] === r["recipient_member_id"]) return invalid();
  return { couple_id: r["couple_id"], owner_member_id: r["owner_member_id"], recipient_member_id: r["recipient_member_id"], recipient_id: r["recipient_id"] };
}
export function keepScheduledDraft(original:ScheduledBinding,current:ScheduledBinding|null,verified:boolean):boolean {
  return !verified || !!current && current.couple_id===original.couple_id
    && current.owner_member_id===original.owner_member_id
    && current.recipient_member_id===original.recipient_member_id
    && current.recipient_id===original.recipient_id;
}
export function scheduledScopeKey(actor: string, binding: ScheduledBinding | null) {
  return ["scheduled-note", actor, binding?.couple_id ?? null, binding?.owner_member_id ?? null, binding?.recipient_member_id ?? null, binding?.recipient_id ?? null] as const;
}
export function parseScheduledTimeCandidates(raw: unknown, local: string): ScheduledTimeOption[] {
  if (!validCivilMinute(local) || !Array.isArray(raw) || raw.length > 2) return invalid();
  const epochs = new Set<number>();
  return raw.map((value) => {
    const r = record(value);
    exactKeys(r, ["instant", "offset_minutes"]);
    if (!timestamp(r["instant"]) || typeof r["offset_minutes"] !== "number" || !Number.isInteger(r["offset_minutes"]) || Math.abs(r["offset_minutes"]) > 840) return invalid();
    const instant = Date.parse(r["instant"]);
    if (instant % 60_000 !== 0 || epochs.has(instant) || new Date(instant + r["offset_minutes"] * 60_000).toISOString().slice(0, 16) !== local) return invalid();
    epochs.add(instant);
    return { instant: r["instant"], offset_minutes: r["offset_minutes"] };
  }).sort((a,b) => Date.parse(a.instant) - Date.parse(b.instant));
}
export function validateTimeSelection(
  candidates: ScheduledTimeOption[], verified: ScheduledCivil, current: ScheduledCivil, chosen: string,
): ScheduledTimeOption {
  if (!validCivilMinute(current.local) || !validScheduledZone(current.zone) || verified.local !== current.local || verified.zone !== current.zone)
    throw new Error("La fecha o zona cambió. Verifica de nuevo.");
  const found = parseScheduledTimeCandidates(candidates, current.local).find((c) => c.instant === chosen);
  if (!found) throw new Error("Elige una hora verificada.");
  return found;
}

const baseKeys = [
  "id", "revision", "title", "category", "release_at", "original_release_at", "local_time",
  "zone_name", "status", "created_at", "updated_at", "is_owner",
] as const;

function parseSummary(raw: unknown, box: ScheduledBox, full: boolean, serverNow?: string): ScheduledNoteSummary & { content?: string } {
  const r = record(raw);
  const owner = box === "owned";
  exactKeys(r, [...baseKeys, ...(owner ? ["recipient_id"] : []), ...(full ? ["content"] : [])]);
  if (!uuid(r["id"]) || !revision(r["revision"]) || typeof r["title"] !== "string" || !r["title"].trim() || length(r["title"]) > 140 ||
      !categories.includes(r["category"] as ScheduledCategory) || !statuses.includes(r["status"] as ScheduledStatus) ||
      !timestamp(r["release_at"]) || !timestamp(r["original_release_at"]) || !timestamp(r["created_at"]) || !timestamp(r["updated_at"]) ||
      !civilStored(r["local_time"]) || !validScheduledZone(r["zone_name"]) ||
      r["is_owner"] !== owner || (owner && !uuid(r["recipient_id"])) ||
      (!owner && (r["status"] !== "available" || (serverNow !== undefined && Date.parse(r["release_at"]) > Date.parse(serverNow)))) ||
      (full && (typeof r["content"] !== "string" || length(r["content"]) > 8000))) return invalid();
  return {
    id: r["id"], revision: r["revision"], title: r["title"], category: r["category"] as ScheduledCategory,
    release_at: r["release_at"], original_release_at: r["original_release_at"], local_time: r["local_time"],
    zone_name: r["zone_name"], status: r["status"] as ScheduledStatus, created_at: r["created_at"],
    updated_at: r["updated_at"], is_owner: owner, ...(owner ? {recipient_id: r["recipient_id"] as string} : {}),
    ...(full ? {content: r["content"] as string} : {}),
  };
}
export function parseScheduledPage(raw: unknown, box: ScheduledBox): ScheduledNotePage {
  const r = record(raw);
  exactKeys(r, ["server_now", "items"]);
  if (!timestamp(r["server_now"]) || !Array.isArray(r["items"]) || r["items"].length > 100) return invalid();
  const items = r["items"].map((item) => parseSummary(item, box, false, r["server_now"] as string));
  if (new Set(items.map((item) => item.id)).size !== items.length) return invalid();
  return { server_now: r["server_now"], items };
}
export function parseScheduledDetail(raw: unknown, box: ScheduledBox, expectedId:string): ScheduledNoteDetail | null {
  if (!uuid(expectedId)) return invalid();
  if (raw === null) return null;
  const detail=parseSummary(raw,box,true) as ScheduledNoteDetail;
  if(detail.id!==expectedId)return invalid();
  return detail;
}
export function parseScheduledReceipt(raw: unknown): ScheduledReceipt {
  const r = record(raw);
  exactKeys(r, ["id", "revision"]);
  if (!uuid(r["id"]) || !revision(r["revision"])) return invalid();
  return { id: r["id"], revision: r["revision"] };
}
