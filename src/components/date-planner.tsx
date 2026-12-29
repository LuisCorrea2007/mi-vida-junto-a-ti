import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarHeart, Compass, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { useCouple } from "@/hooks/use-couple";
import { isSearchScopeCurrent, scopePrivateSearch } from "@/lib/private-search";
import { localDateKey } from "@/lib/flow";
import {
  createDateDraft,
  rankDateIdeas,
  proposalPayload,
  saveDateProposal,
  type DateCriteria,
  type DateDraft,
  type DateIdea,
  type Preference,
} from "@/lib/date-ideas";
import {
  loadDateIdeas,
  verifyDateScope,
  dateProposalStore,
  type DateScope,
} from "@/lib/date-planner-data";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

const sourceNames = {
  places: "Lugar guardado",
  wishes: "Deseo pendiente",
  recipes: "Receta guardada",
  watchlist: "Por ver",
  couple_goals: "Paso de planificación de meta",
} as const;
const preferenceOptions = [
  ["any", "Cualquiera"],
  ["home", "En casa"],
  ["out", "Salir"],
  ["project", "Algo por construir"],
] as const;
export function DatePlanner({
  owner,
  initialDate,
  onSaved,
}: {
  owner: string;
  initialDate: string;
  onSaved: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <section id="cita-inteligente" className="surface min-w-0 rounded-3xl p-4 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-primary">
            <Sparkles className="size-4" aria-hidden="true" /> Citas inteligentes
          </p>
          <h2 className="font-display text-xl font-semibold mt-1">Una idea para estar juntos</h2>
          <p className="text-sm text-muted-foreground mt-1">
            Usa lo que ya guardaron, sin compras ni reservas automáticas.
          </p>
        </div>
        <Button
          variant={open ? "outline" : "default"}
          className="rounded-full min-h-11"
          onClick={() => setOpen((v) => !v)}
          disabled={busy}
          aria-expanded={open}
          aria-controls="ne-date-planner"
        >
          {open ? (
            <>
              <X className="size-4 mr-1" />
              Cerrar ideas
            </>
          ) : (
            <>
              <Compass className="size-4 mr-1" />
              Encontrar plan
            </>
          )}
        </Button>
      </div>
      {open && (
        <div id="ne-date-planner">
          <ScopedDatePlanner
            owner={owner}
            initialDate={initialDate}
            onBusy={setBusy}
            onSaved={() => {
              setOpen(false);
              onSaved();
            }}
          />
        </div>
      )}
    </section>
  );
}
function ScopedDatePlanner({
  owner,
  initialDate,
  onSaved,
  onBusy,
}: {
  owner: string;
  initialDate: string;
  onSaved: () => void;
  onBusy: (v: boolean) => void;
}) {
  const qc = useQueryClient(),
    membership = useCouple(owner, true);
  const subscribe = useCallback(
    (fn: () => void) =>
      qc.getQueryCache().subscribe((e) => {
        if (e.query.queryKey[0] === "couple" && e.query.queryKey[1] === owner) fn();
      }),
    [qc, owner],
  );
  const invalidated = useSyncExternalStore(
    subscribe,
    () => qc.getQueryState(["couple", owner])?.isInvalidated ?? true,
    () => true,
  );
  const [online, setOnline] = useState(() => navigator.onLine);
  const refetch = membership.refetch;
  useEffect(() => {
    let epoch = 0;
    const down = () => {
      epoch++;
      setOnline(false);
    };
    const up = () => {
      const generation = ++epoch;
      setOnline(false);
      void refetch().then(() => {
        if (epoch === generation) setOnline(navigator.onLine);
      });
    };
    window.addEventListener("offline", down);
    window.addEventListener("online", up);
    return () => {
      epoch++;
      window.removeEventListener("offline", down);
      window.removeEventListener("online", up);
    };
  }, [refetch]);
  const scope = scopePrivateSearch(owner, { ...membership, isInvalidated: invalidated }, online);
  const [lastVerified, setLastVerified] = useState<DateScope | null>(null);
  useEffect(() => {
    if (scope) setLastVerified(scope);
    else if (!online || membership.isError || membership.fetchStatus !== "fetching")
      setLastVerified(null);
  }, [
    scope?.owner,
    scope?.coupleId,
    scope?.partnerId,
    online,
    membership.isError,
    membership.fetchStatus,
  ]);
  // A normal same-scope revalidation hides all private DOM and cancels the
  // suggestion read, but need not destroy the user's privately typed draft.
  // A changed identity, error, offline or idle invalidation discards the form.
  const retained =
    scope ??
    (online &&
    !membership.isError &&
    membership.fetchStatus === "fetching" &&
    lastVerified?.owner === owner
      ? lastVerified
      : null);
  return (
    <>
      {!scope && (
        <div className="rounded-2xl border p-4 text-sm" role="status">
          <p>
            {!online
              ? "Conéctate para consultar las ideas de forma privada."
              : membership.isError
                ? "No podemos verificar el espacio compartido."
                : "Comprobando el espacio antes de mostrar ideas..."}
          </p>
          {membership.isError && online && (
            <Button variant="outline" className="mt-2 min-h-11" onClick={() => void refetch()}>
              Reintentar
            </Button>
          )}
        </div>
      )}
      {retained && (
        <PlannerForm
          key={JSON.stringify([retained.owner, retained.coupleId, retained.partnerId])}
          scope={retained}
          ready={!!scope}
          initialDate={initialDate}
          onSaved={onSaved}
          onBusy={onBusy}
        />
      )}
    </>
  );
}
function PlannerForm({
  scope,
  ready,
  initialDate,
  onSaved,
  onBusy,
}: {
  scope: DateScope;
  ready: boolean;
  initialDate: string;
  onSaved: () => void;
  onBusy: (v: boolean) => void;
}) {
  const qc = useQueryClient();
  const [preference, setPreference] = useState<Preference>("any"),
    [minutes, setMinutes] = useState("90"),
    [budget, setBudget] = useState("");
  const [criteria, setCriteria] = useState<DateCriteria | null>(null),
    [result, setResult] = useState<{ rows: DateIdea[]; partial: string[] } | null>(null);
  const [loading, setLoading] = useState(false),
    [error, setError] = useState(""),
    [draft, setDraft] = useState<DateDraft | null>(null),
    [saving, setSaving] = useState(false);
  const request = useRef<AbortController | null>(null),
    alive = useRef(true),
    lock = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      request.current?.abort();
      onBusy(false);
    };
  }, [onBusy]);
  useEffect(() => {
    if (!ready) {
      request.current?.abort();
      setResult(null);
      setCriteria(null);
      setLoading(false);
    }
  }, [ready]);
  const current = () =>
    ready && alive.current && navigator.onLine && isSearchScopeCurrent(qc, scope);
  const owners = useMemo(
    () => [scope.owner, ...(scope.partnerId ? [scope.partnerId] : [])],
    [scope.owner, scope.partnerId],
  );
  const ideas = useMemo(
    () => (result && criteria ? rankDateIdeas(result.rows, criteria, owners) : []),
    [criteria, result, owners],
  );
  const amount = budget.trim() === "" ? null : Number(budget);
  const valid =
    (amount === null || (Number.isFinite(amount) && amount >= 0 && amount <= 100000)) &&
    ["30", "60", "90", "120", "180"].includes(minutes);
  function reset() {
    request.current?.abort();
    setResult(null);
    setCriteria(null);
    setDraft(null);
    setError("");
    setLoading(false);
  }
  async function find() {
    if (!valid || !current() || lock.current) return;
    reset();
    const controller = new AbortController();
    request.current = controller;
    const c = { preference, minutes: Number(minutes), budget: amount };
    setCriteria(c);
    setLoading(true);
    try {
      const data = await loadDateIdeas(scope, controller.signal, current);
      if (current() && !controller.signal.aborted) setResult(data);
    } catch {
      if (current() && !controller.signal.aborted)
        setError("No pudimos cargar tus ideas. Reintenta.");
    } finally {
      if (alive.current && !controller.signal.aborted) setLoading(false);
    }
  }
  function choose(idea: DateIdea) {
    if (!current() || !criteria || lock.current) return;
    setDraft(createDateDraft(idea, scope.owner, criteria, initialDate, crypto.randomUUID()));
    setError("");
  }
  async function save() {
    if (!draft || lock.current || !current()) return;
    lock.current = true;
    onBusy(true);
    setSaving(true);
    setError("");
    try {
      const payload = proposalPayload(draft, scope.owner, localDateKey(new Date()));
      await verifyDateScope(scope);
      if (!current()) throw Error("El espacio cambió. Revisa la cita.");
      const store = dateProposalStore(payload);
      await saveDateProposal(payload, {
        current,
        read: store.read,
        insert: async () => {
          await verifyDateScope(scope);
          if (!current()) throw Error("Espacio sin verificar");
          await store.insert();
        },
      });
      if (current()) {
        void qc.invalidateQueries({ queryKey: ["events"] });
        toast.success("Cita propuesta. Está en el calendario.");
        onSaved();
      }
    } catch (e) {
      if (alive.current)
        setError(
          e instanceof Error
            ? e.message
            : "No se pudo confirmar; revisa el calendario antes de reintentar.",
        );
    } finally {
      lock.current = false;
      onBusy(false);
      if (alive.current) setSaving(false);
    }
  }
  if (!ready) return null;
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1 min-w-0">
          <Label htmlFor="idea-pref">Tipo de plan</Label>
          <select
            id="idea-pref"
            className="min-h-11 w-full rounded-xl border bg-background px-3 text-sm"
            value={preference}
            disabled={saving || !!draft}
            onChange={(e) => {
              reset();
              setPreference(e.target.value as Preference);
            }}
          >
            {preferenceOptions.map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1 min-w-0">
          <Label htmlFor="idea-time">Tiempo disponible</Label>
          <select
            id="idea-time"
            className="min-h-11 w-full rounded-xl border bg-background px-3 text-sm"
            value={minutes}
            disabled={saving || !!draft}
            onChange={(e) => {
              reset();
              setMinutes(e.target.value);
            }}
          >
            {[30, 60, 90, 120, 180].map((n) => (
              <option key={n} value={n}>
                {n} min
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1 min-w-0">
          <Label htmlFor="idea-budget">Tope de presupuesto ($)</Label>
          <Input
            id="idea-budget"
            type="number"
            min={0}
            max={100000}
            step="0.01"
            placeholder="Opcional"
            value={budget}
            disabled={saving || !!draft}
            onChange={(e) => {
              reset();
              setBudget(e.target.value);
            }}
          />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        Solo filtramos cantidades y tiempos que ya anotaron; si no constan, tendrás que
        confirmarlos. No son precios ni duración garantizados.
      </p>
      <Button
        disabled={!valid || loading || saving || !!draft}
        className="rounded-full min-h-11"
        onClick={() => void find()}
      >
        {loading ? "Buscando…" : result ? "Actualizar ideas" : "Buscar ideas guardadas"}
      </Button>
      {loading && (
        <p role="status" className="text-sm text-muted-foreground">
          Consultando sus listas privadas…
        </p>
      )}
      {result && (
        <div className="space-y-3">
          {!!result.partial.length && (
            <p role="status" className="rounded-xl border p-3 text-sm">
              Resultados parciales: {result.partial.join(" · ")}.
            </p>
          )}
          {!ideas.length && (
            <p className="rounded-xl border p-3 text-sm">
              No encontramos ideas que encajen. Prueba otros filtros o añade lugares, deseos,
              recetas, pelis y metas en sus secciones.
            </p>
          )}
          <ul className="grid gap-3 sm:grid-cols-2">
            {ideas.map((idea) => (
              <li
                key={idea.source + ":" + idea.id}
                className="min-w-0 rounded-2xl border bg-background/65 p-3 space-y-2"
              >
                <div className="text-xs text-primary font-medium">
                  {sourceNames[idea.source]}
                  {idea.owner !== scope.owner ? " · Compartida" : ""}
                </div>
                <p className="font-semibold break-words">{idea.name}</p>
                <p className="text-xs text-muted-foreground">
                  {idea.minutes === null ? "Tiempo por confirmar" : idea.minutes + " min anotados"}{" "}
                  ·{" "}
                  {idea.budget === null
                    ? "Costo por confirmar"
                    : "Presupuesto anotado: $ " + idea.budget.toFixed(2)}
                </p>
                {(idea.favorite || idea.visited || idea.votes > 0) && (
                  <p className="text-xs text-muted-foreground">
                    {[
                      idea.favorite ? "Favorita o bien valorada" : null,
                      idea.visited ? "Ya visitado" : null,
                      idea.votes ? idea.votes + " voto(s)" : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                )}
                <Button
                  variant="outline"
                  className="min-h-11 rounded-full w-full"
                  disabled={saving || !!draft}
                  onClick={() => choose(idea)}
                >
                  Preparar cita
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {draft && (
        <section className="rounded-3xl border p-4 space-y-3" aria-label="Revisar propuesta">
          <h3 className="flex items-center gap-2 font-semibold">
            <CalendarHeart className="size-5 text-primary" aria-hidden="true" /> Revisar propuesta
            privada
          </h3>
          <p className="text-sm text-muted-foreground">
            Las ideas compartidas usan un título genérico por privacidad. Puedes escribir lo que
            deseas compartir. Solo al confirmar se añade al calendario; no envía aviso adicional ni
            hace reservas.
          </p>
          <div className="space-y-1">
            <Label htmlFor="idea-title">Título</Label>
            <Input
              id="idea-title"
              maxLength={140}
              value={draft.title}
              disabled={saving}
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="min-w-0 space-y-1">
              <Label htmlFor="idea-date">Fecha</Label>
              <Input
                id="idea-date"
                type="date"
                min={localDateKey(new Date())}
                value={draft.date}
                disabled={saving}
                onChange={(e) => setDraft({ ...draft, date: e.target.value })}
              />
            </div>
            <div className="min-w-0 space-y-1">
              <Label htmlFor="idea-hour">Hora (opcional)</Label>
              <Input
                id="idea-hour"
                type="time"
                value={draft.time}
                disabled={saving}
                onChange={(e) => setDraft({ ...draft, time: e.target.value })}
              />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="idea-place">Lugar (opcional)</Label>
            <Input
              id="idea-place"
              maxLength={160}
              value={draft.location}
              disabled={saving}
              onChange={(e) => setDraft({ ...draft, location: e.target.value })}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="idea-description">Detalles</Label>
            <Textarea
              id="idea-description"
              rows={3}
              maxLength={2000}
              value={draft.description}
              disabled={saving}
              onChange={(e) => setDraft({ ...draft, description: e.target.value })}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              className="rounded-full min-h-11"
              disabled={saving || !draft.title.trim() || !draft.date}
              onClick={() => void save()}
            >
              {saving ? "Confirmando…" : "Confirmar en el calendario"}
            </Button>
            <Button
              variant="ghost"
              className="rounded-full min-h-11"
              disabled={saving}
              onClick={() => setDraft(null)}
            >
              Descartar borrador
            </Button>
          </div>
        </section>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive break-words">
          {error}
        </p>
      )}
    </div>
  );
}
