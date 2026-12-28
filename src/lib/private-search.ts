import type { QueryClient } from "@tanstack/react-query";
import { searchQueryPolicy } from "./performance-policy";

type Membership = {
  isSuccess: boolean;
  isFetchedAfterMount: boolean;
  isInvalidated: boolean;
  fetchStatus: string;
  data?: { coupleId: string | null; partnerId: string | null } | undefined;
};
type Scope = { owner: string; coupleId: string | null; partnerId: string | null };
type Mode = "todo" | "secciones" | "favoritos";

/** Only a fresh, successful membership read in the current online session may expose content. */
export function scopePrivateSearch(owner: string, membership: Membership, online: boolean): Scope | null {
  if (
    !owner || !online || !membership.isSuccess || !membership.isFetchedAfterMount || membership.isInvalidated ||
    membership.fetchStatus !== "idle" || !membership.data
  ) return null;
  const {coupleId,partnerId}=membership.data;
  if (
    (coupleId !== null && (typeof coupleId !== "string" || !coupleId)) ||
    (partnerId !== null && (typeof partnerId !== "string" || !partnerId)) ||
    (partnerId && (!coupleId || partnerId === owner))
  ) return null;
  return {owner,coupleId,partnerId};
}

export function privateSearchPolicy(scope: Scope | null, mode: Mode, raw: string, debounced: string) {
  const base=searchQueryPolicy(true,mode,raw,debounced);
  const active=scope!==null && mode!=="secciones";
  return {
    key: active
      ? ["buscar","private-v2",scope.owner,scope.coupleId,scope.partnerId,base.term] as const
      : ["buscar","private-disabled"] as const,
    enabled: active && base.enabled,
    showContent: active && base.enabled,
    term: base.term,
  };
}

/** Cancel and remove obsolete scoped (and legacy unscoped) lookup data. */
export function purgeSearchScope(qc: QueryClient, scope: Scope | null) {
  const predicate=(q:{queryKey:readonly unknown[]})=>{
    const k=q.queryKey;
    return k[0]==="buscar" && k[1]!=="private-disabled" &&
      (!scope || k[1]!=="private-v2" || k[2]!==scope.owner || k[3]!==scope.coupleId || k[4]!==scope.partnerId);
  };
  void qc.cancelQueries({predicate});
  qc.removeQueries({predicate});
}

/** Check the live membership cache at an interaction boundary, not only a rendered closure. */
export function isSearchScopeCurrent(qc: QueryClient, scope: Scope): boolean {
  const state=qc.getQueryState<{coupleId:string|null;partnerId:string|null}>(["couple",scope.owner]);
  return state?.status==="success" && state.fetchStatus==="idle" && !state.isInvalidated &&
    state.data?.coupleId===scope.coupleId && state.data?.partnerId===scope.partnerId;
}
