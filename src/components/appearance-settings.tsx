import { useEffect, useState } from "react";
import { Check, Layers, Monitor, ShieldCheck } from "lucide-react";
import { currentAppearance, chooseAppearance, type Appearance } from "@/lib/appearance";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
const modes = [
  {
    id: "system",
    label: "Automático",
    detail: "Respeta la configuración de este dispositivo.",
    icon: Monitor,
  },
  {
    id: "glass",
    label: "Prisma Glass",
    detail: "Cristal luminoso, degradados y reflejos suaves.",
    icon: Layers,
  },
  {
    id: "solid",
    label: "Sólido",
    detail: "Superficies opacas para mayor legibilidad.",
    icon: ShieldCheck,
  },
] as const;
export function AppearanceSettings() {
  const [mode, setMode] = useState<Appearance>("system");
  useEffect(() => setMode(currentAppearance()), []);
  return (
    <section className="settings-group surface space-y-4 p-5 sm:p-6">
      <div>
        <h2 className="font-display text-xl font-semibold">Apariencia</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Elige cómo ver su espacio en este dispositivo.
        </p>
      </div>
      <div role="group" aria-label="Estilo visual" className="grid gap-2">
        {modes.map((m) => (
          <button
            type="button"
            key={m.id}
            aria-pressed={mode === m.id}
            onClick={() => {
              setMode(m.id);
              const persisted = chooseAppearance(m.id);
              if (!persisted)
                toast(
                  "Aplicado durante esta sesión; tu navegador no permite guardar la preferencia.",
                );
            }}
            className={cn(
              "appearance-option flex w-full min-h-16 items-center gap-3 rounded-2xl border border-border bg-white/45 p-3 text-left transition-colors",
              mode === m.id && "appearance-selected border-primary/60 bg-secondary/80",
            )}
          >
            <span className="appearance-icon flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary">
              <m.icon className="size-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold text-sm">{m.label}</span>
              <span className="block text-xs text-muted-foreground">{m.detail}</span>
            </span>
            {mode === m.id && <Check aria-hidden="true" className="size-5 shrink-0 text-primary" />}
          </button>
        ))}
      </div>
    </section>
  );
}
