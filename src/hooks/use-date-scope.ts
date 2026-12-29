import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { readDateScope } from "@/lib/date-planner-data";
import { createDateEpoch, createDateScopeLease, DATE_SCOPE_LEASE_MS, advanceDateFormGeneration, sameDateScope, type DateScope } from "@/lib/date-scope";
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
 * form is hidden on explicit invalidation, expiry or changed generation.
 * Ordinary matching verification renews a short lease without aborting a read.
 */
export function useDateScope(owner: string) {
  const qc = useQueryClient();
  const gate = useRef(createDateEpoch()).current;
  const scopeLease = useRef(createDateScopeLease()).current;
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
      timer: ReturnType<typeof setTimeout> | undefined,
      expiry: ReturnType<typeof setTimeout> | undefined;
    const hide = (clear = false, error = false) => {
      scopeLease.clear();
      if(expiry!==undefined){clearTimeout(expiry);expiry=undefined;}
      gate.invalidate();
      request?.abort();
      if (active)
        setState((s) => ({
          ...s,
          scope: clear ? null : s.scope,
          authGeneration:advanceDateFormGeneration(s.authGeneration,clear),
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
      const timeout=setTimeout(()=>{if(active&&request===next)hide(true,true);},7000);
      try {
        const scope = await readDateScope(owner, next.signal);
        if (!active || next.signal.aborted || !lease()) return;
        // Exact matching generation refresh keeps active reads alive; a
        // changed or expired generation invalidates every captured operation.
        const changed=scopeLease.renew(scope);
        if(changed)gate.invalidate();
        setState((s) => ({ ...s, scope, ready: true, error: false, online: true, authGeneration:s.authGeneration+(changed?1:0) }));
        if(expiry!==undefined)clearTimeout(expiry);
        expiry=setTimeout(()=>schedule(true),DATE_SCOPE_LEASE_MS);
      } catch {
        if (active && !next.signal.aborted && lease()) {
          hide(true,true);
        }
      } finally {
        clearTimeout(timeout);
        if (request === next) request = null;
      }
    }
    function schedule(clear = false, destructive=true) {
      if(destructive)hide(clear);
      else if(request||timer!==undefined)return; // deduplicate ordinary signals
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
      if(e.type!=="updated")return;
      const action=e.action.type;
      if(action==="invalidate"||action==="error"||action==="setState"){schedule();return;}
      if(action==="success"){
        const previous=scopeLease.current();
        const snapshot=e.query.state.data as {coupleId?:string|null;partnerId?:string|null}|undefined;
        // Ordinary global fetch/success cannot invalidate a read on its own,
        // but a known different actor pair is an explicit revocation signal.
        if(previous&&(!snapshot||snapshot.coupleId!==previous.coupleId||snapshot.partnerId!==previous.partnerId)){
          schedule(true);return;
        }
      }
      if(action==="fetch"||action==="success")schedule(false,false);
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
      if (document.visibilityState === "visible" && navigator.onLine && !request) schedule(false,false);
    }, 8000);
    return () => {
      active = false;
      scopeLease.clear();
      gate.invalidate();
      gate.setBearer(null, null);
      request?.abort();
      if (timer !== undefined) clearTimeout(timer);
      if(expiry!==undefined)clearTimeout(expiry);
      clearInterval(every);
      off();
      sub.subscription.unsubscribe();
      manual.current = () => {};
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", online);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [owner, qc, gate, scopeLease]);
  const pin = useCallback(
    (scope: DateScope) => {
      const lease = gate.pin(scope.owner);
      return () =>
        !!lease &&
        lease() &&
        navigator.onLine &&
        document.visibilityState === "visible" &&
        sameDateScope(scopeLease.current(), scope);
    },
    [gate,scopeLease],
  );
  return { ...state, pin, revalidate: () => manual.current() };
}
