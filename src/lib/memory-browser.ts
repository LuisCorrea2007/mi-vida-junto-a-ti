import {
  jpegPagesPdf,
  type MemoryEntry,
  photoFileKind,
  PHOTO_EXT,
  photoTargetSize,
  shouldCompressPhoto,
  planExport,
} from "./memory-tools";

import {historyRasterDimensions} from "./history-raster";

const PHOTO_LIMIT = 10 * 1024 * 1024;

async function loadImage(blob: Blob): Promise<{ image: HTMLImageElement; dispose: () => void }> {
  const url = URL.createObjectURL(blob);
  const image = new Image();
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () =>
        reject(new Error("No pudimos leer la imagen. Comprueba que no esté dañada."));
      image.src = url;
    });
    return { image, dispose: () => URL.revokeObjectURL(url) };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}
function canvasBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob && blob.type === "image/jpeg"
          ? resolve(blob)
          : reject(new Error("El navegador no pudo procesar la foto.")),
      "image/jpeg",
      quality,
    ),
  );
}

/** Local decoding, no external calls. Opt-in original quality never rewrites an existing photo. */
export async function preparePhoto(file: File, optimize: boolean) {
  if (!file.size || file.size > PHOTO_LIMIT)
    throw new Error("La imagen debe tener entre 1 byte y 10 MB.");
  const kind = photoFileKind(new Uint8Array(await file.slice(0, 32).arrayBuffer()), file.type);
  if (!kind) throw new Error("Formato no compatible. Usa JPEG, PNG, WebP, GIF o AVIF.");
  const mime = `image/${kind}`;
  const original = file.type === mime ? file : new Blob([file], { type: mime });
  const { image, dispose } = await loadImage(original);
  try {
    const target = photoTargetSize(image.naturalWidth, image.naturalHeight);
    if (!shouldCompressPhoto(kind, optimize)) {
      return {
        blob: original,
        ext: PHOTO_EXT[kind],
        width: image.naturalWidth,
        height: image.naturalHeight,
      };
    }
    const canvas = document.createElement("canvas");
    canvas.width = target.width;
    canvas.height = target.height;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("No se pudo optimizar. Puedes elegir conservar el original.");
    try {
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, target.width, target.height);
      ctx.drawImage(image, 0, 0, target.width, target.height);
      const blob = await canvasBlob(canvas, 0.83);
      if (blob.size > PHOTO_LIMIT) throw new Error("La imagen optimizada supera los 10 MB.");
      return { blob, ext: "jpg", ...target };
    } finally {
      canvas.width = canvas.height = 0;
    }
  } finally {
    dispose();
  }
}

const labels = {
  foto: "Foto",
  nota: "Nota",
  video: "Video",
  cita: "Cita",
  hito: "Hito del diario",
};
function wrap(
  ctx: CanvasRenderingContext2D,
  text: string,
  width: number,
  maxLines: number,
): string[] {
  const chunks = text.replace(/\s+/g, " ").trim().split(" ");
  const lines: string[] = [];
  let line = "";
  for (const word of chunks) {
    // Long words are broken without creating unbounded canvas text.
    for (const char of line ? " " + word : word) {
      if (ctx.measureText(line + char).width > width && line) {
        lines.push(line.trim());
        line = "";
        if (lines.length === maxLines) break;
      }
      line += char;
    }
    if (lines.length === maxLines) break;
  }
  if (line.trim() && lines.length < maxLines) lines.push(line.trim());
  if (lines.length === maxLines && lines.join(" ").length < text.length) {
    let last = lines[maxLines - 1] ?? "";
    while (last && ctx.measureText(last + "…").width > width) last = last.slice(0, -1);
    lines[maxLines - 1] = last + "…";
  }
  return lines;
}
const cancelled = () => new DOMException("Exportación cancelada", "AbortError");

