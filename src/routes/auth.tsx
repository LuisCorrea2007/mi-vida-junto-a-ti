import { useEffect, useRef, useState } from "react";
import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, Eye, EyeOff, Loader2, LockKeyhole, Mail, X } from "lucide-react";
import { BrandMark } from "@/components/brand-mark";
import { EntryArt } from "@/components/entry-art";
import { recoveryFlow, markRecoveryPending, clearRecovery } from "@/lib/auth-recovery";
import { toast } from "sonner";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable/index";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export const Route = createFileRoute("/auth")({
  validateSearch: (search: Record<string, unknown>): { mode?: "login" | "signup" } =>
    search["mode"] === "signup" || search["mode"] === "login" ? { mode: search["mode"] } : {},
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "Entrar a Nuestro Espacio" },
      {
        name: "description",
        content: "Inicia sesión o crea la cuenta de su espacio privado de pareja.",
      },
      { property: "og:title", content: "Entrar a Nuestro Espacio" },
      { property: "og:description", content: "Accede al espacio privado de la pareja." },
    ],
  }),
  component: AuthPage,
});

const emailSchema = z.string().trim().email("Correo inválido").max(255);
const passSchema = z.string().min(8, "Mínimo 8 caracteres").max(72);
const nameSchema = z.string().trim().min(1, "Escribe un nombre").max(60);

/** Cuentas recordadas en este dispositivo (solo correo y nombre, nunca la contraseña). */
type SavedAccount = { email: string; name: string; provider: "password" | "google" };
const SAVED_KEY = "ne-saved-accounts";
const SAVED_CONSENT_KEY = "ne-saved-accounts-optin-v1";
const GOOGLE_REMEMBER_KEY = "ne-remember-google-pending";

function readSaved(): SavedAccount[] {
  try {
    if (window.localStorage.getItem(SAVED_CONSENT_KEY) !== "1") {
      window.localStorage.removeItem(SAVED_KEY);
      return [];
    }
    const raw = window.localStorage.getItem(SAVED_KEY);
    const list = raw ? (JSON.parse(raw) as SavedAccount[]) : [];
    return Array.isArray(list)
      ? list
          .filter(
            (a) =>
              a &&
              typeof a.name === "string" &&
              typeof a.email === "string" &&
              emailSchema.safeParse(a.email).success &&
              (a.provider === "password" || a.provider === "google"),
          )
          .slice(0, 4)
          .map(({ email, name, provider }) => ({ email, name, provider }))
      : [];
  } catch {
    return [];
  }
}

function rememberAccount(acc: SavedAccount) {
  try {
    const list = readSaved().filter((a) => a.email !== acc.email);
    window.localStorage.setItem(SAVED_CONSENT_KEY, "1");
    window.localStorage.setItem(SAVED_KEY, JSON.stringify([acc, ...list].slice(0, 4)));
  } catch {
    /* persistence is optional */
  }
}

function forgetAccount(email: string) {
  window.localStorage.setItem(
    SAVED_KEY,
    JSON.stringify(readSaved().filter((a) => a.email !== email)),
  );
}

