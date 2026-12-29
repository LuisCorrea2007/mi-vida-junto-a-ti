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
import { createReleaseChecker, RECONNECT_BACKOFF } from "@/lib/release-update";
import { createWorkerRefresh, registerAppWorker } from "@/lib/worker-update";
import { createAuthRefreshPolicy } from "@/lib/performance-policy";
import { createAccountCache } from "@/lib/account-cache";
import { keys, del } from "idb-keyval";
import { reconcilePushOwner } from "@/lib/notify";
import { Toaster } from "@/components/ui/sonner";
import { supabase } from "@/integrations/supabase/client";
import { recoveryFlow, markRecoveryPending, clearRecovery } from "@/lib/auth-recovery";

import appCss from "../styles.css?url";
import fontsCss from "../fonts.css?url";
import prismaCss from "../prisma.css?url";
import nocturnaCss from "../nocturna.css?url";
import entryCss from "../entry.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import bootRecovery from "../lib/boot-recovery.js?raw";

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
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex items-center justify-center rounded-full border border-input bg-background px-5 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Actualizar aplicación
          </button>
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
      { name: "ne-app-release", content: import.meta.env.VITE_APP_RELEASE },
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
      { rel: "stylesheet", href: nocturnaCss },
      { rel: "stylesheet", href: entryCss },
      { rel: "stylesheet", href: fontsCss },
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
        <script dangerouslySetInnerHTML={{ __html: bootRecovery }} />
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
  const [reconnected, setReconnected] = useState(false);
  const [newRelease, setNewRelease] = useState(false);
  useEffect(() => {
    document.documentElement.dataset["neBootReady"] = "1";
    window.dispatchEvent(new Event("ne:boot-ready"));
    applyAppearance(currentAppearance());
    // Old versions automatically remembered email/name; keep only explicit consent.
    try {
      if (localStorage.getItem("ne-saved-accounts-optin-v1") !== "1")
        localStorage.removeItem("ne-saved-accounts");
    } catch {
      /* optional storage */
    }
  }, []);

  useEffect(() => {
    const cache = createAccountCache(queryClient, { keys, del });
    let authEpoch = 0;
    const acceptRefresh = createAuthRefreshPolicy();
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY" && session?.user.id) {
        markRecoveryPending(session.user.id);
        if (window.location.pathname !== "/auth")
          void router.navigate({ to: "/auth", replace: true });
      }
      if (event === "SIGNED_OUT") clearRecovery();
      // Supabase gives the session in the callback. Do not recursively call Auth here.
      if (acceptRefresh(event, session?.user.id ?? null, session?.access_token ?? null)) {
        const epoch = ++authEpoch;
        const owner = session?.user.id ?? null;
        const cleaned = cache.setOwner(owner);
        reconcilePushOwner(owner);
        if (!recoveryFlow.requested || event === "SIGNED_OUT") router.invalidate();
        // Local cleanup is asynchronous, but no private state is hydrated.
        void cleaned.then(() => {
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

  useEffect(() => {
    if (!import.meta.env.PROD) return;
    const controller = new AbortController();
    const eligible = () => !controller.signal.aborted && document.visibilityState==="visible" && navigator.onLine;
    const refreshWorker="serviceWorker" in navigator?createWorkerRefresh({
      now:()=>performance.now(),eligible,register:registerAppWorker,
    }):null;
    // Recover stale script registrations on app launch without forcing a
    // page reload. User-auth state and unsaved form data remain untouched.
    void refreshWorker?.("launch");
    const check = createReleaseChecker(import.meta.env.VITE_APP_RELEASE, {
      now: Date.now,
      fetch: (url, init) => window.fetch(url, init),
    });
    const checkVisible = (reconnect = false) => {
      if (eligible()) {
        void refreshWorker?.(reconnect?"reconnect":"visible");
        void check(controller.signal, reconnect).then((updated) => {
          if (updated && !controller.signal.aborted) {
            void refreshWorker?.("release");
            setNewRelease(true);
          }
        });
      }
    };
    const visible = () => checkVisible();
    let reconnectTimer: number | undefined;
    const clearReconnect = () => {
      if (reconnectTimer !== undefined) window.clearTimeout(reconnectTimer);
      reconnectTimer = undefined;
    };
    const reconnect = () => {
      clearReconnect();
      checkVisible(true);
      // A fetch just interrupted by a disconnect gets one bounded retry.
      reconnectTimer = window.setTimeout(() => checkVisible(true), RECONNECT_BACKOFF);
    };
    const timer = window.setTimeout(visible, 30_000);
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("focus", visible);
    window.addEventListener("pageshow", visible);
    window.addEventListener("online", reconnect);
    window.addEventListener("offline", clearReconnect);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      clearReconnect();
      window.removeEventListener("online", reconnect);
      window.removeEventListener("offline", clearReconnect);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("focus", visible);
      window.removeEventListener("pageshow", visible);
    };
  }, []);

  // Aviso discreto cuando se cae la conexión.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const offline = () => {
      setOnline(false);
      setReconnected(false);
      if (timer) clearTimeout(timer);
    };
    const reconnect = () => {
      setOnline(true);
      setReconnected(true);
      void queryClient.invalidateQueries();
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setReconnected(false), 4000);
    };
    setOnline(navigator.onLine);
    window.addEventListener("online", reconnect);
    window.addEventListener("offline", offline);
    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener("online", reconnect);
      window.removeEventListener("offline", offline);
    };
  }, [queryClient]);

  return (
    <QueryClientProvider client={queryClient}>
      {(!online || reconnected) && (
        <div
          role="status"
          aria-live="polite"
          className="sticky top-0 z-[60] border-b bg-background px-4 py-2 text-center text-sm text-foreground"
        >
          {!online
            ? "Sin conexión. Puedes ver lo que ya abriste en esta sesión; los cambios requieren Internet."
            : "Conexión recuperada. Actualizando los datos…"}
        </div>
      )}
      {newRelease && online && (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-wrap items-center justify-center gap-2 border-b bg-background px-4 py-2 text-center text-sm text-foreground"
        >
          <span>Nueva versión disponible. Guarda los cambios antes de actualizar.</span>
          <button
            type="button"
            className="min-h-11 rounded-full bg-primary px-4 py-2 text-primary-foreground"
            onClick={() => window.location.reload()}
          >
            Actualizar aplicación
          </button>
          <button
            type="button"
            className="min-h-11 rounded-full px-3 py-2"
            onClick={() => setNewRelease(false)}
          >
            Más tarde
          </button>
        </div>
      )}
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <Outlet />
      <Toaster position="top-center" richColors />
    </QueryClientProvider>
  );
}
