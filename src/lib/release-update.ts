const RELEASE = /^[a-f0-9]{64}$/;
const CHECK_INTERVAL = 5 * 60 * 1000;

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
  return async (signal?: AbortSignal): Promise<boolean> => {
    const now = deps.now();
    if (!RELEASE.test(current) || pending || signal?.aborted || now - last < CHECK_INTERVAL)
      return false;
    last = now;
    pending = true;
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
      return !controller.signal.aborted && !!latest && latest !== current;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      pending = false;
    }
  };
}
