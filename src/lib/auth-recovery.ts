// Browser-local intent is captured before Supabase clears the callback URL.
// The marker contains no identity or tokens; only a verified SDK recovery event
// can supply accountId and enable changing the password.
const key = "ne-recovery-pending-v1";
let intent = false;
if (typeof window !== "undefined") {
  intent = new URLSearchParams(window.location.hash.slice(1)).get("type") === "recovery";
  try {
    if (intent) sessionStorage.setItem(key, "1");
    intent = intent || sessionStorage.getItem(key) === "1";
  } catch {
    /* storage optional */
  }
}

export const recoveryFlow: { requested: boolean; accountId: string | null } = {
  requested: intent,
  accountId: null,
};
export function markRecoveryPending(accountId?: string) {
  recoveryFlow.requested = true;
  if (accountId) recoveryFlow.accountId = accountId;
  if (typeof window !== "undefined") {
    try {
      sessionStorage.setItem(key, "1");
    } catch {
      /* storage optional */
    }
  }
}
export function clearRecovery() {
  recoveryFlow.requested = false;
  recoveryFlow.accountId = null;
  if (typeof window !== "undefined") {
    try {
      sessionStorage.removeItem(key);
    } catch {
      /* storage optional */
    }
  }
}
