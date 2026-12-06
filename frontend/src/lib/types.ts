export type Nutrients = {
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number;
  sugar_g: number;
  extra?: Record<string, number>;
};

export type Serving = { name: string; label?: string | null; grams: number };

export type Food = {
  id: number;
  name: string;
  brand: string | null;
  category_id: number | null;
  category: string | null;
  preparation: string;
  nutrient_basis: "raw" | "cooked" | "as_sold";
  per100: Nutrients;
  data_quality: "reference" | "estimate" | "user";
  confidence: "high" | "medium" | "low";
  is_system: boolean;
  is_archived: boolean;
  is_override: boolean;
  favorite: boolean;
  default_unit: string;
  units: string[];
  servings: Serving[];
  density_g_per_ml?: number | null;
  last_quantity?: number | null;
  last_unit?: string | null;
};

export type FoodFull = Food & {
  description: string | null;
  aliases: string[];
  source: { code: string; name: string; citation: string | null; url: string | null } | null;
  source_ref: string | null;
  overrides_food_id: number | null;
  seed_key: string | null;
  updated_at: string | null;
};

export type Item = {
  id: number;
  food_id: number | null;
  recipe_id: number | null;
  name: string;
  kind: "food" | "recipe";
  quantity: number;
  unit: string;
  grams: number | null;
  nutrients: Nutrients;
  units: string[];
  data_quality: string;
  category?: string | null;
};

export type DayItem = Item & {
  change_type: "original" | "replaced" | "portion_adjusted" | "added";
  original: { name: string | null; quantity: number | null; unit: string | null; food_id: number | null } | null;
};

export type DayMeal = {
  id: number;
  name: string;
  meal_category_id: number | null;
  scheduled_time: string | null;
  status: "planned" | "eaten" | "skipped";
  is_modified: boolean;
  from_plan: boolean;
  items: DayItem[];
  planned_totals: Nutrients;
  log_id: number | null;
  eaten_totals: Nutrients | null;
  shared_with?: number[] | null;
  eaters?: { id: number; name: string; portion_factor: number }[];
};

export type LogItem = {
  id: number;
  food_id: number | null;
  recipe_id: number | null;
  name: string;
  quantity: number;
  unit: string;
  grams: number | null;
  is_estimate: boolean;
  estimate_note: string | null;
  nutrients: Nutrients;
};

export type FoodLog = {
  id: number;
  date: string;
  logged_at: string;
  meal_category_id: number | null;
  meal_category: string | null;
  day_meal_id: number | null;
  title: string | null;
  entry_type: string;
  note: string | null;
  totals: Nutrients;
  has_estimates: boolean;
  items: LogItem[];
};

export type Day = {
  date: string;
  today: string;
  day_type: "gym" | "rest";
  plan: { id: number; name: string } | null;
  targets: Nutrients | null;
  consumed: Nutrients;
  remaining: Nutrients | null;
  upcoming: Nutrients;
  projected: Nutrients;
  has_estimates: boolean;
  meals: DayMeal[];
  logs: FoodLog[];
  counts: { planned: number; eaten: number; skipped: number; modified: number; unplanned_logs: number };
};

export type MealCategory = { id: number; name: string; slug: string; position: number; default_time: string | null; is_archived: boolean };
export type FoodCategory = { id: number; name: string; slug: string; is_system: boolean; food_count: number };

export type Profile = {
  display_name: string;
  birth_date: string | null;
  age: number | null;
  sex: "male" | "female" | null;
  height_cm: number | null;
  current_weight_kg: number | null;
  target_weight_kg: number | null;
  goal: "muscle_gain" | "fat_loss" | "maintenance";
  activity_level: "sedentary" | "light" | "moderate" | "active" | "very_active";
  unit_system: "metric" | "imperial";
  energy_unit: "kcal" | "kj";
  timezone: string;
  theme_prefs: ThemePrefs;
  onboarding_complete: boolean;
  estimates: { bmr: number; tdee: number } | null;
  today: string;
};

export type ThemePrefs = { mode?: "system" | "light" | "dark"; accent?: string; density?: "comfortable" | "compact" };

export type TargetSet = {
  id: number;
  day_type: "default" | "gym" | "rest";
  effective_from: string;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number;
  source: string;
  created_at: string | null;
};

