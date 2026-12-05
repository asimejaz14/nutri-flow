"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { Food } from "@/lib/types";

export function useDebounced<T>(value: T, ms = 180): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function useFoodSearch(q: string, opts: { scope?: string; categoryId?: number | null; limit?: number; offset?: number; enabled?: boolean } = {}) {
  const dq = useDebounced(q.trim());
  const params = new URLSearchParams();
  if (dq) params.set("q", dq);
  if (opts.scope) params.set("scope", opts.scope);
  if (opts.categoryId) params.set("category_id", String(opts.categoryId));
  params.set("limit", String(opts.limit ?? 30));
  if (opts.offset) params.set("offset", String(opts.offset));
  const key = params.toString();
  return useQuery({
    queryKey: ["foods", "search", key],
    queryFn: () => api.get<{ total: number; items: Food[] }>(`/foods?${key}`),
    placeholderData: keepPreviousData,
    enabled: opts.enabled ?? true,
  });
}

export function useQuickFoods(enabled = true) {
  return useQuery({
    queryKey: ["foods", "quick"],
    queryFn: () => api.get<{ recent: Food[]; favorites: Food[] }>("/foods/quick"),
    enabled,
  });
}
