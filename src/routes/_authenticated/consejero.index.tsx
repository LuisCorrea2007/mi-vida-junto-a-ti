import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/consejero/")({
  beforeLoad: () => {
    throw redirect({ to: "/panel", replace: true });
  },
});
