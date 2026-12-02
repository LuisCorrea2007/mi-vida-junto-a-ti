import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/consejero/$id")({
  beforeLoad: () => {
    throw redirect({ to: "/panel", replace: true });
  },
});
