import type { QueryClient } from "@tanstack/react-query";
export const LEGACY_CACHE_KEY = "REACT_QUERY_OFFLINE_CACHE";
export const accountCacheKey = (owner: string) => "ne-private-query-v2:" + owner;
export const privateVaultKey = (owner: string) => "ne-private-vault-v1:" + owner;
type Storage = { keys: () => Promise<IDBValidKey[]>; del: (key: string) => Promise<unknown> };

/** Private query results never persist. Existing plaintext snapshots are removed
 * across all identities on first load; only an explicitly encrypted vault for
 * the current account may survive reload. Logout/switch clears live queries and
 * removes vaults. Never hydrate unverified data from storage. */
export function createAccountCache(queryClient: QueryClient, storage: Storage, _delay = 500) {
  let owner: string | null | undefined,
    disposed = false,
    chain = Promise.resolve<unknown>(undefined);
  function setOwner(next: string | null) {
    if (disposed || owner === next) return chain;
    const previous = owner;
    owner = next;
    void queryClient.cancelQueries();
    queryClient.clear();
    chain = chain
      .then(async () => {
        // Only the initial authenticated identity may retain its encrypted vault.
        // Every subsequent owner change purges every vault, including rapid A→B→A.
        const allowed = previous === undefined && next !== null && owner === next ? next : null;
        const keys = await storage.keys();
        await Promise.all(
          keys
            .filter(
              (key): key is string =>
                typeof key === "string" &&
                (key === LEGACY_CACHE_KEY ||
                  key.startsWith(accountCacheKey("")) ||
                  (key.startsWith(privateVaultKey("")) &&
                    (key !== privateVaultKey(allowed ?? "") || !allowed))),
            )
            .map((key) => storage.del(key)),
        );
      })
      .catch(() => undefined);
    return chain;
  }
  async function flush() {
    await chain;
  }
  function dispose() {
    disposed = true;
  }
  return { setOwner, flush, dispose };
}
