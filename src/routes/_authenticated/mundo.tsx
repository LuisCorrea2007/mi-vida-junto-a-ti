import { createFileRoute, redirect } from "@tanstack/react-router";

// Legacy bookmarks lead to Juntos. The retro center is intentionally retired.
// Do not clear any device storage or historical user data during navigation.
export const Route = createFileRoute("/_authenticated/mundo")({
  beforeLoad: () => { throw redirect({ to: "/juntos", replace: true }); },
});
