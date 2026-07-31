import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";

export function useBuckets() {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ["buckets"],
    queryFn: async () => {
      const { buckets } = await api.buckets();
      return buckets;
    },
  });

  const active = query.data?.find((b) => b.active) ?? null;
  const activeId = active?.id ?? null;

  const activate = useMutation({
    mutationFn: (id: string) => api.activateBucket(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries();
    },
  });

  const create = useMutation({
    // ponytail: don't steal the active context — user activates via sidebar/select
    mutationFn: (label?: string) =>
      api.createBucket({ label: label || "New bucket", activate: false }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["buckets"] });
    },
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.deleteBucket(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries();
    },
  });

  return { ...query, active, activeId, activate, create, remove };
}
