import { useEffect, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BellRing,
  CalendarHeart,
  Check,
  Copy,
  HeartHandshake,
  Loader2,
  LogOut,
  Smartphone,
  Upload,
} from "lucide-react";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useMyProfile, useProfiles } from "@/hooks/use-profiles";
import { useCouple } from "@/hooks/use-couple";
import { compressImage, uploadMedia, useSignedUrl, validateImage } from "@/lib/media";
import {
  disablePush,
  enablePush,
  pushEnabled,
  pushSupported,
  readPushPreference,
  updatePushPreference,
  reconcilePushOwner,
} from "@/lib/notify";
import { AppearanceSettings } from "@/components/appearance-settings";
import { PrivateBackupSettings } from "@/components/private-backup-settings";
import { pushCategories, type PushPreference } from "@/lib/notification-privacy";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

export const Route = createFileRoute("/_authenticated/ajustes")({
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "Ajustes — Nuestro Espacio" },
      {
        name: "description",
        content: "Perfil, foto y fecha de aniversario de su espacio compartido.",
      },
      { property: "og:title", content: "Ajustes — Nuestro Espacio" },
      { property: "og:description", content: "Configuración del espacio de pareja." },
    ],
  }),
  component: SettingsPage,
});

function SettingsPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const { data: profile } = useMyProfile(user?.id);
  const { data: avatar } = useSignedUrl(profile?.avatar_url);
  const [form, setForm] = useState({ name: "", anniversary: "", location: "" });
  const [busy, setBusy] = useState(false);
  const [joinCode, setJoinCode] = useState("");
  const [copied, setCopied] = useState(false);
  const [invite, setInvite] = useState("");
  const [issuingInvite, setIssuingInvite] = useState(false);
  const { data: couple } = useCouple(user?.id);
  const { data: profiles } = useProfiles();
  const partner = profiles?.find((p) => p.id === couple?.partnerId);

  const createSpace = useMutation({
    mutationFn: async () => {
      if (!user) throw new Error("Sin sesión");
      const { error } = await supabase.rpc("create_couple_space");
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Espacio creado. Comparte el código con tu pareja.");
      qc.invalidateQueries({ queryKey: ["couple"] });
    },
    onError: () => toast.error("No pudimos crear el espacio"),
  });

  const joinSpace = useMutation({
    mutationFn: async () => {
      if (!user) throw new Error("Sin sesión");
      const code = joinCode.trim();
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(code))
        throw new Error("Ese código no es válido");
      const { error } = await supabase.rpc("join_couple_space", { invite_code: code });
      if (error) throw new Error("No pudimos unirte: revisa el código o ya tiene dos personas");
    },
    onSuccess: () => {
      setJoinCode("");
      toast.success("¡Listo! Ya comparten el mismo espacio.");
      qc.invalidateQueries();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  async function copyCode() {
    if (!couple?.coupleId || issuingInvite) return;
    setIssuingInvite(true);
    try {
      const { data, error } = await supabase.rpc("issue_couple_invite");
      if (error || !data) throw new Error("No pudimos generar la invitación");
      setInvite(data);
      try {
        await navigator.clipboard.writeText(data);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } catch {
        toast.info("Código generado, cópialo desde el campo.");
      }
    } catch {
      toast.error("No pudimos generar la invitación");
    } finally {
      setIssuingInvite(false);
    }
  }

  useEffect(() => {
    if (profile) {
      setForm({
        name: profile.name ?? "",
        anniversary: profile.anniversary_date ?? "",
        location: profile.location ?? "",
      });
    }
  }, [profile]);

  const { data: storage } = useQuery({
    queryKey: ["storage-usage"],
    queryFn: async () => {
      const { data, error } = await supabase.from("photos").select("file_size");
      if (error) throw error;
      const bytes = (data ?? []).reduce((sum, p) => sum + (p.file_size ?? 0), 0);
      return { count: data?.length ?? 0, mb: (bytes / 1_048_576).toFixed(1) };
    },
  });

  const save = useMutation({
    mutationFn: async () => {
      if (!user) throw new Error("Sin sesión");
      if (!form.name.trim()) throw new Error("Escribe un nombre");
      const { error } = await supabase.from("profiles").upsert(
        {
          id: user.id,
          email: user.email ?? null,
          name: form.name.trim().slice(0, 60),
          anniversary_date: form.anniversary || null,
          location: form.location.trim().slice(0, 120) || null,
        },
        { onConflict: "id" },
      );
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Guardado");
      qc.invalidateQueries({ queryKey: ["profiles"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  async function uploadAvatar(file?: File) {
    if (!file || !user) return;
    const invalid = validateImage(file);
    if (invalid) {
      toast.error(invalid);
      return;
    }
    setBusy(true);
    try {
      const blob = await compressImage(file, 512, 0.9);
      const ext = blob.type === "image/webp" ? "webp" : file.name.split(".").pop() || "jpg";
      const path = await uploadMedia("avatars", user.id, blob, ext);
      const { error } = await supabase
        .from("profiles")
        .upsert({ id: user.id, email: user.email ?? null, avatar_url: path }, { onConflict: "id" });
      if (error) throw error;
      toast.success("Foto actualizada");
      qc.invalidateQueries({ queryKey: ["profiles"] });
    } catch {
      toast.error("No pudimos subir la foto");
    }
    setBusy(false);
  }

  return (
    <div className="prisma-settings-layout mx-auto max-w-5xl space-y-6">
      <header className="feature-header">
        <h1 className="font-display text-3xl font-semibold">Ajustes</h1>
        <p className="text-sm text-muted-foreground">Su perfil y los detalles del espacio.</p>
      </header>

      <AppearanceSettings />
      <section className="settings-profile-card settings-group surface space-y-5 p-6">
        <div className="companion-section-heading">
          <h2 className="font-display text-xl font-semibold">Tu perfil</h2>
          <p className="text-xs text-muted-foreground">
            Los detalles que forman parte de su historia.
          </p>
        </div>
        <div className="settings-profile-header flex flex-wrap items-center gap-4">
          <Avatar className="size-16 shrink-0 border">
            <AvatarImage src={avatar ?? undefined} alt={profile?.name ?? "Perfil"} />
            <AvatarFallback>{(profile?.name ?? "?").slice(0, 2).toUpperCase()}</AvatarFallback>
          </Avatar>
          <Button
            variant="outline"
            className="settings-profile-photo rounded-full"
            disabled={busy}
            onClick={() => fileRef.current?.click()}
          >
            {busy ? (
              <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden="true" />
            ) : (
              <Upload className="size-4 shrink-0" aria-hidden="true" />
            )}
            <span>Cambiar foto</span>
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => uploadAvatar(e.target.files?.[0])}
          />
        </div>

        <div className="companion-fields">
          <div className="companion-field-row space-y-2">
            <Label htmlFor="pn">Tu nombre</Label>
            <Input
              id="pn"
              maxLength={60}
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          </div>
          <div className="companion-field-row space-y-2">
            <Label htmlFor="pa">Fecha de aniversario</Label>
            <Input
              id="pa"
              type="date"
              value={form.anniversary}
              onChange={(e) => setForm({ ...form, anniversary: e.target.value })}
            />
            <p className="text-xs text-muted-foreground">
              Con esta fecha calculamos el contador de días juntos.
            </p>
            {form.anniversary && <AnniversaryStats iso={form.anniversary} />}
          </div>
          <div className="companion-field-row space-y-2">
            <Label htmlFor="pl">Ciudad</Label>
            <Input
              id="pl"
              maxLength={120}
              value={form.location}
              onChange={(e) => setForm({ ...form, location: e.target.value })}
            />
          </div>
        </div>
        <Button className="rounded-full" onClick={() => save.mutate()} disabled={save.isPending}>
          Guardar cambios
        </Button>
      </section>

      <section className="settings-group surface space-y-4 p-6">
        <div className="flex items-center gap-2">
          <HeartHandshake className="size-5 text-primary" />
          <h2 className="font-display text-xl font-semibold">Su espacio de pareja</h2>
        </div>
        <p className="text-sm text-muted-foreground">
          Todo lo que guardan aquí es privado. Solo lo verán las dos personas vinculadas a este
          espacio.
        </p>

        {!couple?.coupleId ? (
          <div className="space-y-5">
            <div>
              <Button
                className="rounded-full"
                onClick={() => createSpace.mutate()}
                disabled={createSpace.isPending}
              >
                Crear nuestro espacio
              </Button>
              <p className="mt-2 text-xs text-muted-foreground">
                Crea el espacio y comparte el código con tu pareja.
              </p>
            </div>
            <div className="space-y-2 border-t pt-5">
              <Label htmlFor="jc">Ya tengo un código</Label>
              <div className="flex flex-col gap-2 min-[420px]:flex-row">
                <Input
                  id="jc"
                  placeholder="Pega aquí el código"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value)}
                />
                <Button
                  variant="outline"
                  className="rounded-full"
                  onClick={() => joinSpace.mutate()}
                  disabled={joinSpace.isPending}
                >
                  Unirme
                </Button>
              </div>
            </div>
          </div>
        ) : partner ? (
          <p className="text-sm">
            Vinculado con <span className="font-semibold">{partner.name ?? "tu pareja"}</span>. Ya
            se ven todo entre ustedes.
          </p>
        ) : (
          <div className="space-y-2">
            <Label>Código de invitación</Label>
            <div className="flex flex-col gap-2 min-[420px]:flex-row">
              <Input
                readOnly
                value={invite}
                placeholder="Genera un código seguro"
                className="min-w-0 font-mono text-xs"
              />
              <Button
                variant="outline"
                className="rounded-full"
                onClick={copyCode}
                disabled={issuingInvite}
                aria-label="Generar y copiar código de invitación"
              >
                {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
                <span>
                  {issuingInvite ? "Generando…" : copied ? "Copiado" : "Generar y copiar"}
                </span>
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Código de un solo uso, válido 24 horas. Cada nuevo código invalida el anterior.
            </p>
          </div>
        )}
      </section>

      <PushSection key={`push:${user?.id ?? "none"}`} userId={user?.id} />
      {user && <PrivateBackupSettings key={`backup:${user.id}`} owner={user.id} />}
      <InstallSection />

      <section className="settings-group surface p-6">
        <h2 className="font-display text-xl font-semibold">Almacenamiento</h2>

        <p className="mt-2 text-sm text-muted-foreground">
          {storage ? `${storage.count} fotos · ${storage.mb} MB usados` : "Calculando…"}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          Sus fotos son privadas: solo ustedes dos pueden verlas.
        </p>
      </section>

      <SignOutSection email={user?.email ?? ""} owner={user?.id} />
    </div>
  );
}

function AnniversaryStats({ iso }: { iso: string }) {
  const start = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(start.getTime())) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Math.max(0, Math.round((today.getTime() - start.getTime()) / 86_400_000));
  const next = new Date(today.getFullYear(), start.getMonth(), start.getDate());
  if (next < today) next.setFullYear(next.getFullYear() + 1);
  const until = Math.round((next.getTime() - today.getTime()) / 86_400_000);
  const years = Math.floor(days / 365.25);
  return (
    <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-primary/25 bg-primary/10 px-4 py-3">
      <CalendarHeart className="size-5 text-primary" />
      <p className="text-sm">
        <span className="font-semibold">{days.toLocaleString("es")} días juntos</span>
        {years > 0 && (
          <span className="text-muted-foreground">
            {" "}
            ({years} {years === 1 ? "año" : "años"})
          </span>
        )}
      </p>
      <p className="text-xs text-muted-foreground">
        {until === 0
          ? "¡Hoy es su aniversario!"
          : `Próximo aniversario en ${until} ${until === 1 ? "día" : "días"}`}
      </p>
    </div>
  );
}

function SignOutSection({ email, owner }: { email: string; owner?: string | undefined }) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  return (
    <section className="surface flex flex-col items-start justify-between gap-3 p-6 sm:flex-row sm:items-center">
      <div>
        <h2 className="font-display text-xl font-semibold">Tu cuenta</h2>
        <p className="text-sm text-muted-foreground">{email}</p>
      </div>
      <Button
        variant="outline"
        className="rounded-full"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          reconcilePushOwner(null);
          const { error } = await supabase.auth.signOut();
          if (error) {
            if (owner) reconcilePushOwner(owner);
            toast.error("No pudimos cerrar la sesión. Reintenta.");
            setBusy(false);
            return;
          }
          navigate({ to: "/auth", replace: true });
        }}
      >
        <LogOut className="mr-1 size-4" /> {busy ? "Saliendo…" : "Cerrar sesión"}
      </Button>
    </section>
  );
}

function PushSection({ userId }: { userId: string | undefined }) {
  const [supported, setSupported] = useState(false),
    [enabled, setEnabled] = useState(false),
    [busy, setBusy] = useState(false);
  const [pref, setPref] = useState<PushPreference | null>(null);
  useEffect(() => {
    let active = true;
    setSupported(pushSupported());
    if (userId)
      void Promise.all([pushEnabled(userId), readPushPreference(userId)]).then(([on, prefs]) => {
        if (active) {
          setEnabled(on);
          setPref(prefs);
        }
      });
    return () => {
      active = false;
    };
  }, [userId]);
  async function toggle() {
    if (!userId) return;
    setBusy(true);
    try {
      if (enabled) {
        await disablePush(userId);
        setEnabled(false);
        setPref(null);
        toast.success("Avisos desactivados en este dispositivo");
      } else {
        const ok = await enablePush(userId);
        setEnabled(ok);
        if (ok) {
          setPref(await readPushPreference(userId));
          toast.success("Avisos privados activados");
        } else toast.error("No se pudo activar el permiso");
      }
    } catch {
      toast.error("No pudimos cambiar los avisos");
    } finally {
      setBusy(false);
    }
  }
  async function save(next: PushPreference) {
    setBusy(true);
    try {
      await updatePushPreference(next);
      setPref(next);
    } catch {
      toast.error("No se pudieron guardar las preferencias");
    } finally {
      setBusy(false);
    }
  }
  const labels = {
    chat: "Mensajes",
    recuerdos: "Recuerdos",
    planes: "Planes",
    otros: "Otros avisos",
  };
  return (
    <section className="settings-group surface space-y-4 p-4 sm:p-6">
      <div className="flex items-center gap-2">
        <BellRing className="size-5 text-primary shrink-0" aria-hidden="true" />
        <h2 className="font-display text-xl font-semibold">Avisos en el celular</h2>
      </div>
      <p className="text-sm text-muted-foreground">
        Activa los avisos solo en este dispositivo. Por defecto, la pantalla bloqueada no muestra
        nombres, mensajes, fotos ni detalles privados. Los detalles siguen disponibles dentro de la
        app.
      </p>
      {supported ? (
        <Button
          variant={enabled ? "outline" : "default"}
          className="rounded-full h-auto min-h-11 whitespace-normal"
          onClick={() => void toggle()}
          disabled={busy}
        >
          {enabled ? "Desactivar en este dispositivo" : "Activar avisos privados"}
        </Button>
      ) : (
        <p className="text-xs text-muted-foreground">
          Este navegador no admite avisos. En iPhone agrega la app a la pantalla de inicio y ábrela
          desde ahí.
        </p>
      )}
      {enabled && pref && (
        <fieldset className="companion-preferences rounded-xl border p-3 space-y-2 min-w-0">
          <legend className="px-1 text-sm font-medium">
            Qué quieres recibir en este dispositivo
          </legend>
          {pushCategories.map((kind) => (
            <label key={kind} className="flex min-h-11 items-center gap-3 text-sm">
              <input
                type="checkbox"
                className="ne-preference-toggle shrink-0"
                checked={pref.categories.includes(kind)}
                disabled={busy}
                onChange={(e) =>
                  void save({
                    ...pref,
                    categories: e.target.checked
                      ? [...pref.categories, kind]
                      : pref.categories.filter((v) => v !== kind),
                  })
                }
              />
              <span>{labels[kind]}</span>
            </label>
          ))}
          <label className="flex min-h-11 items-center gap-3 text-sm">
            <input
              type="checkbox"
              className="ne-preference-toggle shrink-0"
              checked={pref.showCategory}
              disabled={busy}
              onChange={(e) => void save({ ...pref, showCategory: e.target.checked })}
            />
            <span>Mostrar la categoría en el aviso (nunca el texto del contenido)</span>
          </label>
        </fieldset>
      )}
      <p className="text-xs text-muted-foreground">
        Si cambias de cuenta o cierras sesión, debes volver a activar los avisos. La campana de la
        app sigue funcionando aunque estos estén apagados.
      </p>
    </section>
  );
}

type InstallPromptEvent = Event & { prompt: () => Promise<void> };

function InstallSection() {
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [ios, setIos] = useState(false);

  useEffect(() => {
    setInstalled(window.matchMedia("(display-mode: standalone)").matches);
    setIos(/iphone|ipad|ipod/i.test(navigator.userAgent));
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPrompt(e as InstallPromptEvent);
    };
    const onInstalled = () => setInstalled(true);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  return (
    <section className="surface space-y-3 p-6">
      <h2 className="font-display text-xl font-semibold">Instalar la app</h2>
      <p className="text-xs text-muted-foreground">
        La tipografía se sirve desde Nuestro Espacio, sin solicitar a Google Fonts al abrir la app.{" "}
        <a href="/font-licenses.txt" className="underline">
          Licencias de tipografías
        </a>
        .
      </p>
      {installed ? (
        <p className="text-sm text-muted-foreground">
          Ya tienes Nuestro Espacio en tu pantalla de inicio.
        </p>
      ) : prompt ? (
        <Button
          className="rounded-full"
          onClick={async () => {
            await prompt.prompt();
            setPrompt(null);
          }}
        >
          <Smartphone className="mr-1 size-4" /> Agregar a la pantalla de inicio
        </Button>
      ) : ios ? (
        <p className="text-sm text-muted-foreground">
          En Safari toca el botón <strong>Compartir</strong> y luego{" "}
          <strong>Agregar a pantalla de inicio</strong>. Verás el corazón rosa como ícono.
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">
          Abre el menú del navegador y elige <strong>Instalar app</strong> o{" "}
          <strong>Agregar a pantalla de inicio</strong>.
        </p>
      )}
    </section>
  );
}
