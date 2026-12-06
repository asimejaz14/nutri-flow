# NutriLoop — Technical Architecture

> Nutrition that adapts to you.

## 1. Repository layout

```
nutri-flow/
├── backend/            FastAPI + SQLAlchemy 2 + Alembic (Python 3.12+)
│   ├── app/
│   │   ├── core/       config, security (JWT, bcrypt), db session, errors
│   │   ├── models/     SQLAlchemy ORM models (one module per domain)
│   │   ├── schemas/    Pydantic request/response models
│   │   ├── services/   domain logic — nutrition engine, units, swaps, adaptive engine, NL parser
│   │   ├── api/        routers (thin; call services)
│   │   └── seed/       version-controlled seed data (CSV/JSON) + idempotent loader + validator
│   ├── alembic/        migrations
│   └── tests/          pytest (pure engine tests + API tests against Postgres)
├── frontend/           Next.js (App Router, TypeScript, Tailwind v4, Motion)
├── docs/               this file, seed provenance notes
└── docker-compose.yml  local Postgres (Supabase-compatible) for development/tests
```

Backend and frontend are fully independent: they share only the HTTP contract (`/api/v1`, OpenAPI at `/docs`).

## 2. Key decisions

| Area | Decision | Why |
|---|---|---|
| DB access | Sync SQLAlchemy 2 + psycopg 3, FastAPI sync endpoints (threadpool) | Simpler transactional code; workload is per-user and light |
| Supabase | Plain Postgres via `DATABASE_URL`; `prepare_threshold=None` so the transaction pooler (port 6543) works | No Supabase SDK/auth used; Supabase is just the Postgres host |
| Auth | Local email + password (bcrypt), JWT access (30 min) + refresh (30 days) tokens | No external auth provider allowed |
| Numbers | Nutrients stored `NUMERIC(12,4)`; engine works in float64; rounding only in UI | Consistent internal precision, no display rounding leaking into maths |
| Search | `pg_trgm` GIN indexes on food names and aliases + `ILIKE` prefix boost | Fast fuzzy search with no external service |
| NL parsing | In-house tokenizer + `rapidfuzz` matching against names/aliases | Local only; never invents nutrition |
| Charts | Hand-built SVG components | No heavy chart dependency, full art-direction control |

## 3. The three-layer day model (central to correctness)

```
DietPlan (template, never touched by daily actions)
   └─ PlanDay ─ PlannedMeal ─ PlannedMealItem
                     │  materialised on first use of a date
                     ▼
DayMeal ─ DayMealItem         ← the day's *working copy*: swaps, replacements,
   (status: planned/eaten/skipped,   portion adjustments live here, each item
    change_type, source ids)         remembers its original (source_* + original_*)
                     │  "Mark as eaten" / logging
                     ▼
FoodLog ─ FoodLogItem          ← *actual consumption*, the ONLY thing counted
   (nutrient snapshot per item)       as consumed
```

* Planned meals are never counted as consumed. The budget = targets − Σ FoodLogItem.
* "Upcoming" = DayMeals with status `planned`; projection = consumed + upcoming.
* Marking a DayMeal eaten creates a FoodLog linked via `day_meal_id`; deleting that log reverts the DayMeal to `planned`. Same meal can never be counted twice.
* Swaps/replacements/adjustments mutate only DayMeal/DayMealItem and always keep `original_*` so the UI can show *original → modified* and revert.

## 4. Historical integrity

* **FoodLogItem** stores a full nutrient snapshot (`kcal, protein, carbs, fat, fiber, sugar`, plus `extra` JSONB) and the food name/unit at log time. Editing or deleting a food never changes history.
* **Foods** referenced anywhere cannot be hard-deleted; delete becomes archive (FK `ON DELETE SET NULL` is a second safety net).
* **NutritionTargetSet** rows are immutable versions with `effective_from`; changing targets inserts a new version. A day uses the version effective on that date.
* **DailyNutritionSnapshot** caches per-day totals + the targets in force; recomputed in the same transaction as any log write for that date (dashboard reads are O(1)).
* **ProfileHistory** records a JSON snapshot of profile changes; weight lives in WeightEntry.
* **System (seed) foods are read-only.** Editing one creates a personal copy (`overrides_food_id`) that replaces it in that user's search. Re-seeding therefore never overwrites user modifications.

## 5. Database schema (PostgreSQL)

All tables have `id` (bigint identity) and `created_at`/`updated_at` (timestamptz) unless noted. User-owned tables carry `user_id` FK → users ON DELETE CASCADE and are indexed on it.

