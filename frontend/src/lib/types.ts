export type NutrientKey = "energy_kcal" | "protein_g" | "carbs_g" | "fat_g" | "fiber_g" | "sugar_g";
export type Nutrients = Record<NutrientKey, number>;
export type Targets = Omit<Nutrients, "sugar_g">;
export type Confidence = "verified" | "reference" | "estimate" | "calculated";

export interface Serving {
  id: number;
  name: string;
  grams: number;
  is_default: boolean;
}

export interface UnitOption {
  unit: string;
  serving_unit_id: number | null;
  grams: number;
  kind: "serving" | "mass" | "volume";
  is_default: boolean;
}

export interface Food {
  id: number;
  name: string;
  brand: string | null;
  category_id: number | null;
  category: string | null;
  preparation: string;
  nutrition_basis: string;
  per_100g: Nutrients;
  confidence: Confidence;
  is_system: boolean;
  is_archived: boolean;
  is_favorite: boolean;
  derived_from_id: number | null;
  aliases: string[];
  servings: Serving[];
  density_g_per_ml: number | null;
  version: number;
  last_portion?: { quantity: number; unit: string };
  // detail
  description?: string | null;
  source?: { key: string; name: string; citation: string | null; url: string | null; notes: string | null } | null;
  source_note?: string | null;
  extras?: Record<string, number>;
  units?: UnitOption[];
  usage?: { recipes: number; plans: number; saved_meals: number; log_entries: number };
  deleted?: boolean;
}

export interface PlanItem {
  id: number;
  ref?: string;
  position: number;
  food_id: number | null;
  recipe_id: number | null;
  name: string;
  kind: "food" | "recipe";
  quantity: number;
  unit: string;
  serving_unit_id: number | null;
  grams: number;
  nutrients: Nutrients;
  confidence: Confidence;
  deleted: boolean;
  change_type?: "original" | "replaced" | "added" | "adjusted" | "swapped_in";
  original?: { name: string; quantity: string; unit: string; nutrients: Record<string, string>; from_meal?: string } | null;
}

export interface DayMeal {
  ref: string;
  day_meal_id: number | null;
  planned_meal_id: number | null;
  name: string;
  meal_category_id: number | null;
  time_of_day: string | null;
  position: number;
  status: "planned" | "completed" | "skipped";
  is_modified: boolean;
  log_id: number | null;
  items: PlanItem[];
  totals: Nutrients;
}

export interface LogItem {
  id: number;
  food_id: number | null;
  recipe_id: number | null;
  name: string;
  quantity: number;
  unit: string;
  grams: number;
  nutrients: Nutrients;
  is_estimate: boolean;
  food_version: number | null;
}

export interface FoodLog {
  id: number;
  log_date: string;
  logged_time: string | null;
  meal_category_id: number | null;
  meal_label: string | null;
  day_meal_id: number | null;
  source: string;
  note: string | null;
  is_unplanned: boolean;
  has_estimates: boolean;
  items: LogItem[];
  totals: Nutrients;
  created_at: string;
}

export interface PlanChange {
  id: number;
  action: string;
  summary: string;
  created_at: string;
  nutrition_before: Record<string, string> | null;
  nutrition_after: Record<string, string> | null;
}

export interface DayOverview {
  date: string;
  day_type: "gym" | "rest";
  day_type_source: "schedule" | "override";
  target: Targets | null;
  consumed: Nutrients;
  remaining: Targets | null;
  planned_total: Nutrients;
  planned_remaining: Nutrients;
  projected: Nutrients;
  projected_vs_target: Targets | null;
  counts: {
    entries: number;
    unplanned_entries: number;
    planned_meals: number;
    completed_meals: number;
    skipped_meals: number;
    modified_meals: number;
  };
  plan: {
    source: "template" | "modified" | "none";
    plan_name: string | null;
    plan_day_id: number | null;
    plan_day_name: string | null;
    is_materialized: boolean;
    meals: DayMeal[];
    changes: PlanChange[];
  };
  logs: FoodLog[];
}

export interface Adjustment {
  item_ref: string;
  meal_ref: string;
  meal_name: string;
  name: string;
  unit: string;
  from_quantity: number;
  to_quantity: number;
  from_nutrients: Nutrients;
  to_nutrients: Nutrients;
  delta: Nutrients;
  reason: string;
}

export interface Suggestions {
  status: "no_target" | "exceeded" | "no_remaining_meals" | "on_track" | "over" | "under" | "protein_short";
  headline: string;
  message: string;
  before: Nutrients;
  after: Nutrients;
  adjustments: Adjustment[];
  notes: string[];
  target: Targets | null;
}

export interface MealCategory {
  id: number;
  name: string;
  position: number;
  default_time: string | null;
}