export type Recipe = {
  id: number;
  name: string;
  description: string | null;
  instructions?: string | null;
  servings: number;
  cooked_weight_g: number | null;
  raw_weight_g: number;
  totals: Nutrients;
  per_serving: Nutrients;
  per100: Nutrients | null;
  serving_weight_g: number | null;
  is_archived: boolean;
  ingredient_count: number;
  ingredients?: (Omit<Item, "kind" | "recipe_id"> & { note: string | null })[];
};

export type MealTemplate = {
  id: number;
  name: string;
  description: string | null;
  meal_category_id: number | null;
  is_archived: boolean;
  totals: Nutrients;
  items: Item[];
};

export type PlanMeal = { id: number; name: string; meal_category_id: number | null; scheduled_time: string | null; shared_with?: number[] | null; items: Item[]; totals: Nutrients };

export type HouseholdMember = {
  id: number;
  name: string;
  relation: string | null;
  portion_factor: number;
  sex: "male" | "female" | null;
  age: number | null;
  activity_level: string | null;
  meal_category_ids: number[];
  is_active: boolean;
};

export type CookItem = {
  name: string; food_id: number | null; recipe_id: number | null; unit: string; you: number;
  members: { id: number; quantity: number }[]; total: number; total_grams: number | null; category: string | null; kind: "food" | "recipe";
};
export type Cooking = {
  date: string;
  members: { id: number; name: string; portion_factor: number; is_active: boolean }[];
  meals: { meal_id: number; name: string; status: string; scheduled_time: string | null; eaters: { id: number | null; name: string; portion_factor: number }[]; people_factor: number; items: CookItem[] }[];
  shopping: { name: string; unit: string; total: number; total_grams: number | null; category: string | null; kind: "food" | "recipe"; meals: string[] }[];
};
export type Plan = {
  id: number;
  name: string;
  description: string | null;
  kind: "daily" | "weekly";
  is_active: boolean;
  is_archived: boolean;
  days: { id: number; weekday: number | null; meals: PlanMeal[]; meal_count: number; totals: Nutrients }[];
  updated_at: string | null;
};

export type Alternative = {
  food: Food;
  suggested_quantity: number;
  suggested_unit: string;
  nutrients: Nutrients;
  delta: Nutrients;
  score: number;
};

export type Suggestions = {
  status: "on_track" | "over_projected" | "over_already" | "protein_short" | "under_projected" | "no_plan";
  headline: string;
  detail: string;
  projected_before: Nutrients;
  projected_after: Nutrients;
  target: Nutrients | null;
  consumed: Nutrients;
  adjustments: {
    item_id: number;
    meal_id: number;
    meal_name: string;
    name: string;
    unit: string;
    from_quantity: number;
    to_quantity: number;
    before: Nutrients;
    after: Nutrients;
    reason: string;
  }[];
};

export type WeightEntry = {
  id: number;
  date: string;
  weight_kg: number;
  body_fat_pct: number | null;
  waist_cm: number | null;
  chest_cm: number | null;
  hips_cm: number | null;
  arm_cm: number | null;
  thigh_cm: number | null;
  note: string | null;
  trend_kg: number;
};

export type DaySummary = {
  date: string;
  day_type: string;
  log_count: number;
  has_estimates: boolean;
  consumed: Nutrients;
  target: Omit<Nutrients, "sugar_g"> | null;
  adherent: boolean | null;
};

export type Averages = {
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number;
  target: Omit<Nutrients, "sugar_g"> | null;
  days: number;
  adherence_pct: number | null;
} | null;

export type Summary = {
  start: string;
  end: string;
  days: DaySummary[];
  average: Averages;
  by_day_type: { gym: Averages; rest: Averages };
  weeks: ({ week_start: string } & NonNullable<Averages>)[];
  logged_days: number;
  total_days: number;
  streak: number;
};

export type ParsedItem = {
  raw: string;
  query: string;
  quantity: number | null;
  unit: string | null;
  status: "matched" | "needs_quantity" | "ambiguous" | "unknown";
  candidates: { id: number; name: string; kind: "food" | "recipe"; score: number; units: string[]; default_unit: string; data_quality?: string }[];
  resolved: { grams?: number; unit: string; nutrients?: Nutrients; error?: string } | null;
};
