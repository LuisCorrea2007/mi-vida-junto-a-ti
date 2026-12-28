import { useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  Heart,
  LayoutGrid,
  Plus,
  SlidersHorizontal,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  DEFAULT_HOME,
  MAX_SHORTCUTS,
  SHORTCUTS,
  WIDGETS,
  moveHomeItem,
  normalizeHomePreferences,
  toggleShortcut,
  toggleWidget,
  type HomePreferences,
} from "@/lib/home-layout";

const widgetTitle = (id: string) => WIDGETS.find((item) => item.id === id)?.title ?? id;
const shortcutTitle = (id: string) => SHORTCUTS.find((item) => item.id === id)?.label ?? id;

function MoveButtons({
  title,
  index,
  count,
  move,
}: {
  title: string;
  index: number;
  count: number;
  move: (direction: -1 | 1) => void;
}) {
  return (
    <div className="home-editor-move">
      <Button
        type="button"
        size="icon"
        variant="outline"
        aria-label={`Mover ${title} arriba`}
        disabled={index === 0}
        onClick={() => move(-1)}
      >
        <ArrowUp aria-hidden="true" />
      </Button>
      <Button
        type="button"
        size="icon"
        variant="outline"
        aria-label={`Mover ${title} abajo`}
        disabled={index === count - 1}
        onClick={() => move(1)}
      >
        <ArrowDown aria-hidden="true" />
      </Button>
    </div>
  );
}

export function HomeCustomization({
  value,
  onSave,
}: {
  value: HomePreferences;
  onSave: (next: HomePreferences) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(() => normalizeHomePreferences(value));
  const [view, setView] = useState<"widgets" | "shortcuts">("widgets");
  const [announcement, announce] = useState("");
  const [pendingFocus, setPendingFocus] = useState<string | null>(null);
  useEffect(() => {
    if (open && pendingFocus) document.getElementById(pendingFocus)?.focus();
    if (pendingFocus) setPendingFocus(null);
  }, [open, pendingFocus]);
  const openEditor = (next: boolean) => {
    if (next) {
      setDraft(normalizeHomePreferences(value));
      setView("widgets");
      announce("");
    }
    setOpen(next);
  };
  return (
    <Dialog open={open} onOpenChange={openEditor}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" className="home-edit-trigger">
          <SlidersHorizontal className="size-4 shrink-0" aria-hidden="true" /> Personalizar inicio
        </Button>
      </DialogTrigger>
      <DialogContent className="home-editor max-w-xl" presentation="sheet">
        <DialogHeader className="pr-6">
          <DialogTitle>Tu inicio, a tu manera</DialogTitle>
          <DialogDescription>
            Elige qué ver y en qué orden. Se guarda en este dispositivo, sin borrar datos.
          </DialogDescription>
        </DialogHeader>
        <div className="home-editor-tabs" aria-label="Editar inicio">
          <Button
            type="button"
            variant={view === "widgets" ? "default" : "outline"}
            aria-pressed={view === "widgets"}
            onClick={() => setView("widgets")}
          >
            <LayoutGrid aria-hidden="true" /> Bloques
          </Button>
          <Button
            type="button"
            variant={view === "shortcuts" ? "default" : "outline"}
            aria-pressed={view === "shortcuts"}
            onClick={() => setView("shortcuts")}
          >
            <Heart aria-hidden="true" /> Favoritos
          </Button>
        </div>
        <p className="sr-only" aria-live="polite">
          {announcement}
        </p>
        {view === "widgets" ? (
          <section aria-labelledby="home-blocks-title" className="min-w-0">
            <h3 id="home-blocks-title" className="font-semibold">
              Personaliza los bloques
            </h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Activa lo que quieras ver y usa las flechas para cambiar el orden.
            </p>
            <ul className="mt-3 home-editor-list">
              {draft.widgets.map((item, index) => {
                const title = widgetTitle(item.id);
                return (
                  <li key={item.id} className="home-editor-row">
                    <label className="home-editor-choice">
                      <input
                        type="checkbox"
                        className="ne-preference-toggle"
                        checked={item.visible}
                        onChange={() => {
                          setDraft((d) => toggleWidget(d, item.id));
                          announce(`${title} ${item.visible ? "oculto" : "visible"}`);
                        }}
                      />
                      <span>{title}</span>
                    </label>
                    <MoveButtons
                      title={title}
                      index={index}
                      count={draft.widgets.length}
                      move={(direction) => {
                        setDraft((d) => ({
                          ...d,
                          widgets: moveHomeItem(d.widgets, index, direction),
                        }));
                        announce(`${title}, posición ${index + direction + 1}`);
                      }}
                    />
                  </li>
                );
              })}
            </ul>
          </section>
        ) : (
          <section aria-labelledby="home-favorites-title" className="min-w-0">
            <h3 id="home-favorites-title" className="font-semibold">
              Tus accesos favoritos
            </h3>
            <p className="mt-1 text-sm text-muted-foreground">
              {draft.shortcuts.length} de {MAX_SHORTCUTS} favoritos. Quita uno si quieres añadir
              otro al llegar al límite.
            </p>
            <ul className="mt-3 home-editor-list">
              {draft.shortcuts.map((id, index) => {
                const title = shortcutTitle(id);
                return (
                  <li key={id} className="home-editor-row">
                    <label className="home-editor-choice">
                      <input
                        id={`home-selected-${id}`}
                        type="checkbox"
                        checked
                        onChange={() => {
                          const neighbor = draft.shortcuts[index + 1] ?? draft.shortcuts[index - 1];
                          setDraft((d) => toggleShortcut(d, id));
                          setPendingFocus(
                            neighbor ? `home-selected-${neighbor}` : `home-add-${id}`,
                          );
                          announce(`${title} eliminado de favoritos`);
                        }}
                      />
                      <span>{title}</span>
                    </label>
                    <MoveButtons
                      title={title}
                      index={index}
                      count={draft.shortcuts.length}
                      move={(direction) => {
                        setDraft((d) => ({
                          ...d,
                          shortcuts: moveHomeItem(d.shortcuts, index, direction),
                        }));
                        announce(`${title}, favorito número ${index + direction + 1}`);
                      }}
                    />
                  </li>
                );
              })}
            </ul>
            <div className="mt-4">
              <h4 className="text-sm font-semibold">Añadir un favorito</h4>
              <div className="mt-2 home-favorite-options">
                {SHORTCUTS.filter((a) => !draft.shortcuts.includes(a.id)).map((a) => (
                  <Button
                    type="button"
                    key={a.id}
                    id={`home-add-${a.id}`}
                    variant="outline"
                    className="home-favorite-add"
                    disabled={draft.shortcuts.length >= MAX_SHORTCUTS}
                    aria-label={`Añadir ${a.label} a favoritos`}
                    onClick={() => {
                      setDraft((d) => toggleShortcut(d, a.id));
                      setPendingFocus(`home-selected-${a.id}`);
                      announce(`${a.label} añadido a favoritos`);
                    }}
                  >
                    <Plus aria-hidden="true" /> <span>{a.label}</span>
                  </Button>
                ))}
              </div>
            </div>
          </section>
        )}
        <DialogFooter className="home-editor-footer">
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setDraft(normalizeHomePreferences(DEFAULT_HOME));
              announce("Preferencias restauradas; guarda para aplicarlas.");
            }}
          >
            Restablecer
          </Button>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>
            Cancelar
          </Button>
          <Button
            type="button"
            onClick={() => {
              onSave(normalizeHomePreferences(draft));
              setOpen(false);
            }}
          >
            <Check aria-hidden="true" /> Guardar cambios
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
