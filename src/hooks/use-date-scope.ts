import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { readDateScope } from "@/lib/date-planner-data";
import { createDateEpoch, sameDateScope, type DateScope } from "@/lib/date-scope";
type State = {
  scope: DateScope | null;
  ready: boolean;
  error: boolean;
  online: boolean;
  authGeneration: number;
};
/**
 * Dedicated narrow membership verifier, mounted only with the planner open.
 * Pin both membership row generations and in-memory bearer. The old private
 * form is hidden on any revalidation; a different generation unmounts it.
 */
export function useDateScope(owner: string) {
  const qc = useQueryClient();
  const gate = useRef(createDateEpoch()).current;
  const ready = useRef<DateScope | null>(null);
  const [state, setState] = useState<State>({
    scope: null,
    ready: false,
    error: false,
    online: typeof navigator !== "undefined" && navigator.onLine,
    authGeneration: 0,
  });
  const manual = useRef<() => void>(() => {});
  useEffect(() => {
    let active = true,
      authSeen = false,
      request: AbortController | null = null,
      timer: ReturnType<typeof setTimeout> | undefined;
    const hide = (clear = false, error = false) => {
      ready.current = null;
      gate.invalidate();
      request?.abort();
      if (active)
        setState((s) => ({
          ...s,
          scope: clear ? null : s.scope,
          ready: false,
          error,
          online: navigator.onLine,
        }));
    };
    async function refresh() {
      if (!active || !navigator.onLine || document.visibilityState !== "visible") return;
      const lease = gate.pin(owner);
      if (!lease) return;
      const next = new AbortController();
      request = next;
      try {
        const scope = await readDateScope(owner, next.signal);
        if (!active || next.signal.aborted || !lease()) return;
        ready.current = scope;
        setState((s) => ({ ...s, scope, ready: true, error: false, online: true }));
      } catch {
        if (active && !next.signal.aborted && lease()) {
          ready.current = null;
          setState((s) => ({ ...s, scope: null, ready: false, error: true }));
        }
      } finally {
        if (request === next) request = null;
      }
    }
    function schedule(clear = false) {
      hide(clear);
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = undefined;
        void refresh();
      }, 0);
    }
    manual.current = () => schedule();
    function auth(newOwner: string | null, token: string | null, explicit = false) {
      if (gate.setBearer(newOwner, token) || explicit) {
        hide(true);
        setState((s) => ({ ...s, authGeneration: s.authGeneration + 1 }));
        if (newOwner === owner && token) schedule(true);
      }
    }
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      authSeen = true;
      if (event === "PASSWORD_RECOVERY") auth(null, null, true);
      else
        auth(
          session?.user.id ?? null,
          session?.access_token ?? null,
          event === "SIGNED_OUT" || event === "USER_UPDATED",
        );
    });
    void supabase.auth
      .getSession()
      .then(({ data }) => {
        if (active && !authSeen)
          auth(data.session?.user.id ?? null, data.session?.access_token ?? null);
      })
      .catch(() => {
        if (active && !authSeen) hide(true, true);
      });
    const off = qc.getQueryCache().subscribe((e) => {
      if (e.query.queryKey[0] !== "couple" || e.query.queryKey[1] !== owner) return;
      if (e.type === "removed") {
        schedule(true);
        return;
      }
      if (
        e.type === "updated" &&
        ["invalidate", "fetch", "error", "setState", "success"].includes(e.action.type)
      )
        schedule();
    });
    const offline = () => hide(true);
    const online = () => schedule(true);
    const visible = () => {
      if (document.visibilityState === "visible") schedule();
      else hide();
    };
    window.addEventListener("offline", offline);
    window.addEventListener("online", online);
    document.addEventListener("visibilitychange", visible);
    const every = setInterval(() => {
      if (document.visibilityState === "visible" && navigator.onLine && !request) schedule();
    }, 8000);
    return () => {
      active = false;
      ready.current = null;
      gate.invalidate();
      gate.setBearer(null, null);
      request?.abort();
      if (timer !== undefined) clearTimeout(timer);
      clearInterval(every);
      off();
      sub.subscription.unsubscribe();
      manual.current = () => {};
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", online);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [owner, qc, gate]);
  const pin = useCallback(
    (scope: DateScope) => {
      const lease = gate.pin(scope.owner);
      return () =>
        !!lease &&
        lease() &&
        navigator.onLine &&
        document.visibilityState === "visible" &&
        sameDateScope(ready.current, scope);
    },
    [gate],
  );
  return { ...state, pin, revalidate: () => manual.current() };
}
