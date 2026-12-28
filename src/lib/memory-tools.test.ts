import { describe, expect, test } from "bun:test";
import {
  memoryDateKey,
  groupMonths,
  filterMemories,
  memoryHistory,
  planExport,
  photoFileKind,
  photoDate,
  shouldCompressPhoto,
  photoTargetSize,
  jpegPagesPdf,
} from "./memory-tools";

const day = "2025-02-03";
describe("recuerdos", () => {
  test("date-only values stay calendar dates and invalid dates do not form albums", () => {
    expect(memoryDateKey(day)).toBe(day);
    expect(memoryDateKey("2025-02-30")).toBeNull();
    expect(memoryDateKey("garbage")).toBeNull();
    expect(memoryDateKey("2025-02-03T12:00:00Z")?.slice(0, 7)).toBe("2025-02");
    expect(photoDate({ taken_at: "2025-02-03T00:00:00Z", created_at: "2026-01-01" })).toBe(
      "2025-02-03",
    );
  });
  test("virtual month albums use capture date before upload date, invalid date falls back", () => {
    const groups = groupMonths([
      { taken_at: "2025-02-03", created_at: "2026-01-01" },
      { taken_at: null, created_at: "2026-01-03" },
      { taken_at: "invalid", created_at: "2026-01-01" },
      { taken_at: "2025-02-14", created_at: "2026-01-01" },
    ]);
    expect(groups.map(({ month, count }) => [month, count])).toEqual([
      ["2026-01", 2],
      ["2025-02", 2],
    ]);
  });
  test("timeline uses real photo dates and excludes future events, deleted/archived/scheduled notes", () => {
    const rows = memoryHistory(
      {
        photos: [
          {
            id: "p",
            caption: "Café",
            file_path: "photos/a/p.jpg",
            taken_at: "2025-02-03",
            created_at: "2025-03-01",
          },
        ],
        notes: [
          {
            id: "a",
            title: "Oculta",
            created_at: "2024-01-01",
            is_archived: true,
            scheduled_date: null,
          },
          {
            id: "b",
            title: "Pendiente",
            created_at: "2024-01-01",
            is_archived: false,
            scheduled_date: "2027-01-01",
          },
          {
            id: "c",
            title: "Carta",
            created_at: "2025-02-04",
            is_archived: false,
            scheduled_date: null,
          },
        ],
        videos: [{ id: "v", titulo: "Video", created_at: "2025-02-03" }],
        events: [
          { id: "e", title: "Salida", date: "2025-02-02" },
          { id: "f", title: "Futura", date: "2027-01-01" },
        ],
        milestones: [
          { id: "h", title: "Nuestro primer viaje", date: "2025-02-01" },
          { id: "i", title: "Aún no", date: "2027-01-01" },
        ],
      },
      "2026-01-01",
    );
    expect(rows.map((r) => r.id)).toEqual(["c", "p", "v", "e", "h"]);
    expect(
      filterMemories(rows, { month: "2025-02", kind: "foto", term: "CAFE" }).map((r) => r.id),
    ).toEqual(["p"]);
    expect(planExport(rows, 2).map((r) => r.id)).toEqual(["c", "p"]);
    expect(planExport(rows, 100).length).toBe(5);
    expect(
      planExport(
        Array.from({ length: 40 }, () => rows[0]!),
        100,
      ).length,
    ).toBe(30);
  });
  test("photo allowed magic bytes and MIME must match, svg or empty unsupported", () => {
    const jpg = new Uint8Array([255, 216, 255, 224]);
    expect(photoFileKind(jpg, "image/jpeg")).toBe("jpeg");
    expect(photoFileKind(jpg, "image/png")).toBeNull();
    expect(photoFileKind(new TextEncoder().encode("<svg>"), "image/svg+xml")).toBeNull();
    expect(photoFileKind(new Uint8Array(), "image/jpeg")).toBeNull();
    expect(photoFileKind(new TextEncoder().encode("GIF89a"), "image/gif")).toBe("gif");
    expect(photoFileKind(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), "image/png")).toBe(
      "png",
    );
  });
  test("optimize JPEG only when requested; keep original for animated or unknown formats", () => {
    expect(shouldCompressPhoto("jpeg", true)).toBe(true);
    expect(shouldCompressPhoto("jpeg", false)).toBe(false);
    expect(shouldCompressPhoto("png", true)).toBe(false);
    expect(shouldCompressPhoto("gif", true)).toBe(false);
    expect(photoTargetSize(4000, 2000)).toEqual({ width: 2000, height: 1000 });
    expect(photoTargetSize(50, 25)).toEqual({ width: 50, height: 25 });
    expect(() => photoTargetSize(0, 10)).toThrow();
    expect(() => photoTargetSize(100000, 100000)).toThrow();
  });
  test("PDF writes correct binary offsets and preserves JPEG bytes without external renderer", () => {
    const jpg = new Uint8Array([255, 216, 255, 224, 10, 0, 255, 217]);
    const pdf = jpegPagesPdf([
      { jpeg: jpg, width: 2, height: 2 },
      { jpeg: jpg, width: 2, height: 2 },
    ]);
    const decoded = new TextDecoder("latin1").decode(pdf);
    expect(decoded.startsWith("%PDF-1.4")).toBe(true);
    expect(decoded.includes("/Count 2")).toBe(true);
    const start = Number(decoded.match(/startxref\n(\d+)/)?.[1]);
    expect(decoded.slice(start, start + 4)).toBe("xref");
    const offsets = decoded.slice(start).split("\n").slice(3, 11);
    offsets.forEach((line, i) => {
      const offset = Number(line.slice(0, 10));
      expect(decoded.slice(offset, offset + 7)).toBe(`${i + 1} 0 obj`);
    });
    expect(() => jpegPagesPdf([])).toThrow();
  });
});
