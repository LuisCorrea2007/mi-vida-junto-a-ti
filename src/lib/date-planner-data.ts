import type { QueryClient } from "@tanstack/react-query";
import { verifyFreshCalendarReview } from "./date-review";
import { createDateEpoch } from "./date-scope";
import { supabase } from "@/integrations/supabase/client";
import { IDEA_LIMIT, type DateIdea, type IdeaSource, type DatePayload } from "./date-ideas";
import { dateScopeFromRows, sameDateScope, type DateScope } from "./date-scope";
export type { DateScope } from "./date-scope";
type Base = { id: string; user_id: string };
function idea(
  row: Base,
  source: IdeaSource,
  name: string,
  preference: DateIdea["preference"],
  extra: Partial<DateIdea> = {},
): DateIdea {
  return {
    id: row.id,
    owner: row.user_id,
    source,
    name,
    preference,
    minutes: null,
    budget: null,
    favorite: false,
    visited: false,
    votes: 0,
    location: "",
    ...extra,
  };
}
export async function loadDateIdeas(scope: DateScope, signal: AbortSignal, current: () => boolean) {
  const guard = () => {
    if (signal.aborted || !current()) throw Error("Espacio sin verificar");
  };
  guard();
  await verifyDateScope(scope, signal);
  guard();
  const owners = [scope.owner, ...(scope.partnerId ? [scope.partnerId] : [])];
  const queries = [
    supabase
      .from("places")
      .select("id,user_id,name,city,kind,visited,rating")
      .in("user_id", owners)
      .order("id")
      .limit(IDEA_LIMIT + 1)
      .abortSignal(signal)
      .then((r) => {
        if (r.error) throw r.error;
        return (r.data ?? []).map((x) =>
          idea(x, "places", x.name, "out", {
            visited: x.visited,
            favorite: (x.rating ?? 0) >= 4,
            location: [x.name, x.city].filter(Boolean).join(", "),
          }),
        );
      }),
    supabase
      .from("wishes")
      .select("id,user_id,title,category,budget")
      .in("user_id", owners)
      .eq("is_completed", false)
      .order("id")
      .limit(IDEA_LIMIT + 1)
      .abortSignal(signal)
      .then((r) => {
        if (r.error) throw r.error;
        return (r.data ?? []).map((x) =>
          idea(
            x,
            "wishes",
            x.title,
            ["viaje", "experiencia"].includes(x.category) ? "out" : "project",
            { budget: x.budget },
          ),
        );
      }),
    supabase
      .from("recipes")
      .select("id,user_id,title,minutes,favorite")
      .in("user_id", owners)
      .order("id")
      .limit(IDEA_LIMIT + 1)
      .abortSignal(signal)
      .then((r) => {
        if (r.error) throw r.error;
        return (r.data ?? []).map((x) =>
          idea(x, "recipes", x.title, "home", { minutes: x.minutes, favorite: x.favorite }),
        );
      }),
    supabase
      .from("watchlist")
      .select("id,user_id,title")
      .in("user_id", owners)
      .eq("watched", false)
      .order("id")
      .limit(IDEA_LIMIT + 1)
      .abortSignal(signal)
      .then((r) => {
        if (r.error) throw r.error;
        return (r.data ?? []).map((x) => idea(x, "watchlist", x.title, "home"));
      }),
    supabase
      .from("couple_goals")
      .select("id,user_id,title")
      .in("user_id", owners)
      .eq("is_completed", false)
      .order("id")
      .limit(IDEA_LIMIT + 1)
      .abortSignal(signal)
      .then((r) => {
        if (r.error) throw r.error;
        return (r.data ?? []).map((x) => idea(x, "couple_goals", x.title, "project"));
      }),
  ] as const;
  const settled = await Promise.allSettled(queries);
  guard();
  const partial: string[] = [],
    names = ["Lugares", "Deseos", "Recetas", "Pelis", "Metas"];
  const rows = settled.flatMap((r, index) => {
    if (r.status === "rejected") {
      partial.push(names[index]! + " no disponible");
      return [];
    }
    if (r.value.length > IDEA_LIMIT) partial.push(names[index]! + " (muestra limitada)");
    return r.value.slice(0, IDEA_LIMIT).filter((i) => owners.includes(i.owner));
  });
  const wishes = rows.filter((i) => i.source === "wishes").map((i) => i.id);
  if (wishes.length) {
    try {
      const { data, error } = await supabase
        .from("wish_votes")
        .select("wish_id,user_id")
        .in("wish_id", wishes)
        .in("user_id", owners)
        .limit(IDEA_LIMIT * 2 + 1)
        .abortSignal(signal);
      guard();
      if (error) throw error;
      const counts = new Map<string, Set<string>>();
      for (const vote of data ?? []) {
        if (!wishes.includes(vote.wish_id) || !owners.includes(vote.user_id)) continue;
        const voters = counts.get(vote.wish_id) ?? new Set();
        voters.add(vote.user_id);
        counts.set(vote.wish_id, voters);
      }
      for (const row of rows)
        if (row.source === "wishes") row.votes = counts.get(row.id)?.size ?? 0;
    } catch {
      guard();
      partial.push("Votos no disponibles");
    }
  }
  await verifyDateScope(scope, signal);
  guard();
  return { rows, partial };
}
export async function readDateScope(owner: string, signal?: AbortSignal): Promise<DateScope> {
  const query = supabase.from("couple_members").select("id,couple_id,user_id").limit(3);
  const { data, error } = await (signal ? query.abortSignal(signal) : query);
  if (error) throw Error("No se pudo verificar el espacio. Reintenta.");
  return dateScopeFromRows(owner, data ?? []);
}
export async function verifyDateScope(scope: DateScope, signal?: AbortSignal) {
  const fresh = await readDateScope(scope.owner, signal);
  if (!sameDateScope(fresh, scope)) throw Error("El espacio cambió. Revisa tu propuesta.");
}

