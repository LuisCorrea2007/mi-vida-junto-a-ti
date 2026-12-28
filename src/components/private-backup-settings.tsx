import { useEffect, useRef, useState } from "react";
import { get, set, del } from "idb-keyval";
import { Download, LockKeyhole, ShieldCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { privateVaultKey } from "@/lib/account-cache";
import {
  collectBackup,
  decryptBackup,
  encryptBackup,
  type BackupData,
  type BackupEnvelope,
} from "@/lib/private-backup";

/** Local backup is explicit and encrypted; no automatic query/file caching. */
export function PrivateBackupSettings({ owner }: { owner: string }) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [keepLocal, setKeepLocal] = useState(false);
  const [exists, setExists] = useState(false);
  const [opened, setOpened] = useState<BackupData | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [online, setOnline] = useState(true);
  const active = useRef(false),
    generation = useRef(0);
  const alive = (epoch: number) => active.current && epoch === generation.current;
  const clearSensitive = () => {
    setOpened(null);
    setPassword("");
    setConfirm("");
  };
  useEffect(() => {
    active.current = true;
    const current = ++generation.current;
    void get(privateVaultKey(owner))
      .then((value) => {
        if (alive(current)) setExists(!!value);
      })
      .catch(() => {});
    const network = () => setOnline(navigator.onLine);
    network();
    window.addEventListener("online", network);
    window.addEventListener("offline", network);
    const { data: subscription } = supabase.auth.onAuthStateChange((event, session) => {
      if (
        event === "SIGNED_OUT" ||
        ((event === "SIGNED_IN" || event === "INITIAL_SESSION") && session?.user.id !== owner)
      ) {
        generation.current++;
        active.current = false;
        clearSensitive();
      }
    });
    const visibility = () => {
      if (document.hidden) {
        generation.current++;
        clearSensitive();
        setBusy(false);
      }
    };
    document.addEventListener("visibilitychange", visibility);
    return () => {
      active.current = false;
      generation.current++;
      subscription.subscription.unsubscribe();
      window.removeEventListener("online", network);
      window.removeEventListener("offline", network);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [owner]);
  function assertActive(epoch: number) {
    if (!alive(epoch)) throw new Error("La sesión cambió o se cerraron Ajustes");
  }
  async function create() {
    const epoch = generation.current;
    if (busy || !navigator.onLine || password !== confirm || password.length < 12) return;
    setBusy(true);
    setOpened(null);
    setError("");
    let localWritten = false;
    try {
      const { data, error: authError } = await supabase.auth.getUser();
      assertActive(epoch);
      if (authError || data.user?.id !== owner) throw new Error("No pudimos comprobar tu cuenta");
      const dataToSave = await collectBackup(
        owner,
        async (table, columns, ownerColumn, id, from, to) => {
          const { data, error } = await supabase
            .from(table)
            .select(columns)
            .eq(ownerColumn, id)
            .order("id", { ascending: true })
            .range(from, to);
          if (error) throw new Error("No se pudo completar la copia: " + table);
          return (data ?? []) as unknown[];
        },
        () => alive(epoch),
      );
      assertActive(epoch);
      const encrypted = await encryptBackup(dataToSave, password);
      assertActive(epoch);
      if (keepLocal) {
        await set(privateVaultKey(owner), encrypted);
        localWritten = true;
        assertActive(epoch);
        setExists(true);
      }
      const blob = new Blob([JSON.stringify(encrypted)], { type: "application/octet-stream" });
      const url = URL.createObjectURL(blob);
      try {
        const a = document.createElement("a");
        a.href = url;
        a.download = "nuestro-espacio-copia-" + new Date().toISOString().slice(0, 10) + ".nebackup";
        document.body.appendChild(a);
        a.click();
        a.remove();
      } finally {
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      toast.success("Copia cifrada creada");
    } catch (e) {
      if (localWritten && !alive(epoch)) await del(privateVaultKey(owner)).catch(() => {});
      if (alive(epoch)) setError(e instanceof Error ? e.message : "No se pudo crear la copia");
    } finally {
      if (alive(epoch)) {
        setBusy(false);
        setPassword("");
        setConfirm("");
      }
    }
  }
  async function unlock(source: "local" | "file", file?: File) {
    if (busy || !password) return;
    const epoch = generation.current;
    setBusy(true);
    setError("");
    setOpened(null);
    try {
      if (file && file.size > 9 * 1024 * 1024) throw new Error("Archivo demasiado grande");
      const envelope =
        source === "file" && file
          ? JSON.parse(await file.text())
          : await get<BackupEnvelope>(privateVaultKey(owner));
      assertActive(epoch);
      const data = await decryptBackup(envelope, password, owner);
      assertActive(epoch);
      setOpened(data);
    } catch (e) {
      if (alive(epoch)) setError(e instanceof Error ? e.message : "No se pudo abrir la copia");
    } finally {
      if (alive(epoch)) {
        setPassword("");
        setConfirm("");
        setBusy(false);
      }
    }
  }
  async function remove() {
    setOpened(null);
    setPassword("");
    setConfirm("");
    setError("");
    try {
      await del(privateVaultKey(owner));
      setExists(false);
      toast.success("Copia local eliminada");
    } catch {
      setError("No pudimos eliminar la copia local");
    }
  }
  return (
    <section
      className="settings-group surface space-y-4 p-4 sm:p-6"
      aria-labelledby="backup-heading"
    >
      <div className="flex items-center gap-2">
        <ShieldCheck className="size-5 shrink-0 text-primary" aria-hidden="true" />
        <h2 id="backup-heading" className="font-display text-xl font-semibold">
          Privacidad y copia cifrada
        </h2>
      </div>
      <p className="text-sm text-muted-foreground">
        Tu cuenta no conserva una caché automática de mensajes o fotos. Puedes descargar una copia
        cifrada con tus propios datos: perfil, notas, citas, tareas, metas, deseos, promesas y
        mensajes enviados.
      </p>
      <p className="text-sm text-muted-foreground">
        No incluye archivos multimedia, notas de publicación futura de Para una fecha, contraseñas, ubicaciones precisas, credenciales ni contenido
        creado por tu pareja. Límite de 2.000 registros por sección y 6 MiB. Es una copia de
        lectura, no una transacción de respaldo del servidor ni una restauración automática.
      </p>
      <div className="rounded-2xl border border-primary/20 bg-primary/5 p-3 sm:p-4 space-y-2">
        <Label htmlFor="backup-password">Contraseña de la copia (mínimo 12 caracteres)</Label>
        <Input
          id="backup-password"
          type="password"
          autoComplete="new-password"
          value={password}
          maxLength={256}
          onChange={(e) => setPassword(e.target.value)}
          disabled={busy}
        />
        <p className="text-xs text-muted-foreground">
          Guárdala en un lugar seguro: nadie puede recuperar la copia sin ella. No usamos la
          contraseña de tu cuenta.
        </p>
        {online && (
          <>
            <Label htmlFor="backup-confirm">Repite la contraseña para crear una copia</Label>
            <Input
              id="backup-confirm"
              type="password"
              autoComplete="new-password"
              value={confirm}
              maxLength={256}
              onChange={(e) => setConfirm(e.target.value)}
              disabled={busy}
            />
            <label className="flex min-w-0 items-start gap-3 rounded-xl p-2 text-sm">
              <input
                type="checkbox"
                className="mt-1 size-4 shrink-0"
                checked={keepLocal}
                onChange={(e) => setKeepLocal(e.target.checked)}
                disabled={busy}
              />
              <span>
                Conservar además una copia cifrada solo en este navegador. Se elimina al cerrar
                sesión o cambiar de cuenta.
              </span>
            </label>
            <Button
              className="h-auto min-h-11 whitespace-normal rounded-full"
              disabled={busy || password !== confirm || password.length < 12}
              onClick={() => void create()}
            >
              <Download className="mr-1 size-4 shrink-0" aria-hidden="true" />
              {busy ? "Procesando…" : "Descargar copia cifrada"}
            </Button>
          </>
        )}
        {!online && (
          <p role="status" className="text-sm">
            Sin conexión: solo puedes abrir una copia existente mientras tu sesión siga activa.
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {exists && (
          <>
            <Button
              variant="outline"
              className="h-auto min-h-11 whitespace-normal rounded-full"
              disabled={busy || password.length < 12}
              onClick={() => void unlock("local")}
            >
              <LockKeyhole className="mr-1 size-4" aria-hidden="true" />
              Abrir copia local
            </Button>
            <Button
              variant="outline"
              className="h-auto min-h-11 whitespace-normal rounded-full"
              disabled={busy}
              onClick={() => void remove()}
            >
              <Trash2 className="mr-1 size-4" aria-hidden="true" />
              Eliminar copia local
            </Button>
          </>
        )}
        <label className="w-full text-sm space-y-2">
          <span>Abrir un archivo .nebackup (solo lectura, misma cuenta)</span>
          <Input
            type="file"
            accept=".nebackup,application/octet-stream"
            disabled={busy || password.length < 12}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void unlock("file", file);
            }}
          />
        </label>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {opened && (
        <div className="rounded-xl border p-3 space-y-3 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold">
              Copia abierta · {new Date(opened.createdAt).toLocaleString("es")}
            </p>
            <Button variant="outline" onClick={clearSensitive}>
              Cerrar copia
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">
            Consulta temporal. No sincroniza ni recupera cambios; vuelve a cerrarla antes de dejar
            el dispositivo.
          </p>
          {Object.entries(opened.sections).map(([label, rows]) => (
            <details key={label} className="border rounded-xl p-3">
              <summary className="cursor-pointer font-medium">
                {label.replaceAll("_", " ")} · {rows.length}
              </summary>
              <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-all text-xs">
                {JSON.stringify(rows, null, 2)}
              </pre>
            </details>
          ))}
        </div>
      )}
    </section>
  );
}
