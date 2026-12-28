import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  applyVisual,
  clearVisual,
  currentAppearance,
  DEFAULT_VISUAL,
  parseVisual,
  prefersSystemDark,
  readVisual,
  saveVisual,
  type VisualPreferences,
} from "@/lib/appearance";

type VisualContext = {
  committed: VisualPreferences;
  systemDark: boolean;
  preview: (p: VisualPreferences) => void;
  commit: (p: VisualPreferences) => boolean;
  discard: () => void;
};
const Context = createContext<VisualContext | null>(null);

function initial(owner: string): VisualPreferences {
  try {
    return readVisual(window.localStorage, owner);
  } catch {
    return { ...DEFAULT_VISUAL };
  }
}

/** Only mounted inside AuthGate after getUser verifies an owner. */
export function VisualAppearanceProvider({
  owner,
  children,
}: {
  owner: string;
  children: ReactNode;
}) {
  const [committed, setCommitted] = useState(() => initial(owner));
  const saved = useRef(committed);
  const live = useRef(committed);
  const [systemDark, setSystemDark] = useState(prefersSystemDark);
  const active = useRef(false);

  useLayoutEffect(() => {
    active.current = true;
    applyVisual(saved.current);
    // OS changes update the active draft only when explicitly following system.
    // Other appearances and partner accounts never inherit the system mode.
    let media: MediaQueryList | undefined;
    const onSystem = () => {
      const dark = prefersSystemDark();
      setSystemDark(dark);
      if (active.current && live.current.scheme === "system")
        applyVisual(live.current, undefined, dark);
    };
    try {
      media = window.matchMedia("(prefers-color-scheme: dark)");
      if (typeof media.addEventListener === "function") media.addEventListener("change", onSystem);
      else media.addListener(onSystem);
    } catch {}
    return () => {
      if (media) {
        if (typeof media.removeEventListener === "function")
          media.removeEventListener("change", onSystem);
        else media.removeListener(onSystem);
      }
      active.current = false;
      clearVisual(currentAppearance());
    };
  }, []);

  const preview = useCallback((p: VisualPreferences) => {
    if (active.current) {
      live.current = parseVisual(p);
      applyVisual(live.current);
    }
  }, []);
  const discard = useCallback(() => {
    if (active.current) {
      live.current = saved.current;
      applyVisual(saved.current);
    }
  }, []);
  const commit = useCallback(
    (p: VisualPreferences) => {
      if (!active.current) return false;
      const normalized = parseVisual(p);
      saved.current = normalized;
      live.current = normalized;
      setCommitted(normalized);
      applyVisual(normalized);
      try {
        return saveVisual(window.localStorage, owner, normalized);
      } catch {
        return false;
      }
    },
    [owner],
  );
  const value = useMemo(
    () => ({ committed, systemDark, preview, commit, discard }),
    [committed, systemDark, preview, commit, discard],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function useVisualAppearance(): VisualContext {
  const value = useContext(Context);
  if (!value) throw new Error("Apariencia requiere una cuenta verificada");
  return value;
}
