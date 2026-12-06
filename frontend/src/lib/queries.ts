"use client";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, ApiError } from "./api";
import type {
  Cooking, Day, Food, FoodCategory, HouseholdMember, FoodFull, MealCategory, MealTemplate, Plan, Profile, Recipe, Suggestions, Summary, TargetSet, WeightEntry,
} from "./types";

export const qk = {
  profile: ["profile"] as const,
  day: (d: string) => ["day", d] as const,
  suggestions: (d: string) => ["suggestions", d] as const,
  foods: (p: object) => ["foods", p] as const,
  food: (id: number) => ["food", id] as const,
  recent: ["foods", "recent"] as const,
  mealCats: ["meal-categories"] as const,
  foodCats: ["food-categories"] as const,
  targets: ["targets"] as const,
  schedule: ["schedule"] as const,
  recipes: ["recipes"] as const,
  recipe: (id: number) => ["recipe", id] as const,
  templates: ["templates"] as const,
  plans: ["plans"] as const,
  plan: (id: number) => ["plan", id] as const,
  weights: ["weights"] as const,
  summary: (s: string, e: string) => ["summary", s, e] as const,
  household: ["household"] as const,
  cooking: (d: string) => ["cooking", d] as const,
};

export const useHousehold = () => useQuery({ queryKey: qk.household, queryFn: () => api<HouseholdMember[]>("/household"), staleTime: 60_000 });
export const useCooking = (d: string, enabled = true) => useQuery({ queryKey: qk.cooking(d), queryFn: () => api<Cooking>(`/days/${d}/cooking`), enabled });

export const useProfile = () => useQuery({ queryKey: qk.profile, queryFn: () => api<Profile>("/profile"), staleTime: 60_000 });
export const useDay = (d: string) => useQuery({ queryKey: qk.day(d), queryFn: () => api<Day>(`/days/${d}`), placeholderData: keepPreviousData });
export const useSuggestions = (d: string, enabled = true) =>
  useQuery({ queryKey: qk.suggestions(d), queryFn: () => api<Suggestions>(`/days/${d}/suggestions`), enabled });
export const useMealCategories = () => useQuery({ queryKey: qk.mealCats, queryFn: () => api<MealCategory[]>("/meal-categories"), staleTime: 300_000 });
export const useFoodCategories = () => useQuery({ queryKey: qk.foodCats, queryFn: () => api<FoodCategory[]>("/food-categories"), staleTime: 300_000 });
export const useRecentFoods = () => useQuery({ queryKey: qk.recent, queryFn: () => api<Food[]>("/foods/recent?limit=12") });
export const useFood = (id: number) => useQuery({ queryKey: qk.food(id), queryFn: () => api<FoodFull>(`/foods/${id}`), enabled: id > 0 });
export const useTargets = () =>
  useQuery({
    queryKey: qk.targets,
    queryFn: () =>
      api<{ date: string; day_type: string; effective: TargetSet | null; current: Record<"default" | "gym" | "rest", TargetSet | null>; history: TargetSet[] }>("/targets"),
  });
export const useSchedule = () =>
  useQuery({ queryKey: qk.schedule, queryFn: () => api<{ weekday: number; day_type: "gym" | "rest"; workout_time: string | null; workout_label: string | null }[]>("/schedule") });
export const useRecipes = () => useQuery({ queryKey: qk.recipes, queryFn: () => api<Recipe[]>("/recipes") });
export const useRecipe = (id: number) => useQuery({ queryKey: qk.recipe(id), queryFn: () => api<Recipe>(`/recipes/${id}`), enabled: id > 0 });
export const useTemplates = () => useQuery({ queryKey: qk.templates, queryFn: () => api<MealTemplate[]>("/meal-templates") });
export const usePlans = () => useQuery({ queryKey: qk.plans, queryFn: () => api<Plan[]>("/plans") });
export const usePlan = (id: number) => useQuery({ queryKey: qk.plan(id), queryFn: () => api<Plan>(`/plans/${id}`), enabled: id > 0 });
export const useWeights = () =>
  useQuery({ queryKey: qk.weights, queryFn: () => api<{ entries: WeightEntry[]; target_weight_kg: number | null; start_weight_kg: number | null }>("/weights") });
export const useSummary = (start: string, end: string) =>
  useQuery({ queryKey: qk.summary(start, end), queryFn: () => api<Summary>(`/analytics/summary?start=${start}&end=${end}`), placeholderData: keepPreviousData });

/** Mutations that return a fresh Day write it straight into the cache (instant budget update). */
export function useDayMutation<V>(date: string, fn: (v: V) => Promise<Day>, success?: string | ((v: V) => string)) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (day, v) => {
      qc.setQueryData(qk.day(date), day);
      qc.invalidateQueries({ queryKey: qk.cooking(date) });
      qc.invalidateQueries({ queryKey: qk.suggestions(date) });
      qc.invalidateQueries({ queryKey: ["summary"] });
      if (success) toast.success(typeof success === "function" ? success(v) : success);
    },
    onError: (e) => toast.error(errorText(e)),
  });
}

export function errorText(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error) return e.message;
  return "Something went wrong";
}

export function useInvalidateDay() {
  const qc = useQueryClient();
  return (date?: string) => {
    if (date) qc.invalidateQueries({ queryKey: qk.day(date) });
    else qc.invalidateQueries({ queryKey: ["day"] });
    qc.invalidateQueries({ queryKey: ["suggestions"] });
    qc.invalidateQueries({ queryKey: ["summary"] });
    qc.invalidateQueries({ queryKey: qk.recent });
  };
}