### Identity & profile
* **users** — email (unique, citext-like lower index), password_hash, is_active.
* **user_profiles** (1:1 users) — display_name, birth_date, sex, height_cm, current_weight_kg, target_weight_kg, goal (`muscle_gain|fat_loss|maintenance`), activity_level (`sedentary|light|moderate|active|very_active`), unit_system (`metric|imperial`), energy_unit (`kcal|kj`), timezone, theme_prefs JSONB (appearance is owner-configurable), onboarding_complete.
* **profile_history** — profile JSON snapshot, changed_at.
* **activity_schedules** — weekday (0=Mon..6), day_type (`gym|rest`), workout_time, workout_label. Unique (user, weekday).
* **day_type_overrides** — date, day_type. Unique (user, date).
* **nutrition_target_sets** — day_type (`default|gym|rest`), effective_from, kcal, protein_g, carbs_g, fat_g, fiber_g, source (`calculated|manual`). Index (user, day_type, effective_from desc).

### Food database
* **food_sources** — code (unique), name, citation, url, notes.
* **food_categories** — name, slug, user_id NULL for system. Unique (user, slug).
* **foods** — owner `user_id` NULL = system; seed_key (unique where not null), seed_hash; name, brand, description, category_id, preparation (`raw|cooked|boiled|grilled|fried|baked|roasted|steamed|dried|prepared|other`), nutrient_basis (`raw|cooked|as_sold`), per-100 g core nutrients: kcal, protein_g, carbs_g, fat_g, fiber_g, sugar_g; density_g_per_ml (nullable — enables volume units), default_serving_unit_id, source_id, data_quality (`reference|estimate|user`), confidence (`high|medium|low`), source_ref text, overrides_food_id, duplicated_from_id, is_archived. Checks: nutrients ≥ 0, protein+carbs+fat ≤ 100.5. GIN trigram index on lower(name).
* **food_aliases** — food_id, alias. GIN trigram index; unique (food_id, lower(alias)).
* **nutrients** — code (`sodium_mg`, `sat_fat_g`, …), name, unit, sort.
* **food_nutrients** — food_id, nutrient_id, amount_per_100g. PK (food_id, nutrient_id). Optional micronutrients (core macros are columns for speed).
* **food_serving_units** — food_id, name (`piece|slice|cup|bowl|tbsp|tsp|serving|plate|custom…`), label, grams (weight of one unit). Unique (food_id, lower(name)).
* **user_food_prefs** — (user, food) PK: is_favorite, is_hidden, last_used_at, use_count. Drives favorites/recents.

### Recipes & meals
* **recipes** — name, description, servings, cooked_weight_g (nullable), category, notes, is_archived, duplicated_from_id; cached totals (kcal…fiber) recomputed on every ingredient change.
* **recipe_ingredients** — recipe_id, food_id (RESTRICT), quantity, unit, grams (resolved), position.
* **meal_templates** — reusable saved meals ("My breakfast"); name, description, default meal_category_id, is_archived, cached totals.
* **meal_template_items** — template_id, food_id XOR recipe_id, quantity, unit, grams, position.

### Planning
* **diet_plans** — name, description, kind (`daily|weekly`), is_active, is_archived, duplicated_from_id. Partial unique index: one active plan per user.
* **plan_days** — plan_id, weekday (NULL for daily plans, 0..6 for weekly). Unique (plan, weekday).
* **planned_meals** — plan_day_id, name, meal_category_id, scheduled_time, position.
* **planned_meal_items** — planned_meal_id, food_id XOR recipe_id, quantity, unit, grams, position.
* **day_meals** — user, date, source_planned_meal_id (SET NULL), name, meal_category_id, scheduled_time, position, status (`planned|eaten|skipped`), is_modified. Index (user, date).
* **day_meal_items** — day_meal_id, food_id XOR recipe_id, quantity, unit, grams, change_type (`original|replaced|portion_adjusted|added`), original_food_id, original_recipe_id, original_grams, original_name, source_planned_item_id.

### Consumption
* **meal_categories** — name, slug, position, default_time, is_system-seeded per user (Breakfast, Lunch, Dinner, Snacks) + custom.
* **food_logs** — user, date, logged_at (timestamptz), meal_category_id, day_meal_id (nullable, unique), title, entry_type (`food|meal|recipe|restaurant|quick|natural_language`), note.
* **food_log_items** — log_id, food_id (SET NULL), recipe_id (SET NULL), name_snapshot, quantity, unit, grams, kcal, protein_g, carbs_g, fat_g, fiber_g, sugar_g, extra JSONB, is_estimate, estimate_note.
* **daily_nutrition_snapshots** — (user, date) unique; day_type; target_* (frozen from effective target set); consumed_*; log_count; updated_at.

