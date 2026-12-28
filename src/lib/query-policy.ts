import { QueryClient } from "@tanstack/react-query";

/** Queries may use live memory offline, but writes must fail promptly rather
 * than silently queue a mutation that surprises the user on reconnection.
 * Features that implement a checked/idempotent retry own that retry explicitly. */
export function createPrivateQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { staleTime: 30_000, retry: 1 },
      mutations: { networkMode: "always", retry: 0 },
    },
  });
}
