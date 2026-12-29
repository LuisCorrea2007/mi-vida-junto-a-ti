import { availableLanguages, type CinemaMovie } from "./cinema";
const uuid = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
export type CinemaScope = {
  actor: string;
  cid: string;
  partner: string;
  signature: string;
  owners: string[];
};
export function cinemaScope(actor: string, raw: unknown): CinemaScope {
  if (!uuid(actor) || !Array.isArray(raw) || raw.length > 2) throw Error("Espacio sin verificar.");
  const rows = raw.map((row) => {
    if (!row || !uuid(row.id) || !uuid(row.user_id) || !uuid(row.couple_id))
      throw Error("Espacio sin verificar.");
    return {
      id: row.id as string,
      user_id: row.user_id as string,
      couple_id: row.couple_id as string,
    };
  });
  if (!rows.length)
    return { actor, cid: "", partner: "", signature: "solo:" + actor, owners: [actor] };
  const own = rows.find((r) => r.user_id === actor);
  if (
    !own ||
    rows.some((r) => r.couple_id !== own.couple_id) ||
    new Set(rows.map((r) => r.user_id)).size !== rows.length ||
    new Set(rows.map((r) => r.id)).size !== rows.length
  )
    throw Error("Espacio sin verificar.");
  const peer = rows.find((r) => r.user_id !== actor);
  return {
    actor,
    cid: own.couple_id,
    partner: peer?.user_id ?? "",
    signature: [own.couple_id, own.id, peer?.id ?? ""].join(":"),
    owners: peer ? [actor, peer.user_id] : [actor],
  };
}
export const sameCinemaScope = (a: CinemaScope, b: CinemaScope) =>
  a.actor === b.actor && a.signature === b.signature && a.partner === b.partner;
export const cinemaWatchId = (value: unknown) => (uuid(value) ? value : null);
const normalized = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
export function cinemaCandidates(
  title: string,
  rows: readonly CinemaMovie[],
  owners: readonly string[],
  count: number | null,
) {
  const key = normalized(title);
  const seen = new Set<string>();
  return {
    partial: count === null || count !== rows.length || rows.length > 60,
    matches: rows.slice(0, 60).filter((row) => {
      if (
        !key ||
        !uuid(row.id) ||
        seen.has(row.id) ||
        !owners.includes(row.user_id) ||
        normalized(row.title) !== key ||
        !availableLanguages(row).length
      )
        return false;
      seen.add(row.id);
      return true;
    }),
  };
}
export function cinemaClock(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return "—:—";
  const n = Math.floor(seconds),
    h = Math.floor(n / 3600),
    m = Math.floor((n % 3600) / 60),
    s = String(n % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}
export function cinemaSourceReady(
  state: { base: boolean; online: boolean; verified: boolean; expiresAt: number },
  now: number,
) {
  return state.base && state.online && state.verified && state.expiresAt > now;
}
export function cinemaLease() {
  let epoch = 0;
  return {
    invalidate() {
      epoch++;
    },
    pin() {
      const at = epoch;
      return () => at === epoch;
    },
  };
}
/** Storage service response is relative to /storage/v1, never a remote URL. */
export function cinemaSignedUrl(base: string, path: string, value: unknown) {
  const root = new URL(base);
  if (
    root.username ||
    root.password ||
    root.search ||
    root.hash ||
    root.pathname !== "/" ||
    !(root.protocol === "https:" || (root.protocol === "http:" && root.hostname === "127.0.0.1"))
  )
    throw Error("Backend no válido.");
  if (typeof value !== "string" || !value.startsWith("/object/sign/cinema/") || value.length > 8192)
    throw Error("Autorización inválida.");
  const expected = "/storage/v1/object/sign/cinema/" + path;
  const url = new URL(root.origin + "/storage/v1" + value);
  if (
    url.origin !== root.origin ||
    url.pathname !== expected ||
    url.hash ||
    !url.searchParams.get("token") ||
    [...url.searchParams.keys()].length !== 1
  )
    throw Error("Autorización inválida.");
  return url.href;
}

/** Storage grants 600s. Count elapsed monotonic time from before signing,
 * leave 10s server-time margin and require at least 10s usable local access. */
export function cinemaPrivateExpiry(start: number, now: number): number | null {
  if (!Number.isFinite(start) || !Number.isFinite(now) || start < 0 || now < start) return null;
  const expiresAt = start + 590_000;
  return expiresAt - now >= 10_000 ? expiresAt : null;
}

/** A verified movie lease expires independently of a membership lease. */
export function cinemaFreshLease(
  state: { verified: boolean; invalidated: boolean; observedAt: number | null },
  now: number,
) {
  return (
    state.verified &&
    !state.invalidated &&
    state.observedAt !== null &&
    now >= state.observedAt &&
    now - state.observedAt < 10_000
  );
}
/** Timeout is an actual promise barrier even if a transport ignores abort.
 * A late response cannot update query state through the rejected wrapper. */
export async function boundedCinemaRead<T>(
  parent: AbortSignal,
  task: (signal: AbortSignal) => Promise<T>,
  ms = 7000,
): Promise<T> {
  if (parent.aborted) throw Error("Consulta cancelada.");
  const ctrl = new AbortController();
  let rejectAbort: (cause: Error) => void = () => {};
  const stopped = new Promise<never>((_, reject) => {
    rejectAbort = reject;
  });
  const abort = () => {
    ctrl.abort();
    rejectAbort(Error("No se pudo verificar el acceso a tiempo."));
  };
  parent.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(abort, ms);
  try {
    return await Promise.race([task(ctrl.signal), stopped]);
  } finally {
    clearTimeout(timer);
    parent.removeEventListener("abort", abort);
  }
}
