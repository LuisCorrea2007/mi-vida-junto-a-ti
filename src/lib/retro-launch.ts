// PSP requires a separate cross-origin-isolated document. No app credentials,
// account identifiers or configurable redirects may be passed to the player.
const LOCAL_PLAYER = "http://127.0.0.1:18551";
export function safePspPlayerUrl(
  value: string | undefined,
  currentOrigin: string,
  approvedOrigin: string,
) {
  if (!value || !currentOrigin) return null;
  try {
    const current = new URL(currentOrigin);
    const player = new URL(value);
    const local =
      ["127.0.0.1", "localhost"].includes(current.hostname) && player.origin === LOCAL_PLAYER;
    const approved =
      Boolean(approvedOrigin) && player.protocol === "https:" && player.origin === approvedOrigin;
    if (
      (!local && !approved) ||
      player.origin === current.origin ||
      // Pages canonicalizes HTML to /player; the lab server uses /player.html.
      player.pathname !== (local ? "/player.html" : "/player") ||
      player.username ||
      player.password ||
      player.search ||
      player.hash
    )
      return null;
    return player.href;
  } catch {
    return null;
  }
}
