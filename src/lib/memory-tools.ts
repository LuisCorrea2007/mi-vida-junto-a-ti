/** Browser-only helpers for virtual albums, timeline and a bounded local PDF export. */
export type MemoryKind = "foto" | "nota" | "video" | "cita" | "hito";
export type MemoryEntry = {
  id: string;
  kind: MemoryKind;
  title: string;
  date: string;
  path?: string;
};
export type PhotoDate = { created_at: string; taken_at?: string | null };

export function memoryDateKey(value?: string | null): string | null {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const d = new Date(value + "T00:00:00Z");
    return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value ? value : null;
  }
  if (!/^\d{4}-\d{2}-\d{2}T/.test(value) || !memoryDateKey(value.slice(0, 10))) return null;
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export const photoDate = (photo: PhotoDate): string | null =>
  (memoryDateKey(photo.taken_at) && memoryDateKey(photo.taken_at?.slice(0, 10))) ||
  memoryDateKey(photo.created_at);

export function monthLabel(month: string): string {
  const d = new Date(month + "-01T12:00:00");
  return Number.isFinite(d.getTime())
    ? new Intl.DateTimeFormat("es", { month: "long", year: "numeric" }).format(d)
    : month;
}
export function groupMonths(photos: readonly PhotoDate[]): { month: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const photo of photos) {
    const month = photoDate(photo)?.slice(0, 7);
    if (month) counts.set(month, (counts.get(month) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([month, count]) => ({ month, count }));
}
type MemoryRows = {
  photos: readonly ({ id: string; caption: string | null; file_path: string } & PhotoDate)[];
  notes: readonly {
    id: string;
    title: string;
    created_at: string;
    is_archived: boolean;
    scheduled_date: string | null;
  }[];
  videos: readonly { id: string; titulo: string; created_at: string }[];
  events: readonly { id: string; title: string; date: string }[];
  milestones?: readonly { id: string; title: string; date: string }[];
};
export function memoryHistory(rows: MemoryRows, today: string): MemoryEntry[] {
  const result: MemoryEntry[] = [];
  for (const p of rows.photos) {
    const date = photoDate(p);
    if (date && date <= today)
      result.push({
        id: p.id,
        kind: "foto",
        title: p.caption?.trim() || "Una foto",
        date,
        path: p.file_path,
      });
  }
  for (const n of rows.notes) {
    const date = memoryDateKey(n.created_at);
    const scheduled = memoryDateKey(n.scheduled_date);
    if (
      date &&
      date <= today &&
      !n.is_archived &&
      (!n.scheduled_date || (scheduled && scheduled <= today))
    )
      result.push({ id: n.id, kind: "nota", title: n.title.trim() || "Una nota", date });
  }
  for (const v of rows.videos) {
    const date = memoryDateKey(v.created_at);
    if (date && date <= today)
      result.push({ id: v.id, kind: "video", title: v.titulo.trim() || "Un video", date });
  }
  for (const e of rows.events) {
    const date = memoryDateKey(e.date);
    if (date && date <= today)
      result.push({ id: e.id, kind: "cita", title: e.title.trim() || "Una cita", date });
  }
  for (const h of rows.milestones ?? []) {
    const date = memoryDateKey(h.date);
    if (date && date <= today)
      result.push({ id: h.id, kind: "hito", title: h.title.trim() || "Un hito", date });
  }
  const kinds: MemoryKind[] = ["foto", "nota", "video", "cita", "hito"];
  return result.sort(
    (a, b) =>
      b.date.localeCompare(a.date) ||
      kinds.indexOf(a.kind) - kinds.indexOf(b.kind) ||
      a.id.localeCompare(b.id),
  );
}
const normalized = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("es")
    .trim();
export function filterMemories(
  rows: readonly MemoryEntry[],
  filters: { month: string; kind: MemoryKind | "todos"; term: string },
) {
  const term = normalized(filters.term);
  return rows.filter(
    (r) =>
      (filters.month === "todos" || r.date.slice(0, 7) === filters.month) &&
      (filters.kind === "todos" || filters.kind === r.kind) &&
      (!term || normalized(r.title).includes(term)),
  );
}
export const MAX_PDF_MEMORIES = 30;
export function planExport(rows: readonly MemoryEntry[], limit = MAX_PDF_MEMORIES) {
  return rows.slice(0, Math.max(0, Math.min(MAX_PDF_MEMORIES, Math.floor(limit))));
}

export type RasterKind = "jpeg" | "png" | "webp" | "gif" | "avif";
export const PHOTO_EXT: Record<RasterKind, string> = {
  jpeg: "jpg",
  png: "png",
  webp: "webp",
  gif: "gif",
  avif: "avif",
};
export function photoFileKind(bytes: Uint8Array, mime: string): RasterKind | null {
  const ascii = (a: number, b: number) => String.fromCharCode(...bytes.subarray(a, b));
  let kind: RasterKind | null = null;
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) kind = "jpeg";
  else if ([137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v)) kind = "png";
  else if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") kind = "webp";
  else if (["GIF87a", "GIF89a"].includes(ascii(0, 6))) kind = "gif";
  else if (ascii(4, 8) === "ftyp" && ["avif", "avis"].includes(ascii(8, 12))) kind = "avif";
  const requested = mime.trim().toLowerCase();
  return kind &&
    (!requested || requested === `image/${kind}` || (kind === "jpeg" && requested === "image/jpg"))
    ? kind
    : null;
}
// JPEG is a single still photo. PNG can be APNG, so preserve it; likewise GIF, WebP, AVIF can animate.
export const shouldCompressPhoto = (kind: RasterKind, optimize: boolean) =>
  optimize && kind === "jpeg";
