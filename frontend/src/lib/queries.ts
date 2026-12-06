"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import type {
  DayOverview,
  FoodCategory,
  Me,
  MealCategory,
  Plan,
  Profile,
  Recipe,
  SavedMeal,
  ScheduleDay,
  TargetsResponse,
} from "./types";

export const qk = {
  me: ["me"] as const,
  day: (date: string) => ["day", date] as const,
  profile: ["profile"] as const,
  targets: ["targets"] as const,
  schedule: ["schedule"] as const,
  mealCategories: ["meal-categories"] as const,
  foodCategories: ["food-categories"] as const,
  plans: ["plans"] as const,
  plan: (id: number) => ["plan", id] as const,
  recipes: ["recipes"] as const,
  savedMeals: ["saved-meals"] as const,
  foods: ["foods"] as const,
  quick: ["foods", "quick"] as const,
};

export const useMe = (enabled = true) => useQuery({ queryKey: qk.me, queryFn: () => api.get<Me>("/auth/me"), retry: false, staleTime: 60_000, enabled });
export const useDay = (date: string) => useQuery({ queryKey: qk.day(date), queryFn: () => api.get<DayOverview>(`/day/${date}`) });
export const useProfile = () => useQuery({ queryKey: qk.profile, queryFn: () => api.get<Profile>("/profile") });
export const useTargets = () => useQuery({ queryKey: qk.targets, queryFn: () => api.get<TargetsResponse>("/targets") });
export const useSchedule = () => useQuery({ queryKey: qk.schedule, queryFn: () => api.get<ScheduleDay[]>("/schedule") });
export const useMealCategories = () =>
  useQuery({ queryKey: qk.mealCategories, queryFn: () => api.get<MealCategory[]>("/meal-categories"), staleTime: 300_000 });
export const useFoodCategories = () =>
  useQuery({ queryKey: qk.foodCategories, queryFn: () => api.get<FoodCategory[]>("/food-categories"), staleTime: 300_000 });
export const usePlans = (archived = false) =>
  useQuery({ queryKey: [...qk.plans, archived], queryFn: () => api.get<Plan[]>(`/plans?archived=${archived}`) });
export const usePlan = (id: number) => useQuery({ queryKey: qk.plan(id), queryFn: () => api.get<Plan>(`/plans/${id}`) });
export const useRecipes = (archived = false) =>
  useQuery({ queryKey: [...qk.recipes, archived], queryFn: () => api.get<Recipe[]>(`/recipes?archived=${archived}`) });
export const useSavedMeals = (archived = false) =>
  useQuery({ queryKey: [...qk.savedMeals, archived], queryFn: () => api.get<SavedMeal[]>(`/saved-meals?archived=${archived}`) });

/** After any journal or plan mutation: refresh day views, quick foods and analytics. */
export function useRefreshNutrition() {
  const qc = useQueryClient();
  return (date?: string) => {
    if (date) qc.invalidateQueries({ queryKey: qk.day(date) });
    else qc.invalidateQueries({ queryKey: ["day"] });
    qc.invalidateQueries({ queryKey: qk.quick });
    qc.invalidateQueries({ queryKey: ["progress"] });
    qc.invalidateQueries({ queryKey: ["journal"] });
  };
}
