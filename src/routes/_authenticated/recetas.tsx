import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, useRouterState } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChefHat, Clock, Heart, Plus, Search, Trash2, Utensils, Pencil, Check } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useRealtime } from "@/hooks/use-realtime";
import { notifyPartner } from "@/lib/notify";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { normalizeSearch, positiveNumber } from "@/lib/lumen";

export const Route = createFileRoute("/_authenticated/recetas")({
  head: () => ({
    meta: [
      { title: "Cocinamos juntos — Nuestro Espacio" },
      { name: "description", content: "Nuestro recetario: los platos que nos unen en la cocina." },
      { property: "og:title", content: "Cocinamos juntos — Nuestro Espacio" },
      { property: "og:description", content: "Recetario privado de la pareja." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: RecetasPage,
});

const LEVELS = [
  { value: "facil", label: "Sencilla" },
  { value: "media", label: "Con cariño" },
  { value: "dificil", label: "Reto de chef" },
];

type Recipe = {
  id: string;
  user_id: string;
  title: string;
  ingredients: string | null;
  steps: string | null;
  minutes: number | null;
  difficulty: string;
  favorite: boolean;
  cooked_count: number;
  created_at: string;
};

function RecetasPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  useRealtime("recipes");
  const [form, setForm] = useState({
    title: "",
    ingredients: "",
    steps: "",
    minutes: "",
    difficulty: "facil",
  });
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [onlyFav, setOnlyFav] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [editing, setEditing] = useState<Recipe | null>(null);
  const [checked, setChecked] = useState<Record<string, number[]>>({});
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const hash = useRouterState({ select: (s) => s.location.hash });

  const {
    data: recipes = [],
    isPending,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["recipes"],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("recipes")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data as Recipe[];
    },
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ["recipes"] });

  useEffect(() => {
    if (hash) {
      const id = hash.replace(/^#/, "");
      if (recipes.some((r) => r.id === id)) {
        setQuery("");
        setOnlyFav(false);
        setExpanded(id);
      }
    }
  }, [hash, recipes]);
  function clearForm() {
    setEditing(null);
    setForm({ title: "", ingredients: "", steps: "", minutes: "", difficulty: "facil" });
  }
  function editRecipe(r: Recipe) {
    setEditing(r);
    setForm({
      title: r.title,
      ingredients: r.ingredients ?? "",
      steps: r.steps ?? "",
      minutes: r.minutes ? String(r.minutes) : "",
      difficulty: r.difficulty,
    });
    setOpen(true);
    window.scrollTo({ top: 0, behavior: "auto" });
  }
  const add = useMutation({
    mutationFn: async () => {
      if (!user || !form.title.trim()) throw Error("Escribe el nombre del plato");
      const minutes = positiveNumber(form.minutes);
      if (form.minutes.trim() && (!minutes || !Number.isInteger(minutes) || minutes > 1440))
        throw Error("Los minutos deben ser un número entero entre 1 y 1440");
      const payload = {
        title: form.title.trim().slice(0, 140),
        ingredients: form.ingredients.trim() || null,
        steps: form.steps.trim() || null,
        minutes,
        difficulty: form.difficulty,
      };
      if (editing) {
        const { data, error } = await supabase
          .from("recipes")
          .update(payload)
          .eq("id", editing.id)
          .eq("user_id", user.id)
          .select("id")
          .maybeSingle();
        if (error || !data) throw Error("No se pudo editar");
        return "edited";
      }
      const { error } = await supabase.from("recipes").insert({ user_id: user.id, ...payload });
      if (error) throw error;
      return "created";
    },
    onSuccess: async (result) => {
      toast.success(
        result === "edited" ? "Receta actualizada" : "Receta guardada en nuestro recetario",
      );
      if (result === "created" && user)
        void notifyPartner(user.id, {
          type: "receta",
          title: "Nueva receta para cocinar juntos",
          message: form.title.trim(),
          link: "/recetas",
        }).catch(() => toast.warning("Receta guardada; no pudimos avisar"));
      clearForm();
      setOpen(false);
      await refresh();
    },
    onError: () => toast.error("No pudimos guardar la receta"),
  });

  async function patch(recipe: Recipe, values: Partial<Recipe>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      let q = supabase.from("recipes").update(values).eq("id", recipe.id);
      if (typeof values.cooked_count === "number") q = q.eq("cooked_count", recipe.cooked_count);
      const { data, error } = await q.select("id").maybeSingle();
      if (error || !data)
        throw Error("El registro cambió o no tienes acceso. Vuelve a intentarlo.");
      if (typeof values.cooked_count === "number") toast.success("¡Buen provecho, amores!");
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo actualizar");
      await refresh();
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function remove(id: string) {
    if (!user || lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      const { data, error } = await supabase
        .from("recipes")
        .delete()
        .eq("id", id)
        .eq("user_id", user.id)
        .select("id")
        .maybeSingle();
      if (error || !data) throw Error("No se pudo borrar");
      await refresh();
      toast.success("Receta retirada");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo borrar");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function tick(id: string, index: number) {
    setChecked((old) => {
      const values = old[id] ?? [];
      return {
        ...old,
        [id]: values.includes(index) ? values.filter((v) => v !== index) : [...values, index],
      };
    });
  }
  const list = useMemo(() => {
    const q = normalizeSearch(query);
    return recipes.filter(
      (r) =>
        (!onlyFav || r.favorite) &&
        (!q || normalizeSearch(`${r.title} ${r.ingredients ?? ""}`).includes(q)),
    );
  }, [recipes, query, onlyFav]);
  const totalCooked = recipes.reduce((s, r) => s + r.cooked_count, 0);

  return (
    <div className="space-y-6">
      <header className="feature-header flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-primary">Vida juntos</p>
          <h1 className="font-display text-3xl font-semibold">Cocinamos juntos</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Cada plato que preparamos a cuatro manos sabe a hogar. {recipes.length} recetas ·{" "}
            {totalCooked} veces cocinadas.
          </p>
        </div>
        <Button
          onClick={() => {
            clearForm();
            setOpen((v) => !v);
          }}
        >
          <Plus className="size-4" /> Nueva receta
        </Button>
      </header>

      {open && (
        <form
          className="recipe-editor grid gap-3 rounded-3xl border border-border bg-card p-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (form.title.trim() && !add.isPending) add.mutate();
          }}
        >
          {editing && <p className="font-semibold text-sm">Editar receta</p>}
          <Input
            maxLength={140}
            aria-label="Nombre del plato"
            placeholder="Nombre del plato"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
          />
          <Textarea
            aria-label="Ingredientes"
            placeholder="Ingredientes (uno por línea)"
            value={form.ingredients}
            onChange={(e) => setForm({ ...form, ingredients: e.target.value })}
          />
          <Textarea
            aria-label="Pasos"
            placeholder="Pasos y secretos del chef"
            value={form.steps}
            onChange={(e) => setForm({ ...form, steps: e.target.value })}
          />
          <div className="flex flex-wrap gap-2">
            <Input
              aria-label="Minutos"
              type="number"
              min={1}
              max={1440}
              placeholder="Minutos"
              className="w-28"
              value={form.minutes}
              onChange={(e) => setForm({ ...form, minutes: e.target.value })}
            />
            {LEVELS.map((l) => (
              <Button
                key={l.value}
                type="button"
                size="sm"
                variant={form.difficulty === l.value ? "default" : "outline"}
                aria-pressed={form.difficulty === l.value}
                onClick={() => setForm({ ...form, difficulty: l.value })}
              >
                {l.label}
              </Button>
            ))}
          </div>
          <Button type="submit" disabled={add.isPending || !form.title.trim()}>
            {editing ? "Guardar cambios" : "Guardar receta"}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={add.isPending}
            onClick={() => {
              clearForm();
              setOpen(false);
            }}
          >
            Cancelar
          </Button>
        </form>
      )}

      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-52 flex-1">
          <Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" />
          <Input
            className="pl-9"
            aria-label="Buscar plato o ingrediente"
            placeholder="Buscar plato o ingrediente"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <Button
          variant={onlyFav ? "default" : "outline"}
          aria-pressed={onlyFav}
          onClick={() => setOnlyFav((v) => !v)}
        >
          <Heart className="size-4" /> Favoritas
        </Button>
      </div>

      {isPending ? (
        <p role="status" className="surface p-6">
          Cargando recetas…
        </p>
      ) : isError ? (
        <div role="alert" className="surface p-5">
          No se pudo cargar el recetario.{" "}
          <Button variant="outline" onClick={() => refetch()}>
            Reintentar
          </Button>
        </div>
      ) : list.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-border p-10 text-center text-muted-foreground">
          <ChefHat className="mx-auto mb-3 size-8 text-primary" />
          {query || onlyFav
            ? "No hay recetas que coincidan con este filtro."
            : "Aún no hay recetas. Guarden ese plato que siempre les sale perfecto."}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((r) => (
            <article key={r.id} id={r.id} className="surface flex flex-col gap-3 p-4">
              <div className="flex items-start justify-between gap-2">
                <h2 className="font-display text-lg font-semibold">{r.title}</h2>
                <button
                  aria-label="Favorita"
                  aria-pressed={r.favorite}
                  disabled={busy}
                  onClick={() => patch(r, { favorite: !r.favorite })}
                >
                  <Heart
                    className={cn(
                      "size-5",
                      r.favorite ? "fill-primary text-primary" : "text-muted-foreground",
                    )}
                  />
                </button>
              </div>
              <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                {r.minutes && (
                  <span className="flex items-center gap-1">
                    <Clock className="size-3.5" /> {r.minutes} min
                  </span>
                )}
                <span>{LEVELS.find((l) => l.value === r.difficulty)?.label}</span>
                <span className="flex items-center gap-1">
                  <Utensils className="size-3.5" /> {r.cooked_count} veces
                </span>
              </div>
              {expanded === r.id && (
                <div className="space-y-2 text-sm">
                  {r.ingredients && (
                    <div className="space-y-2">
                      <p className="font-semibold">
                        Ingredientes · {(checked[r.id] ?? []).length}/
                        {r.ingredients.split("\n").filter(Boolean).length}
                      </p>
                      <ul className="space-y-1">
                        {r.ingredients
                          .split("\n")
                          .filter(Boolean)
                          .map((ingredient, k) => (
                            <li key={k}>
                              <button
                                aria-pressed={(checked[r.id] ?? []).includes(k)}
                                onClick={() => tick(r.id, k)}
                                className="flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-left"
                              >
                                <span
                                  className={cn(
                                    "size-5 grid place-items-center rounded-md border",
                                    (checked[r.id] ?? []).includes(k) &&
                                      "bg-primary text-primary-foreground",
                                  )}
                                >
                                  <Check className="size-3" />
                                </span>
                                <span
                                  className={
                                    (checked[r.id] ?? []).includes(k)
                                      ? "line-through text-muted-foreground"
                                      : ""
                                  }
                                >
                                  {ingredient}
                                </span>
                              </button>
                            </li>
                          ))}
                      </ul>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setChecked((old) => ({ ...old, [r.id]: [] }))}
                      >
                        Reiniciar lista
                      </Button>
                    </div>
                  )}
                  {r.steps && (
                    <p className="whitespace-pre-wrap text-muted-foreground">{r.steps}</p>
                  )}
                </div>
              )}
              <div className="mt-auto flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  aria-expanded={expanded === r.id}
                  onClick={() => setExpanded(expanded === r.id ? null : r.id)}
                >
                  {expanded === r.id ? "Ocultar" : "Ver receta"}
                </Button>
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() => patch(r, { cooked_count: r.cooked_count + 1 })}
                >
                  La cocinamos
                </Button>
                {r.user_id === user?.id && (
                  <>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label="Editar receta"
                      disabled={busy}
                      onClick={() => editRecipe(r)}
                    >
                      <Pencil className="size-4" />
                    </Button>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label="Borrar"
                      disabled={busy}
                      onClick={() => remove(r.id)}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
