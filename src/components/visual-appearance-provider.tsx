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
  readVisual,
  saveVisual,
  type VisualPreferences,
} from "@/lib/appearance";

type VisualContext = {
  committed: VisualPreferences;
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
  const active = useRef(false);

  useLayoutEffect(() => {
    active.current = true;
    applyVisual(saved.current);
    return () => {
      active.current = false;
      clearVisual(currentAppearance());
    };
  }, []);

  const preview = useCallback((p: VisualPreferences) => {
    if (active.current) applyVisual(p);
  }, []);
  const discard = useCallback(() => {
    if (active.current) applyVisual(saved.current);
  }, []);
  const commit = useCallback(
    (p: VisualPreferences) => {
      if (!active.current) return false;
      const normalized = parseVisual(p);
      saved.current = normalized;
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
    () => ({ committed, preview, commit, discard }),
    [committed, preview, commit, discard],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function useVisualAppearance(): VisualContext {
  const value = useContext(Context);
  if (!value) throw new Error("Apariencia requiere una cuenta verificada");
  return value;
}
