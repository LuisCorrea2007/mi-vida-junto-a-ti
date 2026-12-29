/** Generic actor-scoped memory latch only. No draft, event ID, bearer, persisted storage
 * or private record. New controller/route mounts reuse the same SPA module. */
export function createDateReviewRegistry() {
  const pending = new Set<string>();
  return {
    mark(owner: string) {
      if (owner) pending.add(owner);
    },
    clear(owner: string) {
      pending.delete(owner);
    },
    has(owner: string) {
      return pending.has(owner);
    },
  };
}
export const dateReviewRegistry = createDateReviewRegistry();
export type CalendarReviewState = {
  active: boolean;
  status: string;
  fetchStatus: string;
  invalidated: boolean;
  dataUpdatedAt: number;
};
export async function verifyFreshCalendarReview(deps: {
  online: () => boolean;
  current: () => boolean;
  state: () => CalendarReviewState | null;
  refetch: () => Promise<unknown>;
  observedNetworkSuccess: () => boolean;
}) {
  const before = deps.state();
  if (!deps.online() || !deps.current() || !before?.active) return false;
  try {
    await deps.refetch();
  } catch {
    return false;
  }
  const after = deps.state();
  return (
    !!after &&
    deps.online() &&
    deps.current() &&
    deps.observedNetworkSuccess() &&
    after.active &&
    after.status === "success" &&
    after.fetchStatus === "idle" &&
    !after.invalidated &&
    after.dataUpdatedAt > before.dataUpdatedAt
  );
}
