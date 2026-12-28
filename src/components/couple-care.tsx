// Care cards keep their existing experience. Ritual completion now lives
// exclusively in RitualJourney; the obsolete direct mark writes are removed.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { HandHeart, Plus, Pencil, Trash2, ShieldCheck, Sun, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useRealtime } from "@/hooks/use-realtime";
import { notifyPartner } from "@/lib/notify";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

const CARE = [
  { id: "support", label: "Lo que me ayuda", icon: HandHeart },
  { id: "boundaries", label: "Mis límites", icon: ShieldCheck },
  { id: "joy", label: "Lo que me alegra", icon: Sun },
];
export function CoupleCare(_props: { kind: "care" }) {
  const { user } = useAuth(),
    qc = useQueryClient();
  useRealtime("care_cards");
  const [form, setForm] = useState({ title: "", detail: "", option: "support" });
  const [editing, setEditing] = useState<string | null>(null);
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [filter, setFilter] = useState("all"),
    [search, setSearch] = useState("");
  const {
    data: rows = [],
    isLoading,
    error,
  } = useQuery({
    queryKey: ["care_cards"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("care_cards")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ["care_cards"] });
  const reset = () => {
    setForm({ title: "", detail: "", option: "support" });
    setEditing(null);
    setOpen(false);
  };
  async function save() {
    if (!user || busy || !form.title.trim() || !form.detail.trim()) return;
    setBusy(true);
    try {
      const payload = {
        user_id: user.id,
        title: form.title.trim(),
        detail: form.detail.trim(),
        category: form.option,
      };
      const result = editing
        ? await supabase.from("care_cards").update(payload).eq("id", editing).eq("user_id", user.id)
        : await supabase.from("care_cards").insert(payload);
      if (result.error) throw result.error;
      await refresh();
      if (!editing)
        void notifyPartner(user.id, {
          type: "care",
          title: "Quiero que me conozcas un poco más",
          message: form.title.trim(),
          link: "/cuidarnos",
        }).catch(() => toast.warning("Se guardó, pero no pudimos enviar el aviso."));
      reset();
      toast.success("Guardado en nuestro espacio");
    } catch {
      toast.error("No pudimos guardar. Tu texto sigue aquí.");
    } finally {
      setBusy(false);
    }
  }
  async function remove(id: string) {
    if (!user || !window.confirm("¿Eliminar este detalle?")) return;
    const result = await supabase.from("care_cards").delete().eq("id", id).eq("user_id", user.id);
    if (result.error) toast.error("No pudimos eliminarlo.");
    else await refresh();
  }
  const list = rows.filter(
    (r) =>
      (filter === "all" || (filter === "mine" ? r.user_id === user?.id : r.category === filter)) &&
      `${r.title} ${r.detail ?? ""}`.toLocaleLowerCase().includes(search.toLocaleLowerCase()),
  );
  return (
    <div className="space-y-6">
      <header className="feature-header flex flex-wrap items-end justify-between gap-4 border-b border-border pb-6">
        <div>
          <p className="text-sm text-primary">Elegirnos también en lo cotidiano</p>
          <h1 className="mt-2 font-display text-3xl font-semibold">Cuidarnos mejor</h1>
          <p className="mt-2 max-w-lg text-sm text-muted-foreground">
            Lo que necesito, lo que me hace bien y lo que quiero que sepas de mí.
          </p>
        </div>
        <Button
          onClick={() => {
            reset();
            setOpen(true);
          }}
        >
          <Plus className="size-4" /> Compartir un cuidado
        </Button>
      </header>
      <p className="text-sm text-muted-foreground">{rows.length} detalles para conocernos mejor</p>
      {open && (
        <form
          className="grid gap-3 border-y border-border py-5"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="flex justify-between">
            <h2 className="font-display text-lg">
              {editing ? "Editar nuestro detalle" : "Esto también es parte de mí"}
            </h2>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label="Cerrar formulario"
              onClick={reset}
            >
              <X className="size-4" />
            </Button>
          </div>
          <Input
            aria-label="Título"
            maxLength={160}
            placeholder="Cuando tengo un día difícil…"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            required
          />
          <Textarea
            aria-label="Detalle"
            maxLength={3000}
            placeholder="Me ayuda que me escuches antes de darme consejos…"
            value={form.detail}
            onChange={(e) => setForm({ ...form, detail: e.target.value })}
            required
          />
          <div className="flex flex-wrap gap-2">
            {CARE.map((o) => (
              <Button
                key={o.id}
                type="button"
                size="sm"
                variant={form.option === o.id ? "default" : "outline"}
                onClick={() => setForm({ ...form, option: o.id })}
              >
                {o.label}
              </Button>
            ))}
          </div>
          <Button type="submit" disabled={busy}>
            {editing ? "Guardar cambios" : "Guardar para los dos"}
          </Button>
        </form>
      )}
      <div className="flex flex-wrap gap-2">
        <Input
          className="min-w-48 flex-1"
          aria-label="Buscar"
          placeholder="Buscar entre nuestros detalles"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {[{ id: "all", label: "De los dos" }, { id: "mine", label: "Los míos" }, ...CARE].map(
          (o) => (
            <Button
              key={o.id}
              variant={filter === o.id ? "secondary" : "ghost"}
              size="sm"
              onClick={() => setFilter(o.id)}
            >
              {o.label}
            </Button>
          ),
        )}
      </div>
      {error ? (
        <p role="alert" className="text-destructive">
          No pudimos cargar los detalles.{" "}
          <Button variant="ghost" onClick={() => void refresh()}>
            Reintentar
          </Button>
        </p>
      ) : isLoading ? (
        <p className="text-muted-foreground">Abriendo nuestro espacio…</p>
      ) : !list.length ? (
        <div className="py-12 text-center">
          <HandHeart className="mx-auto mb-4 size-10 text-primary" />
          <h2 className="font-display text-xl">
            {search ? "No encontramos ese detalle" : "Empecemos por algo nuestro"}
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            {search
              ? "Prueba con otras palabras."
              : "No tienen que adivinarlo todo: aquí puedes decir qué te hace bien."}
          </p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {list.map((r) => {
            const category = CARE.find((o) => o.id === r.category),
              Icon = category?.icon ?? HandHeart;
            return (
              <article
                key={r.id}
                className="flex flex-col gap-4 rounded-2xl border border-border bg-card/50 p-5 transition-colors hover:border-primary/40"
              >
                <div className="flex items-start gap-3">
                  <Icon className="mt-1 size-5 shrink-0 text-primary" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-muted-foreground">
                      {r.user_id === user?.id ? "De mí para nosotros" : "De tu amor para nosotros"}{" "}
                      · {category?.label}
                    </p>
                    <h2 className="mt-1 break-words font-display text-xl">{r.title}</h2>
                  </div>
                </div>
                <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">
                  {r.detail}
                </p>
                <div className="mt-auto flex justify-end gap-1">
                  {r.user_id === user?.id && (
                    <>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={`Editar ${r.title}`}
                        onClick={() => {
                          setEditing(r.id);
                          setForm({ title: r.title, detail: r.detail ?? "", option: r.category });
                          setOpen(true);
                          window.scrollTo({ top: 0, behavior: "smooth" });
                        }}
                      >
                        <Pencil className="size-4" />
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={`Eliminar ${r.title}`}
                        onClick={() => void remove(r.id)}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
