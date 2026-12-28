export const PUSH_PREF_KEY = "ne-push-preference-v1";
export const pushCategories = ["chat", "recuerdos", "planes", "otros"] as const;
export type PushKind = (typeof pushCategories)[number];
export type PushPreference = { owner: string; categories: PushKind[]; showCategory: boolean };
export function pushPreference(owner: string): PushPreference {
  return { owner, categories: [...pushCategories], showCategory: false };
}
const CATEGORY_LABEL: Record<PushKind, string> = {
  chat: "Tienes un mensaje",
  recuerdos: "Tienes un aviso de recuerdos",
  planes: "Tienes un aviso de planes",
  otros: "Tienes un nuevo aviso",
};
export function pushKind(value: unknown): PushKind {
  if (typeof value !== "string") return "otros";
  const type = value.toLowerCase();
  if (/mensaje|message|chat/.test(type)) return "chat";
  if (/foto|video|recuerdo|nota|album|álbum|photo/.test(type)) return "recuerdos";
  if (/cita|tarea|meta|evento|plan|reto|wish|task|goal/.test(type)) return "planes";
  return "otros";
}
export function pushNotice(value: unknown, pref: PushPreference | null) {
  if (
    !value ||
    typeof value !== "object" ||
    !pref ||
    typeof pref.owner !== "string" ||
    !pref.owner ||
    !Array.isArray(pref.categories)
  )
    return null;
  const { recipient, kind } = value as Record<string, unknown>;
  if (
    recipient !== pref.owner ||
    !pushCategories.includes(kind as PushKind) ||
    !pref.categories.includes(kind as PushKind)
  )
    return null;
  return {
    title: "Nuestro Espacio",
    body: pref.showCategory === true ? CATEGORY_LABEL[kind as PushKind] : "Tienes un nuevo aviso",
    link: "/panel",
  };
}
