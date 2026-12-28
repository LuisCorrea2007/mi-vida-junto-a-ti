import type { AuthChangeEvent } from "@supabase/supabase-js";

/**
 * Supabase may emit SIGNED_IN when a tab regains focus, even if its session
 * did not change. Do not invalidate the entire query cache and router for
 * identical broadcasts. Explicit auth changes still refresh. Keep session
 * values only in this ephemeral closure (never persisted or logged).
 */
export function createAuthRefreshPolicy() {
  let last: { owner: string | null; token: string | null } | undefined;
  return (event: AuthChangeEvent, owner: string | null, token: string | null): boolean => {
    if (
      event !== "INITIAL_SESSION" &&
      event !== "SIGNED_IN" &&
      event !== "SIGNED_OUT" &&
      event !== "USER_UPDATED" &&
      event !== "PASSWORD_RECOVERY"
    ) return false;
    const duplicate =
      (event === "INITIAL_SESSION" || event === "SIGNED_IN") &&
      last?.owner === owner &&
      last.token === token;
    if (duplicate) return false;
    last = { owner, token };
    return true;
  };
}

type SearchMode = "todo" | "secciones" | "favoritos";
/**
 * Change our observer's key at input time, not when the debounce timer
 * expires. React Query can then abort the previous request immediately.
 * The debounce still controls when the next request is actually started.
 */
export function searchQueryPolicy(
  open: boolean,
  mode: SearchMode,
  raw: string,
  debounced: string,
) {
  const term = mode === "favoritos" ? "" : raw.trim();
  const active = open && mode !== "secciones";
  return {
    key: ["buscar", active ? term : null] as const,
    enabled: active && (!term || (term.length >= 2 && term === debounced)),
    term,
  };
}
