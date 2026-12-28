export type CinemaLanguage = "es" | "en" | "file";
export type CinemaMovie = {
  id: string;
  user_id: string;
  title: string;
  source_es: string | null;
  source_en: string | null;
  file_path: string | null;
  is_favorite: boolean;
  watched: boolean;
  created_at: string;
};
export type CinemaRoom = {
  id: string;
  couple_id: string;
  member_a: string;
  member_b: string;
  movie_id: string;
  revision: number;
  position: number;
  playing: boolean;
  language: CinemaLanguage;
  updated_at: string;
  actor_id: string;
};
export const CINEMA_MAX_BYTES = 50 * 1024 * 1024;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function directCinemaUrl(value: string): string {
  try {
    if (value.length > 2048) throw Error();
    const u = new URL(value.trim());
    const host = u.hostname.toLowerCase().replace(/\.$/, "");
    // Browser-only retrieval; reject obvious private/numeric hosts and credentials.
    if (
      u.protocol !== "https:" ||
      u.username ||
      u.password ||
      u.hash ||
      u.port ||
      !host.includes(".") ||
      !/^[a-z0-9.-]+$/.test(host) ||
      !/[a-z]$/.test(host) ||
      /\.(local|localhost|internal|test|invalid|onion|lan|home|arpa)$/.test(host) ||
      !/\.(mp4|webm|ogg)$/i.test(u.pathname)
    )
      throw Error();
    return u.href;
  } catch {
    throw Error(
      "Usa un enlace HTTPS directo a un video MP4, WebM u OGG autorizado, sin credenciales.",
    );
  }
}
export function validCinemaFolder(userId: string, path: string): boolean {
  const [owner, file, extra] = path.split("/");
  if (extra !== undefined || owner !== userId || !uuid.test(userId) || !file) return false;
  const m = /^(.+)\.(mp4|webm|ogg)$/.exec(file);
  return !!m && uuid.test(m[1]!);
}
export function detectVideo(b: Uint8Array): "video/mp4" | "video/webm" | "video/ogg" | null {
  const matches = (start: number, sig: number[]) => sig.every((v, i) => b[start + i] === v);
  if (matches(4, [102, 116, 121, 112])) return "video/mp4";
  if (matches(0, [0x1a, 0x45, 0xdf, 0xa3])) return "video/webm";
  if (matches(0, [79, 103, 103, 83])) return "video/ogg";
  return null;
}
export function availableLanguages(movie: CinemaMovie): CinemaLanguage[] {
  const list: CinemaLanguage[] = [];
  try {
    if (movie.source_es && directCinemaUrl(movie.source_es)) list.push("es");
  } catch {}
  try {
    if (movie.source_en && directCinemaUrl(movie.source_en)) list.push("en");
  } catch {}
  if (movie.file_path && validCinemaFolder(movie.user_id, movie.file_path)) list.push("file");
  return list;
}
export function targetPosition(room: CinemaRoom, now: number, duration: number): number {
  const age = room.playing ? Math.max(0, (now - Date.parse(room.updated_at)) / 1000) : 0;
  return Math.max(0, Math.min(Number.isFinite(duration) ? duration : 86400, room.position + age));
}
export function decodeRoom(
  value: unknown,
  uid: string,
  cid: string,
  partner: string,
  movie: string,
): CinemaRoom | null {
  if (!value || typeof value !== "object") return null;
  const p = value as CinemaRoom;
  if (
    !uuid.test(p.id) ||
    !uid ||
    uid === partner ||
    p.couple_id !== cid ||
    p.movie_id !== movie ||
    !(
      (p.member_a === uid && p.member_b === partner) ||
      (p.member_a === partner && p.member_b === uid)
    ) ||
    ![uid, partner].includes(p.actor_id) ||
    !Number.isSafeInteger(p.revision) ||
    p.revision < 0 ||
    !Number.isFinite(p.position) ||
    p.position < 0 ||
    p.position >= 86400 ||
    typeof p.playing !== "boolean" ||
    !["es", "en", "file"].includes(p.language) ||
    !Number.isFinite(Date.parse(p.updated_at))
  )
    return null;
  return p;
}
export function newerRoom(
  previous: CinemaRoom | null | undefined,
  next: CinemaRoom | null,
): CinemaRoom | null {
  return previous && next && previous.id === next.id && previous.revision > next.revision
    ? previous
    : next;
}