export interface FoodCategory {
  id: number;
  name: string;
  slug: string;
  is_system: boolean;
}

export interface Recipe {
  id: number;
  name: string;
  description: string | null;
  instructions?: string | null;
  servings: number;
  cooked_weight_g: number | null;
  ingredient_weight_g: number;
  final_weight_g: number;
  serving_weight_g: number;
  total: Nutrients;
  per_serving: Nutrients;
  per_100g: Nutrients;
  is_archived: boolean;
  ingredient_count: number;
  has_estimates: boolean;
  updated_at: string;
  ingredients?: (PlanItem & { note: string | null })[];
  usage?: { plans: number; saved_meals: number; day_plans: number };
}

export interface SavedMeal {
  id: number;
  name: string;
  description: string | null;
  meal_category_id: number | null;
  is_archived: boolean;
  items: PlanItem[];
  totals: Nutrients;
}

export interface PlanMeal {
  id: number;
  name: string;
  meal_category_id: number | null;
  position: number;
  time_of_day: string | null;
  items: PlanItem[];
  item_count: number;
  totals: Nutrients;
}

export interface PlanDay {
  id: number;
  name: string;
  position: number;
  weekdays: number[];
  day_type: "any" | "gym" | "rest";
  meals: PlanMeal[];
  totals: Nutrients;
  target: Targets | null;
}

export interface Plan {
  id: number;
  name: string;
  description: string | null;
  is_active: boolean;
  is_archived: boolean;
  days: PlanDay[];
  updated_at: string;
}

export interface Me {
  id: number;
  email: string;
  name: string;
  onboarded: boolean;
  preferences: Preferences;
}

export interface Preferences {
  theme?: "light" | "dark" | "system";
  accent?: string;
  font?: "manrope" | "inter" | "geist" | "plex";
  density?: "comfortable" | "compact";
  units?: "metric" | "imperial";
  timezone?: string;
}

export interface Profile {
  name: string;
  birth_date: string | null;
  age: number | null;
  sex: "male" | "female" | "other" | null;
  height_cm: number | null;
  current_weight_kg: number | null;
  target_weight_kg: number | null;
  goal: "fat_loss" | "maintenance" | "muscle_gain";
  activity_level: "sedentary" | "light" | "moderate" | "active" | "very_active";
  unit_system: "metric" | "imperial";
  onboarded: boolean;
  estimates: {
    age: number;
    weight_kg: number;
    bmr: number;
    tdee: number;
    activity_factor: number;
    suggested: { default: Targets; gym: Targets; rest: Targets };
    method: string;
  } | null;
}

export interface TargetsResponse {
  today: string;
  current: { default: (Targets & { effective_from: string }) | null; gym: (Targets & { effective_from: string }) | null; rest: (Targets & { effective_from: string }) | null };
  use_day_types: boolean;
  history: (Targets & { day_type: string; effective_from: string; enabled: boolean })[];
}

export interface ScheduleDay {
  weekday: number;
  day_type: "gym" | "rest";
  workout_label: string | null;
  workout_time: string | null;
}

export interface ParsedItem {
  text: string;
  phrase: string;
  status: "matched" | "needs_quantity" | "needs_unit" | "unknown";
  confidence: "high" | "medium" | "low";
  food: Food | null;
  candidates: (Food & { score: number })[];
  quantity: number;
  unit: string;
  serving_unit_id: number | null;
  grams?: number;
  nutrients?: Nutrients;
  message?: string;
}

export interface WeightEntry {
  id: number;
  entry_date: string;
  weight_kg: number;
  body_fat_pct: number | null;
  measurements: Record<string, number>;
  note: string | null;
}

export interface SummaryBlock {
  days: number;
  avg: Record<string, number | null>;
  avg_target: Record<string, number | null>;
  energy_adherence_pct: number | null;
  protein_adherence_pct: number | null;
  plan_completion_pct: number | null;
  unplanned_entries: number;
}

export interface DaySnapshot {
  date: string;
  day_type: "gym" | "rest";
  target: Targets | null;
  consumed: Nutrients;
  planned: Targets;
  entry_count: number;
  unplanned_entry_count: number;
  planned_meal_count: number;
  completed_meal_count: number;
}

export interface Analytics {
  start: string;
  end: string;
  days_in_range: number;
  days_tracked: number;
  tracking_pct: number | null;
  streak: number;
  overall: SummaryBlock;
  gym: SummaryBlock;
  rest: SummaryBlock;
  weeks: (SummaryBlock & { week_start: string })[];
  days: DaySnapshot[];
  weight: {
    entries: WeightEntry[];
    trend: { date: string; weight_kg: number; trend_kg: number }[];
    change_kg: number | null;
    weekly_rate_kg: number | null;
  };
}
