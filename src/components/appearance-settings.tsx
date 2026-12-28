import { useLayoutEffect, useState } from "react";
import {
  Check,
  Layers,
  Monitor,
  ShieldCheck,
  Heart,
  CalendarDays,
  MessageCircle,
  Sparkles,
} from "lucide-react";
import {
  DEFAULT_VISUAL,
  VISUAL_PALETTE_SEEDS,
  visualTokens,
  type VisualPreferences,
} from "@/lib/appearance";
import { useVisualAppearance } from "@/components/visual-appearance-provider";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

const modes = [
  { id: "system", label: "Automático", detail: "Se adapta a tu dispositivo.", icon: Monitor },
  {
    id: "glass",
    label: "Liquid Glass",
    detail: "Cristal suave y reflejos luminosos.",
    icon: Layers,
  },
  {
    id: "solid",
    label: "Sólido",
    detail: "Superficies opacas con buena legibilidad.",
    icon: ShieldCheck,
  },
] as const;
const palettes = [
  { id: "aurora", label: "Aurora", color: VISUAL_PALETTE_SEEDS.aurora },
  { id: "sky", label: "Cielo", color: VISUAL_PALETTE_SEEDS.sky },
  { id: "mint", label: "Brisa", color: VISUAL_PALETTE_SEEDS.mint },
  { id: "rose", label: "Pétalo", color: VISUAL_PALETTE_SEEDS.rose },
] as const;
const equal = (a: VisualPreferences, b: VisualPreferences) =>
  a.mode === b.mode &&
  a.scheme === b.scheme &&
  a.palette === b.palette &&
  a.custom === b.custom &&
  a.shape === b.shape &&
  a.density === b.density &&
  a.film === b.film;

