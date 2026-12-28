import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { obsoleteMemoryScope } from "@/lib/memory-edit";
import { supabase } from "@/integrations/supabase/client";

export type CoupleState = {
  coupleId: string | null;
  partnerId: string | null;
};

/** Espacio compartido de la pareja: su id sirve como código de invitación. */
export function useCouple(userId?: string, revalidateOnMount = false) {
  const qc = useQueryClient();
  const result = useQuery({
    queryKey: ["couple", userId],
    enabled: !!userId,
    ...(revalidateOnMount ? { refetchOnMount: "always" as const } : {}),
    queryFn: async ({ signal }): Promise<CoupleState> => {
      const { data, error } = await supabase
        .from("couple_members")
        .select("couple_id, user_id")
        .abortSignal(signal);
      if (error) throw error;
      const rows = data ?? [];
      const mine = rows.find((r) => r.user_id === userId);
      if (!mine) return { coupleId: null, partnerId: null };
      const partner = rows.find((r) => r.couple_id === mine.couple_id && r.user_id !== userId);
      return { coupleId: mine.couple_id, partnerId: partner?.user_id ?? null };
    },
  });
  const fresh =
    revalidateOnMount &&
    result.isSuccess &&
    result.isFetchedAfterMount &&
    result.fetchStatus === "idle";
  const partnerId = result.data?.partnerId ?? null;
  useEffect(() => {
    if (!fresh || !userId) return;
    const predicate = (q: { queryKey: readonly unknown[] }) =>
      obsoleteMemoryScope(q.queryKey, userId, partnerId);
    void qc.cancelQueries({ predicate });
    qc.removeQueries({ predicate, type: "inactive" });
  }, [fresh, userId, partnerId, qc]);
  return result;
}
