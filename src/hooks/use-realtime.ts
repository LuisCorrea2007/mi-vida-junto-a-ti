import { useEffect } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { unionRealtimeTables, relatedQueryKeys } from "@/lib/lumen";

type Channel = ReturnType<typeof supabase.channel>;
type Consumer = { tables: readonly string[] };
const managers = new WeakMap<QueryClient, ReturnType<typeof createCoordinator>>();

/** A single deduplicated Realtime channel per app QueryClient. The shell and
 * mounted routes declare interests; identical interests neither duplicate DB
 * events nor restart the subscription or periodic refresh. */
function createCoordinator(qc: QueryClient) {
  const consumers = new Set<Consumer>();
  const pending = new Set<string>();
  let channel: Channel | undefined,
    signature = "",
    generation = 0;
  let resizeTimer: ReturnType<typeof setTimeout> | undefined;
  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  let fallback: ReturnType<typeof setInterval> | undefined;
  let refreshAll = false;
  function flush() {
    refreshTimer = undefined;
    if (document.visibilityState !== "visible") return;
    const all = refreshAll;
    const keys = new Set(relatedQueryKeys([...pending]));
    pending.clear();
    refreshAll = false;
    if (!all && !keys.size) return;
    void qc.invalidateQueries({
      predicate: (q) => all || keys.has(String(q.queryKey[0])),
      refetchType: "active",
    });
  }
  function refresh(table?: string) {
    if (table) pending.add(table);
    else refreshAll = true;
    if (document.visibilityState === "visible" && !refreshTimer)
      refreshTimer = setTimeout(flush, 180);
  }
  const resume = () => {
    if (document.visibilityState === "visible") refresh();
  };
  const online = () => refresh();
  function stopListeners() {
    if (fallback !== undefined) clearInterval(fallback);
    fallback = undefined;
    window.removeEventListener("online", online);
    document.removeEventListener("visibilitychange", resume);
  }
  function reconcile() {
    resizeTimer = undefined;
    const tables = unionRealtimeTables([...consumers].map((x) => x.tables));
    const next = tables.join(",");
    if (next === signature) return;
    signature = next;
    const epoch = ++generation;
    if (channel) {
      void supabase.removeChannel(channel);
      channel = undefined;
    }
    if (!next) {
      stopListeners();
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = undefined;
      pending.clear();
      refreshAll = false;
      return;
    }
    if (fallback === undefined) {
      window.addEventListener("online", online);
      document.addEventListener("visibilitychange", resume);
      fallback = setInterval(resume, 60_000);
    }
    const current = supabase.channel(`rt:shared:${crypto.randomUUID()}`);
    for (const table of tables)
      current.on("postgres_changes", { event: "*", schema: "public", table }, () => {
        if (epoch === generation) refresh(table);
      });
    current.subscribe((status) => {
      if (epoch === generation && status === "SUBSCRIBED") refresh();
    });
    channel = current;
  }
  function schedule() {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(reconcile, 120);
  }
  return {
    register(tables: readonly string[]) {
      const consumer = { tables };
      consumers.add(consumer);
      schedule();
      return () => {
        consumers.delete(consumer);
        schedule();
      };
    },
  };
}
export function useRealtime(...tables: string[]) {
  const qc = useQueryClient();
  const key = unionRealtimeTables([tables]).join(",");
  useEffect(() => {
    if (!key) return;
    let manager = managers.get(qc);
    if (!manager) {
      manager = createCoordinator(qc);
      managers.set(qc, manager);
    }
    return manager.register(key.split(","));
  }, [key, qc]);
}