function Segments<T extends string>({
  label,
  value,
  options,
  onSelect,
}: {
  label: string;
  value: T;
  options: readonly { id: T; label: string }[];
  onSelect: (v: T) => void;
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-semibold text-foreground">{label}</legend>
      <div role="group" aria-label={label} className="visual-segments">
        {options.map((o) => (
          <button
            type="button"
            key={o.id}
            aria-pressed={value === o.id}
            className="visual-segment"
            onClick={() => onSelect(o.id)}
          >
            {value === o.id && <Check className="size-4 shrink-0" aria-hidden="true" />}
            <span>{o.label}</span>
          </button>
        ))}
      </div>
    </fieldset>
  );
}
export function AppearanceSettings() {
  const { committed, systemDark, preview, commit, discard } = useVisualAppearance();
  const [draft, setDraft] = useState(committed);
  useLayoutEffect(() => () => discard(), [discard]);
  const changed = !equal(draft, committed);
  const currentTokens = visualTokens(draft, systemDark);
  function update(patch: Partial<VisualPreferences>) {
    const next = { ...draft, ...patch };
    setDraft(next);
    preview(next);
  }
  function apply() {
    const persisted = commit(draft);
    if (persisted) toast.success("Apariencia guardada en este dispositivo");
    else toast("Apariencia aplicada en esta sesión. El navegador no permite guardarla.");
  }
  function cancel() {
    setDraft(committed);
    discard();
  }
  function reset() {
    setDraft({ ...DEFAULT_VISUAL });
    preview(DEFAULT_VISUAL);
  }
  return (
    <section className="settings-group surface visual-studio space-y-5 p-5 sm:p-6">
      <div>
        <p className="visual-eyebrow flex items-center gap-2 text-primary text-xs font-semibold">
          <Sparkles aria-hidden="true" className="size-4" /> TU EXPERIENCIA
        </p>
        <h2 className="font-display text-2xl font-semibold">Apariencia</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Personaliza el espacio para ti, en este dispositivo. Tus cambios no modifican los ajustes
          de tu pareja.
        </p>
      </div>

      <div className="visual-studio-grid">
        <div className="visual-live-preview" aria-label="Vista previa de apariencia">
          <div className="visual-preview-chrome">
            <Heart className="size-5 shrink-0 text-primary" aria-hidden="true" />
            <span className="min-w-0 font-semibold text-sm">Tu espacio</span>
            <span className="visual-preview-dot" aria-hidden="true" />
          </div>
          <div className="visual-preview-content">
            <span className="text-xs font-semibold text-muted-foreground">
              VISTA PREVIA · SIN DATOS REALES
            </span>
            <div className="visual-preview-card">
              <span className="visual-preview-art" aria-hidden="true">
                <Heart className="size-7" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold">Momentos de los dos</p>
                <p className="text-xs text-muted-foreground">Una historia, a nuestro ritmo.</p>
              </div>
            </div>
            <div className="visual-preview-dock" aria-hidden="true">
              <span className="visual-preview-active">
                <Heart className="size-5" /> Inicio
              </span>
              <span>
                <CalendarDays className="size-5" /> Planes
              </span>
              <span>
                <MessageCircle className="size-5" /> Notas
              </span>
            </div>
          </div>
          <div className="visual-preview-footer text-xs text-muted-foreground">
            La interfaz ya refleja tu selección. No se guarda hasta aplicar.
          </div>
        </div>

        <div className="visual-controls space-y-5">
          <Segments
            label="Tema de color"
            value={draft.scheme}
            options={[
              { id: "light", label: "Día" },
              { id: "dark", label: "Noche" },
              { id: "system", label: "Del sistema" },
            ]}
            onSelect={(scheme) => update({ scheme })}
          />
          <p className="text-xs text-muted-foreground">
            El tema de color y el material del cristal son independientes.
          </p>
          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold">Material</legend>
            <div role="group" aria-label="Estilo visual" className="grid gap-2">
              {modes.map((m) => (
                <button
                  type="button"
                  key={m.id}
                  aria-pressed={draft.mode === m.id}
                  onClick={() => update({ mode: m.id })}
                  className="appearance-option visual-mode flex w-full items-center gap-3 border text-left p-3"
                >
                  <span className="appearance-icon flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary">
                    <m.icon className="size-5" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold text-sm">{m.label}</span>
                    <span className="block text-xs text-muted-foreground">{m.detail}</span>
                  </span>
                  {draft.mode === m.id && (
                    <Check aria-hidden="true" className="size-5 shrink-0 text-primary" />
                  )}
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold">Paleta de color</legend>
            <div role="group" aria-label="Paleta de color" className="visual-palette">
              {palettes.map((p) => (
                <button
                  type="button"
                  key={p.id}
                  className="visual-swatch"
                  aria-pressed={draft.palette === p.id}
                  onClick={() => update({ palette: p.id })}
                >
                  <span
                    aria-hidden="true"
                    className="visual-swatch-color"
                    style={{ backgroundColor: p.color }}
                  />
                  <span>{p.label}</span>
                  {draft.palette === p.id && (
                    <Check className="size-4 shrink-0 text-primary" aria-hidden="true" />
                  )}
                </button>
              ))}
            </div>
            <label className="visual-color-input">
              <input
                type="color"
                value={draft.custom}
                aria-label="Color personalizado"
                onChange={(e) => update({ palette: "custom", custom: e.currentTarget.value })}
              />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">Tu propio color</span>
                <span className="block text-xs text-muted-foreground">
                  {draft.custom.toUpperCase()}
                </span>
              </span>
              {draft.palette === "custom" && (
                <Check className="size-4 shrink-0 text-primary" aria-hidden="true" />
              )}
            </label>
            <p className="text-xs text-muted-foreground">
              El tono funcional se ajusta para conservar la legibilidad.
              {draft.palette === "custom" && (
                <> Acento aplicado: {currentTokens.accent.toUpperCase()}.</>
              )}
            </p>
          </fieldset>
          <Segments
            label="Forma de las tarjetas"
            value={draft.shape}
            onSelect={(shape) => update({ shape })}
            options={[
              { id: "crisp", label: "Recta" },
              { id: "soft", label: "Suave" },
              { id: "round", label: "Curva" },
            ]}
          />
          <Segments
            label="Espaciado"
            value={draft.density}
            onSelect={(density) => update({ density })}
            options={[
              { id: "compact", label: "Compacto" },
              { id: "comfortable", label: "Cómodo" },
              { id: "airy", label: "Amplio" },
            ]}
          />
          <Segments
            label="Reflejo del cristal"
            value={draft.film}
            onSelect={(film) => update({ film })}
            options={[
              { id: "clear", label: "Claro" },
              { id: "balanced", label: "Suave" },
              { id: "frosted", label: "Helado" },
            ]}
          />
          <p className="text-xs text-muted-foreground">
            La reducción de transparencia y movimiento del sistema se respeta siempre.
          </p>
        </div>
      </div>

      <div className="visual-actions">
        <p role="status" className="min-w-0 text-sm text-muted-foreground">
          {changed ? "Tienes cambios sin guardar." : "Tu apariencia está al día."}
        </p>
        <div className="visual-action-buttons">
          <Button type="button" variant="ghost" onClick={reset}>
            Restablecer
          </Button>
          <Button type="button" variant="outline" onClick={cancel} disabled={!changed}>
            Cancelar
          </Button>
          <Button type="button" onClick={apply} disabled={!changed}>
            Aplicar
          </Button>
        </div>
      </div>
    </section>
  );
}