export function photoTargetSize(width: number, height: number) {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width * height > 48_000_000
  )
    throw new Error("La foto supera los 48 megapíxeles o tiene dimensiones inválidas.");
  const scale = Math.min(1, 2000 / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

type PdfPage = { jpeg: Uint8Array; width: number; height: number };
export function jpegPagesPdf(pages: readonly PdfPage[]): Uint8Array {
  if (
    !pages.length ||
    pages.length > MAX_PDF_MEMORIES ||
    pages.some(
      (p) =>
        !Number.isSafeInteger(p.width) ||
        !Number.isSafeInteger(p.height) ||
        p.width < 1 ||
        p.height < 1 ||
        p.jpeg[0] !== 255 ||
        p.jpeg[1] !== 216,
    )
  )
    throw new Error("Páginas PDF no válidas");
  const chunks: Uint8Array[] = [],
    offsets: number[] = [0];
  const encoder = new TextEncoder();
  let size = 0;
  const write = (value: string | Uint8Array) => {
    const bytes = typeof value === "string" ? encoder.encode(value) : value;
    chunks.push(bytes);
    size += bytes.length;
  };
  const obj = (n: number, body: string, stream?: Uint8Array) => {
    offsets[n] = size;
    write(`${n} 0 obj\n${body}`);
    if (stream) {
      write("\nstream\n");
      write(stream);
      write("\nendstream");
    }
    write("\nendobj\n");
  };
  write("%PDF-1.4\n%");
  write(Uint8Array.of(0xe2, 0xe3, 0xcf, 0xd3));
  write("\n");
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  obj(
    2,
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(" ")}] >>`,
  );
  pages.forEach((p, i) => {
    const n = 3 + i * 3;
    obj(
      n,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Img ${n + 1} 0 R >> >> /Contents ${n + 2} 0 R >>`,
    );
    obj(
      n + 1,
      `<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>`,
      p.jpeg,
    );
    const stream = encoder.encode("q\n595 0 0 842 0 0 cm\n/Img Do\nQ");
    obj(n + 2, `<< /Length ${stream.length} >>`, stream);
  });
  const xref = size;
  write(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
  for (const offset of offsets.slice(1)) write(`${String(offset).padStart(10, "0")} 00000 n \n`);
  write(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const output = new Uint8Array(size);
  let cursor = 0;
  for (const chunk of chunks) {
    output.set(chunk, cursor);
    cursor += chunk.length;
  }
  return output;
}
