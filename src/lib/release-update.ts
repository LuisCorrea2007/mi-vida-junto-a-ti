const RELEASE = /^[a-f0-9]{64}$/;
const CHECK_INTERVAL = 5 * 60 * 1000;
export const RECONNECT_BACKOFF = 15_000;

export function readRelease(html: string): string | null {
  // Parse only this exact, machine-generated tag, never insert fetched HTML in the live document.
  const matches = [
    ...html.matchAll(/<meta\s+name="ne-app-release"\s+content="([a-f0-9]{64})"\s*\/?\s*>/g),
  ];
  return matches.length === 1 ? (matches[0]?.[1] ?? null) : null;
}

type ReleaseDeps = {
  now: () => number;
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
};

/** An anonymous public version check. No account/session data, storage or automatic reload. */
export function createReleaseChecker(current: string, deps: ReleaseDeps) {
  let last = -Infinity;
  let pending = false;
  let lastSucceeded = false;
  return async (signal?: AbortSignal, reconnect = false): Promise<boolean> => {
    const now = deps.now();
    const interval = reconnect && !lastSucceeded ? RECONNECT_BACKOFF : CHECK_INTERVAL;
    if (!RELEASE.test(current) || pending || signal?.aborted || now - last < interval) return false;
    last = now;
    pending = true;
    lastSucceeded = false;
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal?.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(abort, 5000);
    try {
      const response = await deps.fetch("/", {
        method: "GET",
        cache: "no-store",
        credentials: "omit",
        redirect: "error",
        referrerPolicy: "no-referrer",
        signal: controller.signal,
      });
      if (!response.ok || !/^text\/html(?:;|$)/i.test(response.headers.get("content-type") || ""))
        return false;
      const latest = readRelease(await response.text());
      lastSucceeded = !controller.signal.aborted && !!latest;
      return lastSucceeded && latest !== current;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      pending = false;
    }
  };
}
