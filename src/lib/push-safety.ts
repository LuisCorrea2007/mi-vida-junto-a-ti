// Allow browser-operated HTTPS Push services only; never send to arbitrary
// user-supplied origins. Unsupported providers are skipped (in-app alerts work).
export function validatePushEndpoint(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 4096) return null;
  try {
    const u = new URL(value);
    if (u.protocol !== "https:" || u.port || u.username || u.password || u.hash) return null;
    const host = u.hostname.toLowerCase();
    const trusted =
      host === "fcm.googleapis.com" ||
      host === "android.googleapis.com" ||
      host.endsWith(".push.services.mozilla.com") ||
      host.endsWith(".push.apple.com") ||
      host.endsWith(".notify.windows.com");
    return trusted ? u.href : null;
  } catch {
    return null;
  }
}
export function expiredPushStatus(status: number) {
  return status === 404 || status === 410;
}