export const dateProposalStore = (p: DatePayload) => ({
  read: async () => {
    const { data, error } = await supabase
      .from("events")
      .select(
        "id,user_id,title,description,location,date,time,category,is_recurring,recurrence_rule,reminder_minutes",
      )
      .eq("id", p.id)
      .eq("user_id", p.user_id)
      .maybeSingle();
    if (error) throw Error("No se pudo verificar la propuesta. Reintenta con este mismo borrador.");
    return data;
  },
  insert: async () => {
    const { error } = await supabase.from("events").insert(p);
    if (error) throw Error("No se confirmó el guardado. Reintenta con el mismo borrador.");
  },
});

/** A user acknowledging an ambiguous proposal must see current calendar data.
 * A paused/disabled/absent query can resolve refetchQueries without fetching.
 * Pin current actor/bearer and require an actual successful new observation. */
export async function verifyCalendarOwnerReview(
  qc: QueryClient,
  owner: string,
  stillCurrent: () => boolean = () => true,
) {
  if (!navigator.onLine || !stillCurrent()) return false;
  const gate = createDateEpoch();
  let active = true;
  const offline = () => gate.invalidate();
  window.addEventListener("offline", offline);
  const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
    if (!active) return;
    gate.setBearer(session?.user.id ?? null, session?.access_token ?? null);
    if (["SIGNED_OUT", "PASSWORD_RECOVERY", "USER_UPDATED"].includes(event)) gate.invalidate();
  });
  try {
    const { data, error } = await supabase.auth.getSession();
    if (error || data.session?.user.id !== owner) return false;
    gate.setBearer(owner, data.session.access_token);
    const lease = gate.pin(owner);
    const current = () => active && !!lease && lease() && stillCurrent();
    const verified = await supabase.auth.getUser();
    if (verified.error || verified.data.user?.id !== owner || !current()) return false;
    const query = qc.getQueryCache().find({ queryKey: ["events"], exact: true });
    if (!query) return false;
    const observe = () => {
      const currentQuery = qc.getQueryCache().find({ queryKey: ["events"], exact: true });
      const state = currentQuery?.state;
      return currentQuery === query && state
        ? {
            active: query.isActive(),
            status: state.status,
            fetchStatus: state.fetchStatus,
            invalidated: state.isInvalidated,
            dataUpdatedAt: state.dataUpdatedAt,
          }
        : null;
    };
    let observedSuccess = false;
    const unsubscribe = qc.getQueryCache().subscribe((e) => {
      if (
        e.query === query &&
        e.type === "updated" &&
        e.action.type === "success" &&
        !e.action.manual
      )
        observedSuccess = true;
    });
    let ok = false;
    try {
      ok = await verifyFreshCalendarReview({
        online: () => navigator.onLine,
        current,
        state: observe,
        observedNetworkSuccess: () => observedSuccess,
        refetch: () =>
          qc.refetchQueries(
            { queryKey: ["events"], exact: true, type: "active" },
            { throwOnError: true, cancelRefetch: true },
          ),
      });
    } finally {
      unsubscribe();
    }
    if (!ok) return false;
    const after = await supabase.auth.getSession();
    if (after.error || after.data.session?.user.id !== owner) return false;
    gate.setBearer(owner, after.data.session.access_token);
    const final = observe();
    return (
      navigator.onLine &&
      current() &&
      !!final &&
      final.active &&
      final.status === "success" &&
      final.fetchStatus === "idle" &&
      !final.invalidated
    );
  } catch {
    return false;
  } finally {
    active = false;
    gate.invalidate();
    sub.subscription.unsubscribe();
    window.removeEventListener("offline", offline);
  }
}
