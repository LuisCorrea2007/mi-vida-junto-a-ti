import { registerAppWorker } from "@/lib/worker-update";
import { supabase } from "@/integrations/supabase/client";
import { sendPushToPartner } from "@/lib/push.functions";
import { notifyAfterSave } from "@/lib/flow";
import { toast } from "sonner";
import { get, set, del } from "idb-keyval";
import {
  PUSH_PREF_KEY,
  pushPreference,
  pushKind,
  type PushPreference,
} from "@/lib/notification-privacy";

/** Llave pública para los avisos al celular (segura de mostrar). */
export const PUSH_PUBLIC_KEY =
  "BG-qmhnWGkdb1ey9eYG42gruWWNGuAnFbB1cmWQMhUh8vI6HH07ajfJHliKz72LDETYR2Jb-Yuae1eQftSb12NY";

export type NotifyInput = {
  toUserId: string;
  type: string;
  title: string;
  message?: string | null;
  /** Ruta dentro de la app a la que lleva el aviso, p. ej. /notas/abc */
  link?: string | null;
};

type LegacyNotifyInput = Omit<NotifyInput, "toUserId">;

/**
 * Crea el aviso en la campana y lo manda al celular de la pareja.
 *
 * También admite la firma antigua notifyPartner(currentUserId, input), usada
 * por varias secciones de pareja. En esa variante resolvemos al otro miembro
 * del mismo espacio antes de crear el aviso.
 */
export async function notifyPartner(input: NotifyInput): Promise<void>;
export async function notifyPartner(currentUserId: string, input: LegacyNotifyInput): Promise<void>;
export async function notifyPartner(
  inputOrCurrentUserId: NotifyInput | string,
  legacyInput?: LegacyNotifyInput,
): Promise<void> {
  let input: NotifyInput;

  if (typeof inputOrCurrentUserId === "string") {
    if (!legacyInput) return;

    const { data: members, error: membersError } = await supabase
      .from("couple_members")
      .select("couple_id, user_id");

    if (membersError) return;

    const mine = (members ?? []).find((member) => member.user_id === inputOrCurrentUserId);
    if (!mine) return;

    const partner = (members ?? []).find(
      (member) => member.couple_id === mine.couple_id && member.user_id !== inputOrCurrentUserId,
    );
    if (!partner) return;

    input = { ...legacyInput, toUserId: partner.user_id };
  } else {
    input = inputOrCurrentUserId;
  }

  const message = input.message?.slice(0, 300) ?? null;
  const { error } = await supabase.from("notifications").insert({
    user_id: input.toUserId,
    type: input.type,
    title: input.title,
    message,
    link: input.link ?? null,
  });

  if (error) throw error;

  try {
    await sendPushToPartner({
      data: { toUserId: input.toUserId, title: "Nuestro Espacio", kind: pushKind(input.type) },
    });
  } catch {
    // El aviso en la campana ya quedó guardado; el envío al celular es opcional.
  }
}

/** Only use after the primary record has successfully been saved. A notification
 * failure cannot turn a saved record into a failed mutation (and invite duplicates). */
export async function notifySaved(input: NotifyInput): Promise<void> {
  await notifyAfterSave(
    () => notifyPartner(input),
    () => toast.warning("Guardado, pero no se pudo enviar el aviso"),
  );
}

