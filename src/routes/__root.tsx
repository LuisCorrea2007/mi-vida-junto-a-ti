import type { ErrorComponentProps } from "@tanstack/react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { applyAppearance, currentAppearance } from "@/lib/appearance";
import { createAccountCache } from "@/lib/account-cache";
import { get, set, del } from "idb-keyval";
import { Toaster } from "@/components/ui/sonner";
import { supabase } from "@/integrations/supabase/client";
import { recoveryFlow, markRecoveryPending, clearRecovery } from "@/lib/auth-recovery";

import appCss from "../styles.css?url";
import prismaCss from "../prisma.css?url";
import entryCss from "../entry.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="font-display text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Página no encontrada</h2>
        <p className="mt-2 text-sm text-muted-foreground">Esta página no existe o fue movida.</p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-full bg-primary px-5 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Volver al inicio
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="font-display text-xl font-semibold tracking-tight text-foreground">
          Esta página no cargó
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Algo salió mal. Puedes reintentar o volver al inicio.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-full bg-primary px-5 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Reintentar
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-full border border-input bg-background px-5 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Ir al inicio
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { name: "theme-color", content: "#eff2fb" },
      { name: "color-scheme", content: "light" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "default" },
      { name: "apple-mobile-web-app-title", content: "Nuestro Espacio" },
      { name: "mobile-web-app-capable", content: "yes" },
      { title: "Nuestro Espacio — el rincón privado de los dos" },
      {
        name: "description",
        content:
          "Notas, fotos, citas y recuerdos de pareja en un espacio privado, cálido y solo para ustedes.",
      },
      { property: "og:title", content: "Nuestro Espacio" },
      {
        property: "og:description",
        content: "Notas, fotos, citas y recuerdos de pareja en un espacio privado.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "stylesheet", href: prismaCss },
      { rel: "stylesheet", href: entryCss },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Figtree:wght@400;500;600;700&family=Fraunces:ital,opsz,wght@0,9..144,400..700;1,9..144,400..600&display=swap",
      },
      { rel: "icon", href: "/favicon.png?v=3", type: "image/png" },
      { rel: "manifest", href: "/manifest.json?v=3" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png?v=3" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="es">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        {/* Puter provides browser-side AI without a developer API key. */}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const router = useRouter();
  const [online, setOnline] = useState(true);
  useEffect(() => {
    applyAppearance(currentAppearance());
  }, []);

  useEffect(() => {
    const cache = createAccountCache(queryClient, { get, set, del });
    let authEpoch = 0;
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY" && session?.user.id) {
        markRecoveryPending(session.user.id);
        if (window.location.pathname !== "/auth")
          void router.navigate({ to: "/auth", replace: true });
      }
      if (event === "SIGNED_OUT") clearRecovery();
      // Supabase gives the session in the callback. Do not recursively call Auth here.
      if (
        event === "INITIAL_SESSION" ||
        event === "SIGNED_IN" ||
        event === "SIGNED_OUT" ||
        event === "USER_UPDATED" ||
        event === "PASSWORD_RECOVERY"
      ) {
        const epoch = ++authEpoch;
        const owner = session?.user.id ?? null;
        const restored = cache.setOwner(owner);
        if (!recoveryFlow.requested || event === "SIGNED_OUT") router.invalidate();
        // The cache restore is asynchronous. Revalidate after it finishes so a
        // quick reload cannot make a previous saved snapshot look authoritative.
        void restored.then(() => {
          if (epoch === authEpoch && owner && event !== "SIGNED_OUT")
            void queryClient.invalidateQueries();
        });
      }
    });
    return () => {
      authEpoch++;
      sub.subscription.unsubscribe();
      cache.dispose();
    };
  }, [router, queryClient]);

  // Guarda la interfaz para usarla sin internet (solo en la app publicada).
  useEffect(() => {
    if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/app-sw.js", { scope: "/" }).catch(() => {});
  }, []);

  // Aviso discreto cuando se cae la conexión.
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      {!online && (
        <div className="fixed inset-x-0 top-0 z-[60] bg-muted px-4 py-1.5 text-center text-xs text-muted-foreground">
          Sin conexión — estás viendo lo último guardado
        </div>
      )}
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <Outlet />
      <Toaster position="top-center" richColors />
    </QueryClientProvider>
  );
}