export async function buildMemoryPdf(
  entries: readonly MemoryEntry[],
  loadPhoto: (path: string) => Promise<Blob | null>,
  signal: AbortSignal,
  onProgress: (done: number, total: number) => void,
) {
  const rows = planExport(entries);
  if (!rows.length) throw new Error("No hay recuerdos para exportar.");
  const pages: { jpeg: Uint8Array; width: number; height: number }[] = [];
  let skippedPhotos = 0;
  // One bounded canvas reused; only completed compressed pages are retained.
  const canvas = document.createElement("canvas");
  canvas.width = 1000;
  canvas.height = 1415;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("El navegador no pudo generar el PDF.");
  try {
    for (const [index, entry] of rows.entries()) {
      if (signal.aborted) throw cancelled();
      ctx.fillStyle = "#fff8f6";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "#902b51";
      ctx.fillRect(0, 0, canvas.width, 20);
      ctx.fillStyle = "#902b51";
      ctx.font = "600 28px system-ui, sans-serif";
      ctx.fillText("NUESTRO ESPACIO · RECUERDOS", 70, 100);
      ctx.fillStyle = "#664655";
      ctx.font = "26px system-ui, sans-serif";
      ctx.fillText(
        `${labels[entry.kind]}  •  ${entry.date.split("-").reverse().join("/")}`,
        70,
        170,
      );
      ctx.fillStyle = "#402237";
      ctx.font = "600 45px system-ui, sans-serif";
      const lines = wrap(ctx, entry.title, 860, 5);
      lines.forEach((line, i) => ctx.fillText(line, 70, 245 + i * 56));
      const top = 270 + 56 * lines.length;
      let hasImage = false;
      if (entry.kind === "foto" && entry.path) {
        try {
          const blob = await loadPhoto(entry.path);
          if (signal.aborted) throw cancelled();
          if (
            blob &&
            blob.size <= PHOTO_LIMIT &&
            historyRasterDimensions(new Uint8Array(await blob.arrayBuffer()),blob.type)&&
            !signal.aborted
          ) {
            const { image, dispose } = await loadImage(blob);
            try {
              // Check source dimensions before allocating any further image/canvas data.
              photoTargetSize(image.naturalWidth, image.naturalHeight);
              const scale = Math.min(860 / image.naturalWidth, (1250 - top) / image.naturalHeight);
              const w = Math.round(image.naturalWidth * scale),
                h = Math.round(image.naturalHeight * scale);
              ctx.drawImage(image, 70 + (860 - w) / 2, top, w, h);
              hasImage = true;
            } finally {
              dispose();
            }
          }
        } catch (error) {
          if (signal.aborted) throw error;
        }
        if (!hasImage) skippedPhotos++;
      }
      if (!hasImage) {
        ctx.fillStyle = "#edd9df";
        ctx.fillRect(70, top, 860, 360);
        ctx.fillStyle = "#795260";
        ctx.font = "26px system-ui, sans-serif";
        const message =
          entry.kind === "foto"
            ? "Imagen no disponible o formato/tamaño no seguro para esta exportación"
            : entry.kind === "video"
              ? "Video guardado · el PDF incluye su título y fecha"
              : "Un momento de nuestra historia";
        wrap(ctx, message, 760, 4).forEach((line, i) => ctx.fillText(line, 120, top + 90 + i * 38));
      }
      ctx.fillStyle = "#664655";
      ctx.font = "22px system-ui, sans-serif";
      ctx.fillText(`Recuerdo ${index + 1} de ${rows.length}  ·  Copia privada`, 70, 1350);
      const jpeg = new Uint8Array(await (await canvasBlob(canvas, 0.85)).arrayBuffer());
      if (signal.aborted) throw cancelled();
      pages.push({ jpeg, width: canvas.width, height: canvas.height });
      onProgress(index + 1, rows.length);
    }
    return { bytes: jpegPagesPdf(pages), skippedPhotos };
  } finally {
    canvas.width = canvas.height = 0;
  }
}

export function downloadMemoryPdf(bytes: Uint8Array, fileName = "nuestros-recuerdos.pdf") {
  // Copy into a fixed-size ArrayBuffer for browser Blob support.
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  const url = URL.createObjectURL(new Blob([buffer], { type: "application/pdf" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.append(a);
  a.click();
  a.remove();
  // Safari sometimes starts downloads after the click returns.
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
