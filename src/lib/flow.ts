export function localDateKey(date: Date): string {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}
function compact(date: Date) {
  return (
    localDateKey(date).replaceAll("-", "") +
    "T" +
    [date.getHours(), date.getMinutes(), date.getSeconds()]
      .map((v) => String(v).padStart(2, "0"))
      .join("")
  );
}
export function calendarDates(date: string, time?: string | null) {
  const start = new Date(date + "T" + (time || "00:00:00"));
  if (!Number.isFinite(start.getTime())) throw new Error("Fecha inválida");
  const end = new Date(start);
  if (!time) {
    end.setDate(end.getDate() + 1);
    return {
      start: localDateKey(start).replaceAll("-", ""),
      end: localDateKey(end).replaceAll("-", ""),
      allDay: true,
    };
  }
  end.setHours(end.getHours() + 1);
  return { start: compact(start), end: compact(end), allDay: false };
}
const escapeIcs = (s: string) =>
  s
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
function foldIcs(line: string) {
  const encoder = new TextEncoder();
  let value = "",
    bytes = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (bytes + size > 75) {
      value += "\r\n ";
      bytes = 1;
    }
    value += char;
    bytes += size;
  }
  return value;
}
type CalendarEvent = {
  id: string;
  date: string;
  time?: string | null;
  title: string;
  description?: string | null;
  location?: string | null;
};
export function makeIcs(event: CalendarEvent, now = new Date()) {
  const { start, end, allDay } = calendarDates(event.date, event.time);
  const value = allDay ? ";VALUE=DATE" : "";
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Nuestro Espacio//ES",
    "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    "UID:" + event.id.replace(/[^a-zA-Z0-9-]/g, "") + "@nuestroespacio",
    "DTSTAMP:" +
      now
        .toISOString()
        .replace(/[-:]/g, "")
        .replace(/\.\d{3}/, ""),
    "DTSTART" + value + ":" + start,
    "DTEND" + value + ":" + end,
    "SUMMARY:" + escapeIcs(event.title),
    "DESCRIPTION:" + escapeIcs(event.description || ""),
    "LOCATION:" + escapeIcs(event.location || ""),
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ]
    .map(foldIcs)
    .join("\r\n");
}
export function photoIndex<T extends { id: string }>(photos: readonly T[], id: string | null) {
  return id === null ? -1 : photos.findIndex((p) => p.id === id);
}
export function chronological<T extends { id: string; created_at: string }>(
  messages: readonly T[],
): T[] {
  return [...messages].sort(
    (a, b) =>
      new Date(a.created_at).getTime() - new Date(b.created_at).getTime() ||
      a.id.localeCompare(b.id),
  );
}
export async function notifyAfterSave(send: () => Promise<void>, warn: () => void) {
  try {
    await send();
    return true;
  } catch {
    warn();
    return false;
  }
}
