"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { qk } from "@/lib/queries";
import type { DayOverview } from "@/lib/types";

type Method = "post" | "put" | "patch" | "del";

/** Day-plan mutations all return the fresh overview, so the cache is replaced in one step (no refetch flash). */
export function useDayAction(date: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ method = "post", path, body }: { method?: Method; path: string; body?: unknown; success?: string }) =>
      method === "del" ? api.del<DayOverview>(`/day/${date}${path}`) : api[method]<DayOverview>(`/day/${date}${path}`, body),
    onSuccess: (data) => {
      qc.setQueryData(qk.day(date), data);
      qc.invalidateQueries({ queryKey: ["day", date, "suggestions"] });
      qc.invalidateQueries({ queryKey: ["progress"] });
      qc.invalidateQueries({ queryKey: ["journal"] });
    },
  });
}
