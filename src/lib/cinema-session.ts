import { useEffect, useState, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { runPinnedScheduledRpc, type PinnedSession } from "./scheduled-notes-auth";
import { cinemaScope, sameCinemaScope, cinemaSignedUrl, type CinemaScope } from "./cinema-night";
import { validCinemaFolder } from "./cinema";
const snapshot = (
  s: { user: { id: string }; access_token: string } | null,
): PinnedSession | null => (s ? { actor: s.user.id, token: s.access_token } : null);
const auth = {
  async read() {
    const { data, error } = await supabase.auth.getSession();
    return error ? null : snapshot(data.session);
  },
  watch(callback: (s: PinnedSession | null) => void) {
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_e, s) => callback(snapshot(s)));
    return () => subscription.unsubscribe();
  },
};
export async function readCinemaScope(actor: string, bearer: string, signal: AbortSignal) {
  const ctrl = new AbortController(),
    abort = () => ctrl.abort();
  signal.addEventListener("abort", abort, { once: true });
  if (signal.aborted) abort();
  const timer = setTimeout(abort, 7000);
  try {
    const { data, error } = await supabase
      .from("couple_members")
      .select("id,user_id,couple_id")
      .limit(3)
      .setHeader("Authorization", bearer)
      .abortSignal(ctrl.signal);
    if (error || ctrl.signal.aborted) throw Error("Espacio sin verificar.");
    return cinemaScope(actor, data);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
  }
}
export function runCinema<T>(
  scope: CinemaScope,
  task: (bearer: string, signal: AbortSignal) => Promise<T>,
  signal?: AbortSignal,
) {
  return runPinnedScheduledRpc(
    scope.actor,
    auth,
    async (bearer, requestSignal) => {
      const check = async () => {
        if (!sameCinemaScope(scope, await readCinemaScope(scope.actor, bearer, requestSignal)))
          throw Error("El vínculo cambió.");
      };
      await check();
      const result = await task(bearer, requestSignal);
      await check();
      return result;
    },
    signal,
  );
}
/** Poll only membership while visible; do not restart a playing video for an
 * ordinary same-generation successful poll. Fail closed on offline/error,
 * session changes and invalidation; a fresh generation mounts a new player. */
export function useCinemaScope(actor: string) {
  const qc = useQueryClient();
  const [network, setNetwork] = useState({ online: false, epoch: 0 }),
    [sessionEpoch, setSessionEpoch] = useState(0),
    [invalidated, setInvalidated] = useState(false);
  useEffect(() => {
    let previous: PinnedSession | null | undefined;
    return auth.watch((next) => {
      if (
        previous !== undefined &&
        (next?.actor !== previous?.actor || next?.token !== previous?.token)
      )
        setSessionEpoch((e) => e + 1);
      previous = next;
    });
  }, []);
  useEffect(() => {
    const update = () =>
      setNetwork((old) => {
        const online = navigator.onLine && document.visibilityState === "visible";
        return old.online === online ? old : { online, epoch: old.epoch + 1 };
      });
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  const queryKey = ["couple_members", "cinema", actor, network.epoch, sessionEpoch];
  const keyId = JSON.stringify(queryKey),
    lease = useRef({ key: "", updated: 0, at: 0 });
  const [, tick] = useState(0);
  useEffect(() => {
    setInvalidated(false);
    return qc.getQueryCache().subscribe((e) => {
      if (e.type !== "updated" || JSON.stringify(e.query.queryKey) !== JSON.stringify(queryKey))
        return;
      if (e.action.type === "invalidate") setInvalidated(true);
      if (e.action.type === "success" && !e.action.manual) setInvalidated(false);
    });
  }, [qc, actor, network.epoch, sessionEpoch]);
  const q = useQuery({
    queryKey,
    enabled: !!actor && network.online,
    queryFn: ({ signal }) =>
      runPinnedScheduledRpc(actor, auth, (bearer, s) => readCinemaScope(actor, bearer, s), signal),
    refetchInterval: 5000,
    refetchOnMount: "always",
    refetchOnReconnect: "always",
    refetchOnWindowFocus: "always",
    retry: 0,
    gcTime: 0,
    staleTime: 0,
  });
  if (lease.current.key !== keyId) lease.current = { key: keyId, updated: 0, at: 0 };
  if (q.isSuccess && q.dataUpdatedAt && lease.current.updated !== q.dataUpdatedAt)
    lease.current = { key: keyId, updated: q.dataUpdatedAt, at: performance.now() };
  useEffect(() => {
    if (!lease.current.updated) return;
    const timer = setTimeout(
      () => tick((n) => n + 1),
      Math.max(0, 10_000 - (performance.now() - lease.current.at)) + 1,
    );
    return () => clearTimeout(timer);
  }, [keyId, q.dataUpdatedAt]);
  return {
    ...q,
    online: network.online,
    verified:
      network.online &&
      !invalidated &&
      q.isFetchedAfterMount &&
      q.isSuccess &&
      !q.isPaused &&
      !!lease.current.updated &&
      performance.now() - lease.current.at < 10_000,
    generation: network.epoch + ":" + sessionEpoch,
    sessionEpoch,
  };
}
/** Only app-configured Storage endpoints receive the explicit pinned JWT. */
function storageConfig() {
  const base = new URL(import.meta.env["VITE_SUPABASE_URL"]),
    key = import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"];
  if (
    base.username ||
    base.password ||
    base.search ||
    base.hash ||
    base.pathname !== "/" ||
    !(base.protocol === "https:" || (base.protocol === "http:" && base.hostname === "127.0.0.1")) ||
    !key
  )
    throw Error("Backend no válido.");
  return { base: base.origin, key };
}
export async function signCinemaSource(
  owner: string,
  path: string,
  bearer: string,
  signal: AbortSignal,
) {
  if (!validCinemaFolder(owner, path)) throw Error("Ruta no válida.");
  const { base, key } = storageConfig();
  const response = await fetch(base + "/storage/v1/object/sign/cinema/" + path, {
    method: "POST",
    headers: { Authorization: bearer, apikey: key, "Content-Type": "application/json" },
    body: JSON.stringify({ expiresIn: 600 }),
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    signal,
  });
  if (!response.ok) throw Error("No se pudo autorizar el archivo.");
  const result = await response.json();
  return cinemaSignedUrl(base, path, result.signedURL);
}
export async function uploadCinemaSource(
  owner: string,
  path: string,
  file: File,
  mime: string,
  bearer: string,
  signal: AbortSignal,
) {
  if (!validCinemaFolder(owner, path)) throw Error("Ruta no válida.");
  const { base, key } = storageConfig();
  const response = await fetch(base + "/storage/v1/object/cinema/" + path, {
    method: "POST",
    headers: { Authorization: bearer, apikey: key, "Content-Type": mime, "x-upsert": "false" },
    body: file,
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    signal,
  });
  if (!response.ok) throw Error("No se pudo cargar el archivo.");
}
