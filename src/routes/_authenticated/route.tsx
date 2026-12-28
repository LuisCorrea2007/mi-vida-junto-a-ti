import { useEffect, useState } from "react";
import { createFileRoute, Outlet, useNavigate } from "@tanstack/react-router";
import { Loader2, WifiOff } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/app-shell";
import { VisualAppearanceProvider } from "@/components/visual-appearance-provider";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  component: AuthGate,
});

function AuthGate() {
  const navigate = useNavigate();
  const [state, setState] = useState<{
    owner: string | null;
    status: "checking" | "ready" | "offline";
  }>({ owner: null, status: "checking" });
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true,
      generation = 0,
      verified: string | null = null,
      pending: ReturnType<typeof setTimeout> | undefined;
    async function validate(expected?: string) {
      const epoch = ++generation;
      setState({ owner: null, status: "checking" });
      try {
        const { data, error } = await supabase.auth.getUser();
        if (!active || epoch !== generation) return;
        if (error || !data.user || (expected && expected !== data.user.id)) {
          verified = null;
          if (!navigator.onLine || error?.name === "AuthRetryableFetchError") {
            setState({ owner: null, status: "offline" });
            return;
          }
          void navigate({ to: "/auth", replace: true });
          return;
        }
        verified = data.user.id;
        setState({ owner: verified, status: "ready" });
      } catch {
        if (active && epoch === generation) {
          verified = null;
          setState({ owner: null, status: "offline" });
        }
      }
    }
    void validate();
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT" || (!session && event === "INITIAL_SESSION")) {
        generation++;
        verified = null;
        if (pending) clearTimeout(pending);
        setState({ owner: null, status: "checking" });
        void navigate({ to: "/auth", replace: true });
      } else if (
        session?.user.id &&
        (event === "SIGNED_IN" || event === "INITIAL_SESSION" || event === "USER_UPDATED") &&
        verified !== session.user.id
      ) {
        generation++;
        setState({ owner: null, status: "checking" });
        if (pending) clearTimeout(pending);
        // Supabase locks auth operations during this callback.
        const id = session.user.id;
        pending = setTimeout(() => {
          void validate(id);
        }, 0);
      }
    });
    const online = () => {
      if (!verified) void validate();
    };
    window.addEventListener("online", online);
    return () => {
      active = false;
      generation++;
      if (pending) clearTimeout(pending);
      window.removeEventListener("online", online);
      sub.subscription.unsubscribe();
    };
  }, [navigate, retry]);

  if (state.status === "offline")
    return (
      <main className="flex min-h-screen items-center justify-center bg-background p-5 text-center">
        <div className="surface max-w-md space-y-4 p-6">
          <WifiOff className="mx-auto size-8 text-primary" aria-hidden="true" />
          <h1 className="font-display text-xl font-semibold">No podemos comprobar tu sesión</h1>
          <p className="text-sm text-muted-foreground">
            Por privacidad, inicia tu sesión con Internet antes de consultar tus datos. La copia
            cifrada se puede abrir desde Ajustes mientras tu sesión esté activa.
          </p>
          <button
            className="rounded-full bg-primary px-5 py-2 text-primary-foreground"
            onClick={() => setRetry((n) => n + 1)}
          >
            Reintentar
          </button>
        </div>
      </main>
    );
  if (state.status !== "ready" || !state.owner)
    return (
      <div
        role="status"
        aria-label="Comprobando sesión"
        className="flex min-h-screen items-center justify-center bg-background"
      >
        <Loader2 className="size-6 animate-spin text-primary" />
      </div>
    );
  return (
    <VisualAppearanceProvider key={state.owner} owner={state.owner}>
      <AppShell>
        <Outlet />
      </AppShell>
    </VisualAppearanceProvider>
  );
}