function AuthPage() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [remember, setRemember] = useState(false);
  const [saved, setSaved] = useState<SavedAccount[]>([]);
  const [picked, setPicked] = useState<SavedAccount | null>(null);
  const { mode: initialMode } = Route.useSearch();
  const [mode, setMode] = useState<"login" | "signup">(
    initialMode === "signup" ? "signup" : "login",
  );
  const [showAll, setShowAll] = useState(initialMode === "signup");
  const [showReset, setShowReset] = useState(false);
  const [resetEmail, setResetEmail] = useState("");
  const [recoveryState, setRecoveryState] = useState<"normal" | "awaiting" | "verified">("normal");
  const recoveryAccount = useRef<string | null>(null);
  const recoveryIntent = useRef(false);
  useEffect(() => {
    if (initialMode === "signup") {
      setMode("signup");
      setShowAll(true);
      setPicked(null);
    } else if (initialMode === "login") {
      setMode("login");
      setShowReset(false);
    }
  }, [initialMode]);

  useEffect(() => {
    let active = true;
    setHydrated(true);
    setSaved(readSaved());
    // Keep the callback on /auth until the SDK verifies the recovery session.
    // The URL only signals intent; the trusted event enables the password form.
    const hash = new URLSearchParams(window.location.hash.slice(1));
    if (hash.get("type") === "recovery") markRecoveryPending();
    recoveryIntent.current = recoveryFlow.requested;
    recoveryAccount.current = recoveryFlow.accountId;
    if (recoveryFlow.accountId) setRecoveryState("verified");
    else if (recoveryFlow.requested) setRecoveryState("awaiting");
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === "PASSWORD_RECOVERY" && session?.user.id) {
        markRecoveryPending(session.user.id);
        recoveryIntent.current = true;
        recoveryAccount.current = session.user.id;
        setRecoveryState("verified");
        setShowReset(false);
        return;
      }
      if (event === "SIGNED_OUT") {
        recoveryAccount.current = null;
        recoveryIntent.current = false;
        clearRecovery();
        setRecoveryState("normal");
      }
      let pendingGoogle = false;
      if (event === "SIGNED_IN") {
        try {
          pendingGoogle = sessionStorage.getItem(GOOGLE_REMEMBER_KEY) === "1";
          sessionStorage.removeItem(GOOGLE_REMEMBER_KEY);
        } catch {
          /* optional */
        }
      }
      if (
        event === "SIGNED_IN" &&
        pendingGoogle &&
        session?.user.email &&
        session.user.app_metadata["provider"] === "google" &&
        !recoveryIntent.current
      ) {
        const meta = session.user.user_metadata as { name?: string; full_name?: string };
        rememberAccount({
          email: session.user.email,
          name: meta.name ?? meta.full_name ?? session.user.email.split("@")[0]!,
          provider: session.user.app_metadata["provider"] === "google" ? "google" : "password",
        });
      }
    });
    supabase.auth.getSession().then(({ data }) => {
      if (active && data.session && !recoveryFlow.requested && !recoveryFlow.accountId)
        void navigate({ to: "/panel", replace: true });
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, [navigate]);

  async function finishRecovery(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!recoveryAccount.current || loading) return;
    const form = new FormData(e.currentTarget);
    const password = passSchema.safeParse(form.get("password"));
    if (!password.success || password.data !== form.get("confirm-password")) {
      toast.error("Las contraseñas deben coincidir y tener al menos 8 caracteres");
      return;
    }
    setLoading(true);
    try {
      const current = await supabase.auth.getUser();
      if (current.error || current.data.user?.id !== recoveryAccount.current) {
        setRecoveryState("awaiting");
        recoveryAccount.current = null;
        recoveryFlow.accountId = null;
        toast.error("Enlace no válido o sesión diferente");
        return;
      }
      const { error } = await supabase.auth.updateUser({ password: password.data });
      if (error) {
        toast.error("No pudimos actualizar tu contraseña. Inténtalo nuevamente.");
        return;
      }
      recoveryAccount.current = null;
      recoveryIntent.current = false;
      clearRecovery();
      toast.success("Contraseña actualizada");
      void navigate({ to: "/panel", replace: true });
    } catch {
      toast.error("No pudimos conectar. Intenta de nuevo.");
    } finally {
      setLoading(false);
    }
  }

  function requestAnotherLink() {
    recoveryAccount.current = null;
    recoveryIntent.current = true;
    recoveryFlow.accountId = null;
    markRecoveryPending();
    setRecoveryState("normal");
    setResetEmail("");
    setShowReset(true);
  }

  async function signInWith(email: string, password: string) {
    if (!passSchema.safeParse(password).success) {
      toast.error("Mínimo 8 caracteres");
      return;
    }
    setLoading(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        toast.error("Contraseña incorrecta");
        return;
      }
      clearRecovery();
      void navigate({ to: "/panel", replace: true });
    } catch {
      toast.error("No pudimos conectar. Intenta de nuevo.");
    } finally {
      setLoading(false);
    }
  }

  async function signIn(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const email = emailSchema.safeParse(form.get("email"));
    const password = passSchema.safeParse(form.get("password"));
    if (!email.success) {
      toast.error(email.error.issues[0]!.message);
      return;
    }
    if (!password.success) {
      toast.error(password.error.issues[0]!.message);
      return;
    }

    setLoading(true);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.data,
        password: password.data,
      });
      if (error || !data.user) {
        toast.error("No pudimos entrar: revisa el correo y la contraseña");
        return;
      }
      const meta = data.user.user_metadata as { name?: string };
      if (remember)
        rememberAccount({
          email: email.data,
          name: meta.name ?? email.data.split("@")[0]!,
          provider: "password",
        });
      clearRecovery();
      void navigate({ to: "/panel", replace: true });
    } catch {
      toast.error("No pudimos conectar. Intenta de nuevo.");
    } finally {
      setLoading(false);
    }
  }

  async function signUp(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const name = nameSchema.safeParse(form.get("name"));
    const email = emailSchema.safeParse(form.get("email"));
    const password = passSchema.safeParse(form.get("password"));
    if (!name.success) {
      toast.error(name.error.issues[0]!.message);
      return;
    }
    if (!email.success) {
      toast.error(email.error.issues[0]!.message);
      return;
    }
    if (!password.success) {
      toast.error(password.error.issues[0]!.message);
      return;
    }

    setLoading(true);
    try {
      const { data, error } = await supabase.auth.signUp({
        email: email.data,
        password: password.data,
        options: { data: { name: name.data }, emailRedirectTo: `${window.location.origin}/panel` },
      });
      if (error) {
        toast.error("No pudimos crear la cuenta. Revisa los datos e inténtalo de nuevo.");
        return;
      }
      if (data.session) {
        if (remember) rememberAccount({ email: email.data, name: name.data, provider: "password" });
        toast.success("Cuenta creada");
        void navigate({ to: "/panel", replace: true });
      } else {
        toast.success("Cuenta creada. Revisa tu bandeja para confirmar el correo antes de entrar.");
        setMode("login");
        setShowAll(true);
      }
    } catch {
      toast.error("No pudimos conectar. Intenta de nuevo.");
    } finally {
      setLoading(false);
    }
  }

  async function google() {
    setLoading(true);
    try {
      if (remember) sessionStorage.setItem(GOOGLE_REMEMBER_KEY, "1");
      else sessionStorage.removeItem(GOOGLE_REMEMBER_KEY);
    } catch {
      /* optional */
    }
    const result = await lovable.auth.signInWithOAuth("google", {
      redirect_uri: window.location.origin,
    });
    if (result.error) {
      try {
        sessionStorage.removeItem(GOOGLE_REMEMBER_KEY);
      } catch {
        /* optional */
      }
      setLoading(false);
      toast.error("No pudimos conectar con Google");
      return;
    }
    if (result.redirected) return;
    navigate({ to: "/panel", replace: true });
  }

  async function reset(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const parsed = emailSchema.safeParse(resetEmail);
    if (!parsed.success) {
      toast.error("Correo inválido");
      return;
    }
    setLoading(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(parsed.data, {
        redirectTo: `${window.location.origin}/auth`,
      });
      if (error) {
        toast.error("No pudimos solicitar el enlace. Intenta de nuevo.");
        return;
      }
      toast.success("Si la cuenta existe, recibirás un enlace para restablecer tu contraseña");
      setShowReset(false);
    } catch {
      toast.error("No pudimos conectar. Intenta de nuevo.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="entry-page entry-auth">
      <header className="entry-nav">
        <Link to="/" className="entry-wordmark" aria-label="Nuestro Espacio · Inicio">
          <BrandMark size={43} />
          <span>
            Nuestro Espacio<small>Solo para ustedes</small>
          </span>
        </Link>
        <Link to="/" className="entry-header-link entry-back">
          <ArrowLeft size={16} /> <span>Volver al inicio</span>
        </Link>
      </header>
      <main className="entry-auth-layout">
        <aside className="entry-auth-aside" aria-label="Nuestro Espacio">
          <span className="entry-eyebrow">
            <LockKeyhole size={14} /> UN ESPACIO PARA DOS
          </span>
          <h2>
            Hoy también es parte
            <br />
            <em>de su historia.</em>
          </h2>
          <p>Regresen a sus notas, recuerdos y planes. Todo lo que comparten, en un solo lugar.</p>
          <EntryArt compact />
        </aside>
        <section className="entry-auth-card" data-entry-auth="true">
          <div className="entry-auth-heading">
            <span className="entry-auth-mini">
              <BrandMark size={48} />
            </span>
            <span className="entry-auth-kicker">SU ESPACIO ESTÁ AQUÍ</span>
            <h1>
              {recoveryState === "verified"
                ? "Crea una nueva contraseña"
                : recoveryState === "awaiting"
                  ? "Verifica tu enlace"
                  : showReset
                    ? "Recupera tu acceso"
                    : picked
                      ? "Qué bueno tenerte de vuelta"
                      : mode === "signup" && (showAll || saved.length === 0)
                        ? "Creen su espacio"
                        : "Bienvenidos de vuelta"}
            </h1>
            <p>
              {recoveryState === "verified"
                ? "El enlace está verificado. Define tu nueva contraseña."
                : recoveryState === "awaiting"
                  ? "Si el enlace no funciona, pide uno nuevo."
                  : showReset
                    ? "Solicita un enlace de recuperación para tu cuenta."
                    : "Entren a su historia o empiecen un nuevo capítulo."}
            </p>
          </div>
          {recoveryState === "verified" ? (
            <form method="post" onSubmit={finishRecovery} className="entry-form">
              <div className="space-y-2">
                <Label htmlFor="re-new">Nueva contraseña</Label>
                <PasswordField id="re-new" autoComplete="new-password" minLength={8} required />
              </div>
              <div className="space-y-2">
                <Label htmlFor="re-confirm">Confirmar contraseña</Label>
                <PasswordField
                  id="re-confirm"
                  name="confirm-password"
                  autoComplete="new-password"
                  minLength={8}
                  required
                />
              </div>
              <Button
                type="submit"
                className="entry-primary w-full"
                disabled={!hydrated || loading}
              >
                {loading && <Loader2 className="size-4 animate-spin" />} Actualizar contraseña
              </Button>
            </form>
          ) : recoveryState === "awaiting" ? (
            <div className="entry-form" role="status">
              <p className="entry-field-hint">
                Esperando la verificación del enlace de recuperación.
              </p>
              <Button className="entry-secondary w-full" onClick={requestAnotherLink}>
                Solicitar nuevo enlace
              </Button>
            </div>
          ) : showReset ? (
            <form method="post" onSubmit={reset} className="entry-form">
              <div className="space-y-2">
                <Label htmlFor="reset-email">Correo de tu cuenta</Label>
                <Input
                  id="reset-email"
                  type="email"
                  autoComplete="email"
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                  placeholder="tu@email.com"
                  required
                />
              </div>
              <Button
                type="submit"
                className="entry-primary w-full"
                disabled={!hydrated || loading}
              >
                {loading ? <Loader2 className="size-4 animate-spin" /> : <Mail size={18} />} Enviar
                enlace
              </Button>
              <button
                className="entry-text-button"
                type="button"
                onClick={() => {
                  setShowReset(false);
                  clearRecovery();
                  recoveryIntent.current = false;
                }}
                disabled={!hydrated || loading}
              >
                Volver a entrar
              </button>
            </form>
          ) : saved.length > 0 && !showAll ? (
            picked ? (
              <form
                method="post"
                className="entry-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  const fd = new FormData(e.currentTarget);
                  void signInWith(picked.email, String(fd.get("password") ?? ""));
                }}
              >
                <div className="entry-saved-person">
                  <div className="entry-avatar">{picked.name.charAt(0).toUpperCase()}</div>
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{picked.name}</p>
                    <p className="truncate text-sm text-muted-foreground">{picked.email}</p>
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="pk-pass">Contraseña</Label>
                  <PasswordField id="pk-pass" autoComplete="current-password" autoFocus required />
                </div>
                <Button
                  type="submit"
                  className="w-full entry-primary"
                  disabled={!hydrated || loading}
                >
                  {loading && <Loader2 className="size-4 animate-spin" />} Entrar{" "}
                  <ArrowRight size={18} />
                </Button>
                <button
                  type="button"
                  className="entry-text-button"
                  onClick={() => setPicked(null)}
                  disabled={!hydrated || loading}
                >
                  Elegir otra cuenta
                </button>
              </form>
            ) : (
              <div className="entry-form">
                <p className="entry-saved-label">Cuentas recordadas en este dispositivo</p>
                {saved.map((acc) => (
                  <div className="entry-account-row" key={acc.email}>
                    <button
                      type="button"
                      className="entry-account-button"
                      disabled={!hydrated || loading}
                      onClick={() => (acc.provider === "google" ? void google() : setPicked(acc))}
                    >
                      <span className="entry-avatar">{acc.name.charAt(0).toUpperCase()}</span>
                      <span className="min-w-0 flex-1 text-left">
                        <strong className="block truncate">{acc.name}</strong>
                        <small className="block truncate">
                          {acc.email}
                          {acc.provider === "google" ? " · Google" : ""}
                        </small>
                      </span>
                      <ArrowRight size={17} />
                    </button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Olvidar cuenta"
                      onClick={() => {
                        forgetAccount(acc.email);
                        setSaved(readSaved());
                      }}
                      disabled={!hydrated || loading}
                    >
                      <X size={17} />
                    </Button>
                  </div>
                ))}
                <button
                  type="button"
                  className="entry-text-button"
                  onClick={() => {
                    setShowAll(true);
                    setMode("login");
                  }}
                >
                  Usar otra cuenta o crear una nueva
                </button>
              </div>
            )
          ) : (
            <div>
              <Tabs
                value={mode}
                onValueChange={(v) => {
                  if (v === "login" || v === "signup") setMode(v);
                }}
              >
                <TabsList className="entry-tabs grid w-full grid-cols-2" aria-label="Acceso">
                  <TabsTrigger value="login" disabled={!hydrated || loading}>
                    Entrar
                  </TabsTrigger>
                  <TabsTrigger value="signup" disabled={!hydrated || loading}>
                    Crear cuenta
                  </TabsTrigger>
                </TabsList>
                <TabsContent value="login" className="entry-tab-panel">
                  <form method="post" onSubmit={signIn} className="entry-form">
                    <div className="space-y-2">
                      <Label htmlFor="li-email">Correo</Label>
                      <Input
                        id="li-email"
                        name="email"
                        type="email"
                        autoComplete="email"
                        placeholder="tu@email.com"
                        required
                      />
                    </div>
                    <div className="space-y-2">
                      <div className="entry-label-row">
                        <Label htmlFor="li-pass">Contraseña</Label>
                        <button
                          type="button"
                          className="entry-text-button entry-forgot"
                          disabled={!hydrated || loading}
                          onClick={() => {
                            setResetEmail("");
                            setShowReset(true);
                          }}
                        >
                          Olvidé mi contraseña
                        </button>
                      </div>
                      <PasswordField id="li-pass" autoComplete="current-password" required />
                    </div>
                    <Button
                      type="submit"
                      className="w-full entry-primary"
                      disabled={!hydrated || loading}
                    >
                      {loading && <Loader2 className="size-4 animate-spin" />} Entrar{" "}
                      <ArrowRight size={18} />
                    </Button>
                  </form>
                </TabsContent>
                <TabsContent value="signup" className="entry-tab-panel">
                  <form method="post" onSubmit={signUp} className="entry-form">
                    <div className="space-y-2">
                      <Label htmlFor="su-name">¿Cómo te llamamos?</Label>
                      <Input
                        id="su-name"
                        name="name"
                        autoComplete="given-name"
                        placeholder="Tu nombre"
                        maxLength={60}
                        required
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="su-email">Correo</Label>
                      <Input
                        id="su-email"
                        name="email"
                        type="email"
                        autoComplete="email"
                        placeholder="tu@email.com"
                        required
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="su-pass">Contraseña</Label>
                      <PasswordField
                        id="su-pass"
                        autoComplete="new-password"
                        minLength={8}
                        required
                      />
                      <p className="entry-field-hint">Mínimo 8 caracteres.</p>
                    </div>
                    <Button
                      type="submit"
                      className="w-full entry-primary"
                      disabled={!hydrated || loading}
                    >
                      {loading && <Loader2 className="size-4 animate-spin" />} Crear cuenta{" "}
                      <ArrowRight size={18} />
                    </Button>
                  </form>
                </TabsContent>
              </Tabs>
              <label className="mt-3 flex min-w-0 items-start gap-3 rounded-xl border border-border/60 p-3 text-sm">
                <input
                  type="checkbox"
                  checked={remember}
                  disabled={!hydrated || loading}
                  onChange={(e) => setRemember(e.target.checked)}
                  className="mt-1 size-4 shrink-0"
                />
                <span>
                  Recordar mi nombre y correo en este navegador{" "}
                  <small className="block text-muted-foreground">
                    Solo para dispositivos personales. Nunca guardamos tu contraseña aquí.
                  </small>
                </span>
              </label>
              <div className="entry-divider">
                <span />o continuar con
                <span />
              </div>
              <Button
                variant="outline"
                className="entry-google w-full"
                onClick={google}
                disabled={!hydrated || loading}
              >
                <span className="entry-google-letter" aria-hidden="true">
                  G
                </span>{" "}
                Continuar con Google
              </Button>
              {saved.length > 0 && (
                <button
                  type="button"
                  className="entry-text-button entry-choose"
                  onClick={() => {
                    setShowAll(false);
                    setPicked(null);
                    setMode("login");
                  }}
                >
                  Elegir cuenta recordada
                </button>
              )}
            </div>
          )}
          <p className="entry-privacy">
            <LockKeyhole size={15} /> Tu acceso y tus recuerdos permanecen en tu espacio.
          </p>
        </section>
      </main>
      <footer className="entry-auth-footer">Nuestro Espacio · Hecho para ustedes dos.</footer>
    </div>
  );
}

function PasswordField({
  id,
  name = "password",
  autoComplete,
  autoFocus,
  required,
  minLength,
}: {
  id: string;
  name?: string;
  autoComplete: string;
  autoFocus?: boolean;
  required?: boolean;
  minLength?: number;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="entry-password">
      <Input
        id={id}
        name={name}
        type={visible ? "text" : "password"}
        autoComplete={autoComplete}
        autoFocus={autoFocus}
        required={required}
        minLength={minLength}
        placeholder="••••••••"
      />
      <button
        type="button"
        aria-label={visible ? "Ocultar contraseña" : "Mostrar contraseña"}
        aria-pressed={visible}
        className="entry-password-button"
        onClick={() => setVisible((v) => !v)}
      >
        {visible ? <EyeOff size={19} /> : <Eye size={19} />}
      </button>
    </div>
  );
}
