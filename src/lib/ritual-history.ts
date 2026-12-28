import { ritualPeriod } from "./ritual-period";
export type RitualScope = { uid: string; coupleId: string | null; partnerId: string | null };
export type RitualMark = { ritual_id: string; user_id: string; period: string };
export type RitualDay = { period: string; mine: boolean; partner: boolean };
export type RitualWindow = { from: string; through: string };
export type RitualRecord = { id: string; user_id: string; cadence: string };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function isUuid(v: unknown): v is string {
  return typeof v === "string" && uuid.test(v);
}
export function decodeRitualScope(value: unknown, uid: string): RitualScope | null {
  if (!isUuid(uid) || !Array.isArray(value) || value.length > 2) return null;
  if (!value.length) return { uid, coupleId: null, partnerId: null };
  const rows: { user_id: string; couple_id: string }[] = [];
  for (const r of value) {
    if (!r || typeof r !== "object" || !isUuid(r.user_id) || !isUuid(r.couple_id)) return null;
    rows.push({ user_id: r.user_id, couple_id: r.couple_id });
  }
  const mine = rows.filter((r) => r.user_id === uid);
  if (mine.length !== 1) return null;
  const cid = mine[0]!.couple_id;
  if (rows.some((r) => r.couple_id !== cid)) return null;
  const partner = rows.find((r) => r.user_id !== uid);
  if (rows.length === 2 && !partner) return null;
  return { uid, coupleId: cid, partnerId: partner?.user_id ?? null };
}
export function ritualHistoryWindow(date: Date = new Date()): RitualWindow {
  // Local date arithmetic keeps historical period strings exactly as stored,
  // even across DST; no reinterpretation as UTC or cadence conversion.
  const from = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  from.setDate(from.getDate() - 29);
  return { from: ritualPeriod("daily", from), through: ritualPeriod("daily", date) };
}
function validDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
export function groupRitualHistory(
  rows: readonly RitualMark[],
  ritual: string,
  scope: RitualScope,
  window: RitualWindow,
): RitualDay[] {
  const grouped = new Map<string, RitualDay>();
  for (const row of rows) {
    if (
      row.ritual_id !== ritual ||
      !validDate(row.period) ||
      row.period < window.from ||
      row.period > window.through ||
      !(row.user_id === scope.uid || (scope.partnerId !== null && row.user_id === scope.partnerId))
    )
      continue;
    const value = grouped.get(row.period) ?? { period: row.period, mine: false, partner: false };
    if (row.user_id === scope.uid) value.mine = true;
    else value.partner = true;
    grouped.set(row.period, value);
  }
  return [...grouped.values()].sort((a, b) => b.period.localeCompare(a.period));
}
export function ritualCurrentStatus(
  rows: readonly RitualMark[],
  ritual: string,
  scope: RitualScope,
  cadence: string,
  now: Date,
): RitualDay {
  const period = ritualPeriod(cadence, now);
  return (
    groupRitualHistory(rows, ritual, scope, { from: period, through: period })[0] ?? {
      period,
      mine: false,
      partner: false,
    }
  );
}
export function ritualMarkRequest(
  record: RitualRecord,
  scope: RitualScope,
  done: boolean,
  now: Date,
) {
  if (
    !isUuid(record.id) ||
    !isUuid(record.user_id) ||
    !isUuid(scope.uid) ||
    (scope.coupleId !== null && !isUuid(scope.coupleId)) ||
    (scope.partnerId !== null &&
      (!isUuid(scope.partnerId) || !scope.coupleId || scope.partnerId === scope.uid)) ||
    (record.user_id !== scope.uid && record.user_id !== scope.partnerId) ||
    !["daily", "weekly"].includes(record.cadence) ||
    typeof done !== "boolean"
  )
    return null;
  return {
    _ritual: record.id,
    _owner: record.user_id,
    _actor: scope.uid,
    _couple: scope.coupleId,
    _partner: scope.partnerId,
    _cadence: record.cadence,
    _period: ritualPeriod(record.cadence, now),
    _done: done,
  };
}

/** Quoted PostgREST logic operands preserve literal punctuation/wildcards and
 * keep the old title + details search without concatenating raw filter syntax. */
export function ritualSearchFilter(input: string): string | null {
  const s = input.trim().slice(0, 160);
  if (!s) return null;
  const pattern = "%" + s.replace(/[\\%_]/g, "\\$&") + "%";
  const operand = '"' + pattern.replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
  return `title.ilike.${operand},detail.ilike.${operand}`;
}