function base64ToUint8(base64: string) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export function pushSupported() {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

async function pushRegistration() {
  return registerAppWorker();
}

let deviceEpoch = 0;
let pushOwner: string | null | undefined;
let deviceWork = Promise.resolve();
export async function readPushPreference(userId: string): Promise<PushPreference | null> {
  try {
    const pref = await get<PushPreference>(PUSH_PREF_KEY);
    return pref?.owner === userId ? pref : null;
  } catch {
    return null;
  }
}
/** A browser subscription belongs to one app account only. Never reuse an
 * unbound/previous account's subscription, and stop notifications on switch. */
export function reconcilePushOwner(owner: string | null) {
  if (pushOwner === owner) return;
  const previous = pushOwner;
  pushOwner = owner;
  const epoch = ++deviceEpoch;
  deviceWork = deviceWork.then(async () => {
    try {
      const old = await get<PushPreference>(PUSH_PREF_KEY);
      // Keep a preference only on an initial login to the same account.
      // All transitions, including quick A→B→A, revoke the old binding.
      if (previous === undefined && owner && old?.owner === owner && epoch === deviceEpoch) return;
      await del(PUSH_PREF_KEY);
      if ("serviceWorker" in navigator) {
        const reg = await navigator.serviceWorker.getRegistration("/");
        const notifications = await reg?.getNotifications();
        for (const notification of notifications ?? []) notification.close();
        const sub = await reg?.pushManager.getSubscription();
        if (sub) await sub.unsubscribe();
      }
    } catch {
      /* no private push content is sent, worker fails closed */
    }
  });
}
export async function updatePushPreference(pref: PushPreference) {
  const epoch = deviceEpoch;
  await deviceWork;
  if (pushOwner !== pref.owner || !(await readPushPreference(pref.owner)) || epoch !== deviceEpoch)
    throw new Error("Sesión no disponible");
  await set(PUSH_PREF_KEY, pref);
  if (epoch !== deviceEpoch) {
    await del(PUSH_PREF_KEY);
    throw new Error("La sesión cambió");
  }
}

/** Activa los avisos al celular en este dispositivo. */
export async function enablePush(userId: string): Promise<boolean> {
  if (!pushSupported() || pushOwner !== userId) return false;
  const epoch = deviceEpoch;
  const permission = await Notification.requestPermission();
  if (permission !== "granted" || epoch !== deviceEpoch) return false;
  await deviceWork;
  if (epoch !== deviceEpoch) return false;
  const reg = await pushRegistration();
  const prior = await readPushPreference(userId);
  let sub = await reg.pushManager.getSubscription();
  if (sub && !prior) {
    await sub.unsubscribe();
    sub = null;
  }
  if (epoch !== deviceEpoch) return false;
  sub ??= await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: base64ToUint8(PUSH_PUBLIC_KEY),
  });
  try {
    if (epoch !== deviceEpoch) throw new Error("Sesión cambiada");
    const token = JSON.stringify(sub.toJSON());
    const { data: existing, error: readError } = await supabase
      .from("push_tokens")
      .select("id")
      .eq("user_id", userId)
      .eq("token", token)
      .maybeSingle();
    if (readError) throw readError;
    if (!existing) {
      const { error } = await supabase.from("push_tokens").insert({ user_id: userId, token });
      if (error) throw error;
    }
    if (epoch !== deviceEpoch) throw new Error("Sesión cambiada");
    await set(PUSH_PREF_KEY, prior ?? pushPreference(userId));
    if (epoch !== deviceEpoch) {
      await del(PUSH_PREF_KEY);
      throw new Error("Sesión cambiada");
    }
    return true;
  } catch (error) {
    await sub.unsubscribe().catch(() => {});
    throw error;
  }
}
/** Deactivate locally first; failed token deletion cannot show stale previews. */
export async function disablePush(userId: string) {
  if (!pushSupported()) return;
  ++deviceEpoch;
  await deviceWork;
  await del(PUSH_PREF_KEY);
  const reg = await navigator.serviceWorker.getRegistration("/");
  const notifications = await reg?.getNotifications();
  for (const notification of notifications ?? []) notification.close();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) {
    const token = JSON.stringify(sub.toJSON());
    await sub.unsubscribe().catch(() => {});
    await supabase.from("push_tokens").delete().eq("user_id", userId).eq("token", token);
  }
}
export async function pushEnabled(userId: string): Promise<boolean> {
  if (
    !pushSupported() ||
    Notification.permission !== "granted" ||
    !(await readPushPreference(userId))
  )
    return false;
  const reg = await navigator.serviceWorker.getRegistration("/");
  return !!(await reg?.pushManager.getSubscription());
}
