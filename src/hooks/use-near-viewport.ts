import { useEffect, useRef, useState } from "react";

// One observer for the entire document. Deferred private URL requests begin only
// near the viewport, and never re-run just because a card scrolls out again.
const callbacks = new WeakMap<Element, () => void>();
let observer: IntersectionObserver | undefined;
function sharedObserver() {
  if (!observer) {
    observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const callback = callbacks.get(entry.target);
          observer?.unobserve(entry.target);
          callbacks.delete(entry.target);
          callback?.();
        }
      },
      { rootMargin: "320px" },
    );
  }
  return observer;
}

export function useNearViewport<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (near || !ref.current) return;
    if (typeof IntersectionObserver === "undefined") {
      setNear(true);
      return;
    }
    const element = ref.current;
    const io = sharedObserver();
    callbacks.set(element, () => setNear(true));
    io.observe(element);
    return () => {
      io.unobserve(element);
      callbacks.delete(element);
    };
  }, [near]);
  return { ref, near };
}
