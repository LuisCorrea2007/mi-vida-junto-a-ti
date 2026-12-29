import { expect, test } from "bun:test";
import {
  createDateReviewRegistry,
  verifyFreshCalendarReview,
  type CalendarReviewState,
} from "./date-review";
const good: CalendarReviewState = {
  active: true,
  status: "success",
  fetchStatus: "idle",
  invalidated: false,
  dataUpdatedAt: 10,
};
test("generic marker survives SPA controller replacement and isolates actors", () => {
  const registry = createDateReviewRegistry();
  registry.mark("actor-A");
  const reentered = () => registry.has("actor-A");
  expect(reentered()).toBe(true);
  expect(registry.has("actor-B")).toBe(false);
  registry.clear("actor-B");
  expect(reentered()).toBe(true);
  registry.clear("actor-A");
  expect(reentered()).toBe(false);
});
test("calendar review requires an actual new success, never stale/offline/paused/no observers", async () => {
  for (const scenario of [
    "offline",
    "offline-after",
    "paused",
    "failed",
    "no-active",
    "no-new-result",
    "manual-optimistic",
    "invalidated",
    "account-aba",
    "success",
  ]) {
    let online = true,
      actor = true,
      refetches = 0,
      state: CalendarReviewState = { ...good };
    if (scenario === "offline") online = false;
    if (scenario === "no-active") state.active = false;
    const proved = await verifyFreshCalendarReview({
      online: () => online,
      current: () => actor,
      state: () => state,
      observedNetworkSuccess: () => scenario !== "manual-optimistic",
      refetch: async () => {
        refetches++;
        if (scenario === "failed") throw Error("network");
        if (scenario === "offline-after") online = false;
        if (scenario === "account-aba") actor = false;
        state = {
          ...good,
          dataUpdatedAt: scenario === "no-new-result" ? 10 : 11,
          fetchStatus: scenario === "paused" ? "paused" : "idle",
          invalidated: scenario === "invalidated",
        };
      },
    });
    expect(proved).toBe(scenario === "success");
    if (["offline", "no-active"].includes(scenario)) expect(refetches).toBe(0);
  }
});
