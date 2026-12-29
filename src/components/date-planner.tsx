import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarHeart, Compass, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { useDateScope } from "@/hooks/use-date-scope";
import { dateReviewRegistry } from "@/lib/date-review";
import { scopeKey,createDateReadIntent } from "@/lib/date-scope";
import { localDateKey } from "@/lib/flow";
import {
  createDateDraft,
  rankDateIdeas,
  proposalPayload,
  saveDateProposal,
  type DateCriteria,
  type DateDraft,
  createDateAttempt,
  type DateIdea,
  type Preference,
} from "@/lib/date-ideas";
import {
  loadDateIdeas,
  verifyDateScope,
  dateProposalStore,
  verifyCalendarOwnerReview,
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
  const [attempting, setAttempting] = useState(false),
    [lostAttempt, setLostAttempt] = useState(() => dateReviewRegistry.has(owner)),
    [seenCalendar, setSeenCalendar] = useState(false);
  const qc = useQueryClient();
  const [reviewBusy, setReviewBusy] = useState(false),
    [online, setOnline] = useState(() => typeof navigator !== "undefined" && navigator.onLine);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    const down = () => {
      setOnline(false);
      setSeenCalendar(false);
    };
    const up = () => {
      setOnline(true);
      setSeenCalendar(false);
    };
    window.addEventListener("offline", down);
    window.addEventListener("online", up);
    return () => {
      mounted.current = false;
      window.removeEventListener("offline", down);
      window.removeEventListener("online", up);
    };
  }, []);
  const markAttempt = useCallback(
    (pending: boolean) => {
      if (pending) dateReviewRegistry.mark(owner);
      else dateReviewRegistry.clear(owner);
      setAttempting(pending);
    },
    [owner],
  );
  const reportLost = useCallback(() => {
    dateReviewRegistry.mark(owner);
    setAttempting(false);
    setLostAttempt(true);
    setSeenCalendar(false);
  }, [owner]);
  async function reviewCalendar(confirm = false) {
    if (reviewBusy || !navigator.onLine || !mounted.current) return;
    setReviewBusy(true);
    setSeenCalendar(false);
    document.getElementById("ne-calendar-events")?.scrollIntoView({ block: "start" });
    try {
      const ok = await verifyCalendarOwnerReview(qc, owner, () => mounted.current);
      if (!mounted.current) return;
      if (!ok) {
        toast.error("No se pudo comprobar un calendario actualizado. Reintenta con conexión.");
        return;
      }
      if (confirm) {
        dateReviewRegistry.clear(owner);
        setLostAttempt(false);
      } else setSeenCalendar(true);
    } finally {
      if (mounted.current) setReviewBusy(false);
    }
  }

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
          disabled={busy || attempting}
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
      {lostAttempt && (
        <div role="alert" className="rounded-2xl border p-3 space-y-2 text-sm">
          <p>
            Una propuesta pudo haberse guardado antes de que cambiara el espacio. Revisa el
            calendario para evitar duplicarla. El aviso se mantiene al navegar en esta sesión, no al
            recargar completamente la página.
          </p>
          <Button
            variant="outline"
            disabled={!online || reviewBusy}
            onClick={() => void reviewCalendar()}
          >
            Revisar calendario
          </Button>{" "}
          <Button
            disabled={!seenCalendar || !online || reviewBusy}
            onClick={() => void reviewCalendar(true)}
          >
            Ya revisé el calendario
          </Button>
        </div>
      )}
      {open && !lostAttempt && (
        <div id="ne-date-planner">
          <ScopedDatePlanner
            owner={owner}
            initialDate={initialDate}
            onBusy={setBusy}
            onAttempt={markAttempt}
            onLostAttempt={reportLost}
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
  onAttempt,
  onLostAttempt,
}: {
  owner: string;
  initialDate: string;
  onSaved: () => void;
  onBusy: (v: boolean) => void;
  onAttempt: (v: boolean) => void;
  onLostAttempt: () => void;
}) {
  const guard = useDateScope(owner);
  return (
    <>
      {!guard.ready && (
        <div className="rounded-2xl border p-4 text-sm" role="status">
          <p>
            {!guard.online
              ? "Conéctate para consultar las ideas de forma privada."
              : guard.error
                ? "No podemos verificar el espacio compartido."
                : "Comprobando el espacio antes de mostrar ideas..."}
          </p>
          {guard.error && guard.online && (
            <Button variant="outline" className="mt-2 min-h-11" onClick={guard.revalidate}>
              Reintentar
            </Button>
          )}
        </div>
      )}
      {guard.scope && (
        <PlannerForm
          key={scopeKey(guard.scope) + ":" + guard.authGeneration}
          scope={guard.scope}
          ready={guard.ready}
          pin={guard.pin}
          revalidate={guard.revalidate}
          initialDate={initialDate}
          onSaved={onSaved}
          onBusy={onBusy}
          onAttempt={onAttempt}
          onLostAttempt={onLostAttempt}
        />
      )}
    </>
  );
}
function PlannerForm({
  scope,
  ready,
  pin,
  revalidate,
  initialDate,
  onSaved,
  onBusy,
  onAttempt,
  onLostAttempt,
}: {
  scope: DateScope;
  ready: boolean;
  pin: (scope: DateScope) => () => boolean;
  revalidate: () => void;
  initialDate: string;
  onSaved: () => void;
  onBusy: (v: boolean) => void;
  onAttempt: (v: boolean) => void;
  onLostAttempt: () => void;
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
  const [ambiguous, setAmbiguous] = useState(false),
    [calendarReviewed, setCalendarReviewed] = useState(false),
    [reviewBusy, setReviewBusy] = useState(false);
  const attempt = useRef(createDateAttempt()).current;
  const readIntent=useRef(createDateReadIntent<DateCriteria>()).current;
  const [retryTick,setRetryTick]=useState(0);
  const request = useRef<AbortController | null>(null),
    alive = useRef(true),
    lock = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      request.current?.abort();
      readIntent.clear();
      onBusy(false);
      if (attempt.pending()) {
        attempt.clear();
        onLostAttempt();
        toast.warning("No se confirmó una propuesta. Revisa el calendario antes de crear otra.");
      }
    };
  }, [onBusy, onLostAttempt, attempt,readIntent]);
  useEffect(() => {
    if (!ready) {
      // Never let a response from the invalidated operation become visible.
      // The already explicit read can be restarted only after this exact
      // generation returns, while the same form is still mounted.
      if(request.current&&readIntent.interrupt())setRetryTick(n=>n+1);
      request.current?.abort();
      setLoading(false);
      setCalendarReviewed(false);
    }
  }, [ready,readIntent]);
  const operation = () => {
    const lease = pin(scope);
    return () => alive.current && lease();
  };
  const current = () => ready && operation()();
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
    readIntent.clear();
    request.current?.abort();
    request.current=null;
    setResult(null);
    setCriteria(null);
    setDraft(null);
    setError("");
    setLoading(false);
  }
  function find() {
    if(!valid||!current()||lock.current)return;
    reset();
    const c={preference,minutes:Number(minutes),budget:amount};
    readIntent.start(scope,c);
    void executeFind(c);
  }
  async function executeFind(c:DateCriteria){
    if(!current()||lock.current)return;
    const live=operation();
    request.current?.abort();
    const controller=new AbortController();request.current=controller;
    setCriteria(c);setLoading(true);setError("");
    try{
      const data=await loadDateIdeas(scope,controller.signal,live);
      if(live()&&!controller.signal.aborted&&request.current===controller){
        readIntent.clear();setResult(data);
      }else if(alive.current&&request.current===controller&&!live()&&readIntent.interrupt()){
        setRetryTick(n=>n+1);
      }
    }catch{
      if(!alive.current||request.current!==controller)return;
      if(!live()){
        if(readIntent.interrupt())setRetryTick(n=>n+1);
      }else if(!controller.signal.aborted){
        readIntent.clear();setError("No pudimos cargar tus ideas. Reintenta.");revalidate();
      }
    }finally{
      if(alive.current&&request.current===controller){
        request.current=null;setLoading(false);
      }
    }
  }
  useEffect(()=>{
    if(!ready||!current())return;
    const restart=readIntent.resume(scope);
    if(restart?.kind==="retry")void executeFind(restart.value);
    else if(restart?.kind==="exhausted")setError("La verificación interrumpió esta búsqueda. Pulsa Buscar ideas guardadas para reintentar.");
  },[ready,retryTick,scope,readIntent]);
  function choose(idea: DateIdea) {
    if (!current() || !criteria || lock.current) return;
    setDraft(createDateDraft(idea, scope.owner, criteria, initialDate, crypto.randomUUID()));
    setError("");
  }
  async function save() {
    if (!draft || lock.current || !current()) return;
    const live = operation();
    lock.current = true;
    onBusy(true);
    setSaving(true);
    setError("");
    try {
      const payload =
        attempt.payload() ??
        attempt.freeze(proposalPayload(draft, scope.owner, localDateKey(new Date())));
      // Freeze exact reviewed payload before any attempt. No new UUID,
      // editing or automatic retry until readback or explicit calendar review.
      setAmbiguous(true);
      onAttempt(true);
      setCalendarReviewed(false);
      await verifyDateScope(scope);
      if (!live()) throw Error("El espacio cambió. Revisa la cita.");
      const store = dateProposalStore(payload);
      await saveDateProposal(payload, {
        current: live,
        read: async () => {
          await verifyDateScope(scope);
          if (!live()) throw Error("Espacio sin verificar");
          const row = await store.read();
          await verifyDateScope(scope);
          if (!live()) throw Error("Espacio sin verificar");
          return row;
        },
        insert: async () => {
          await verifyDateScope(scope);
          if (!live()) throw Error("Espacio sin verificar");
          if (payload.date < localDateKey(new Date()))
            throw Error("La fecha ya pasó. Revisa el calendario antes de descartar.");
          await store.insert();
          await verifyDateScope(scope);
          if (!live()) throw Error("Espacio sin verificar");
        },
      });
      if (live()) {
        attempt.clear();
        setAmbiguous(false);
        onAttempt(false);
        void qc.invalidateQueries({ queryKey: ["events"] });
        toast.success("Cita propuesta. Está en el calendario.");
        onSaved();
      }
    } catch (e) {
      if (alive.current) {
        revalidate();
        setError(
          e instanceof Error
            ? e.message
            : "No se pudo confirmar; revisa el calendario antes de reintentar.",
        );
      }
    } finally {
      lock.current = false;
      onBusy(false);
      if (alive.current) setSaving(false);
    }
  }
  async function reviewAmbiguous(confirm = false) {
    if (!current() || reviewBusy || lock.current || !attempt.pending()) return;
    const live = operation();
    setReviewBusy(true);
    setCalendarReviewed(false);
    document.getElementById("ne-calendar-events")?.scrollIntoView({ block: "start" });
    try {
      const ok = await verifyCalendarOwnerReview(qc, scope.owner, live);
      if (!live()) return;
      if (!ok) {
        toast.error("No se pudo comprobar un calendario actualizado. Reintenta con conexión.");
        return;
      }
      if (confirm) {
        attempt.clear();
        setAmbiguous(false);
        onAttempt(false);
        setDraft(null);
        setError("");
      } else setCalendarReviewed(true);
    } finally {
      if (alive.current) setReviewBusy(false);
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
              disabled={saving || ambiguous}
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
                disabled={saving || ambiguous}
                onChange={(e) => setDraft({ ...draft, date: e.target.value })}
              />
            </div>
            <div className="min-w-0 space-y-1">
              <Label htmlFor="idea-hour">Hora (opcional)</Label>
              <Input
                id="idea-hour"
                type="time"
                value={draft.time}
                disabled={saving || ambiguous}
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
              disabled={saving || ambiguous}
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
              disabled={saving || ambiguous}
              onChange={(e) => setDraft({ ...draft, description: e.target.value })}
            />
          </div>
          {ambiguous && !saving && (
            <div className="rounded-xl border p-3 space-y-2" role="status">
              <p>
                La confirmación no es segura. Conservamos exactamente la misma propuesta; revisa el
                calendario antes de descartarla.
              </p>
              <Button
                variant="outline"
                disabled={reviewBusy}
                onClick={() => void reviewAmbiguous()}
              >
                Revisar calendario
              </Button>
              {calendarReviewed && (
                <Button
                  variant="outline"
                  disabled={reviewBusy}
                  onClick={() => void reviewAmbiguous(true)}
                >
                  Ya revisé; descartar propuesta
                </Button>
              )}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              className="rounded-full min-h-11"
              disabled={saving || reviewBusy || !draft.title.trim() || !draft.date}
              onClick={() => void save()}
            >
              {saving
                ? "Confirmando…"
                : ambiguous
                  ? "Reintentar la misma propuesta"
                  : "Confirmar en el calendario"}
            </Button>
            <Button
              variant="ghost"
              className="rounded-full min-h-11"
              disabled={saving || ambiguous}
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