### Progress
* **weight_entries** — user, date (unique per user), weight_kg, body_fat_pct, waist_cm, chest_cm, hips_cm, arm_cm, thigh_cm, note.

## 6. Calculation rules (services/nutrition.py)

* `nutrient = grams × per100g / 100` for every nutrient.
* Unit → grams resolution order: mass units (g, kg, oz, lb) by constant → food-specific serving unit → volume unit (ml, l, tsp=4.929 ml, tbsp=14.787 ml, cup=240 ml) × food density **only if configured** → otherwise a validation error (never assume 1 ml = 1 g).
* Recipes: totals = Σ ingredient nutrients. per-serving = total / servings. per-100 g = total / cooked_weight × 100 (or raw total weight when cooked weight unknown). Recipe units: `serving` and gram/kg (grams require a known yield weight).
* Values are kept unrounded end-to-end; the API returns floats; UI rounds (kcal → integer, macros → 1 decimal).

## 7. Replacement & adaptive engine

* **Similarity ranking**: for each candidate food, solve grams so its kcal matches the original contribution (clamped to sensible portions), then score `w_p·|Δprotein| + w_c·|Δcarbs| + w_f·|Δfat|` normalised by the original energy, with a same-category bonus. Returns suggested grams and deltas.
* **Adaptive suggestions** (never applied automatically): projected = consumed + upcoming. If projected exceeds target by more than tolerance, trim carb/fat-dense upcoming items first (protein-dense items protected), each item ≥ 50 % of its planned portion (≥ 75 % when the day is already over target — no aggressive compensation, never remove meals). If protein is projected short, propose increasing protein-dense upcoming items within energy room. Each suggestion carries before/after numbers; the user accepts per suggestion.

## 8. Natural-language entry

`"two chapatis, one bowl of daal and 150g beef"` → split on `,`/`and`/`+`/newlines → parse quantity (digits, fractions, number words, "half", "a/an") and unit (g, kg, ml, cup, bowl, tbsp, piece, slice, plate, serving…) → fuzzy-match the remainder against names and aliases (singularised) → return candidates with confidence. Missing quantity → flagged `needs_quantity`; unmatched → `unknown` (the user creates a custom food or logs an *estimate*, which is stored with `is_estimate=true`). Nothing is logged until the user confirms.

## 9. API surface (`/api/v1`)

`auth` (register, login, refresh, me) · `profile` (get/update, BMR/TDEE calc) · `targets` (versions, current, set) · `schedule` · `categories` (food + meal) · `foods` (search, CRUD, duplicate, archive, favorite, aliases, servings, recent) · `recipes` · `meal-templates` · `plans` (CRUD, days, meals, items, activate, duplicate) · `days/{date}` (materialised day: meals, budget, projections, swap, replace, adjust, add/remove items, mark eaten/skip, suggestions, accept) · `logs` (CRUD, quick/multi-item, estimate) · `parse` (NL) · `weights` · `analytics` (range summaries, gym vs rest, consistency, day detail) · `data` (export JSON/CSV, import JSON, reset).

## 10. Assumptions & ambiguities (decided, revisit anytime)

1. **Single active plan per user.** A weekly plan covers weekday variety; daily plans repeat every day.
2. **Day materialisation** happens lazily the first time a date is opened (today or future). Changing the plan later does not rewrite already-materialised days (there is a "Reset day to plan" action).
3. **Target day type** comes from the weekday schedule, overridable per date. If no gym/rest-specific target exists, `default` applies.
4. **BMR** uses Mifflin–St Jeor; TDEE multipliers 1.2/1.375/1.55/1.725/1.9; goal adjustment −20 % (fat loss), +10 % (muscle gain); protein 2.0 g/kg (muscle gain/fat loss) or 1.6 g/kg; fat 25 % energy; fibre 14 g/1000 kcal; carbs the remainder. All editable.
5. **Seed nutrition values** are transcribed, rounded reference values from cited tables (USDA FoodData Central SR Legacy, IFCT 2017, Pakistan FCT 2001) or recipe-based estimates for composite dishes. Every row records its source and confidence; composite dishes are always `estimate`. They are not lab-verified by this project — spot-check foods you rely on.
6. **Visual identity is configurable**: accent colour, theme (light/dark/system) and density are user/owner settings backed by CSS variables; the shipped default is a restrained neutral + green accent.
7. Tokens are stored client-side (localStorage) for the first version; moving to httpOnly cookies is a drop-in change on both sides.
