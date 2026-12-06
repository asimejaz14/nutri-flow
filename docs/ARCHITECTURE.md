# NutriLoop — Technical Architecture

> Nutrition that adapts to you.

NutriLoop is a self-contained personal nutrition system: profile and targets, a
local food database, recipes, diet plans, a food journal, natural-language
entry, and an adaptive daily budget engine. **No third-party nutrition, auth,
analytics, or recognition services are used.** All nutrition data lives in the
application's own Postgres database and is provided by version-controlled seed
files.

---

## 1. System overview

```
┌──────────────────────┐   same-origin /api/*   ┌──────────────────────────┐     SQL      ┌───────────────────┐
│ Next.js (App Router) │ ─────── rewrite ─────▶ │ FastAPI (Python 3.12+)   │ ───────────▶ │ Postgres 15+      │
│ React 19, TanStack Q │ ◀── JSON + httpOnly ── │ SQLAlchemy 2, Pydantic 2 │              │ (Supabase or local)│
│ Tailwind 4, Motion   │       cookie (JWT)     │ Nutrition engine (Decimal)│             │ pg_trgm for search │
└──────────────────────┘                        └──────────────────────────┘              └───────────────────┘
```

* **Frontend** proxies `/api/*` to the backend with a Next.js rewrite, so the
  session cookie stays first-party and CORS is not needed in production.
* **Backend** is a stateless FastAPI app. Sync SQLAlchemy sessions run in
  FastAPI's thread pool (simple, predictable transactions; no async ORM
  pitfalls). Business logic lives in `app/services/*`, routers are thin.
* **Database**: Postgres. Works with Supabase (direct or pooled connection) or
  a local instance. Alembic owns the schema.

### Supabase-specific hardening
Supabase exposes the `public` schema through PostgREST with the anonymous key.
Every NutriLoop table has **Row Level Security enabled with no policies**, so
PostgREST/anon access sees nothing, while the backend (connecting as the table
owner) is unaffected. When using the Supabase transaction pooler (port 6543)
set `DATABASE_POOL_MODE=transaction`: prepared statements are disabled
automatically.

---

## 2. Key decisions & resolved ambiguities

| Topic | Decision | Why |
|---|---|---|
| Authentication | Local email + password (Argon2id), JWT in httpOnly SameSite=Lax cookie. | Spec forbids external auth; data is owner-scoped for future multi-user use. |
| Precision | All nutrient values stored as `NUMERIC(12,4)` and computed with Python `Decimal`. Rounding happens **only** in the presentation layer. | Spec §12–13: consistent internal precision. |
| Core vs. extra nutrients | Energy, protein, carbs, fat, fiber, sugar are columns on `food` (fast filtering, similarity ranking in SQL). Optional nutrients (sodium, saturated fat, cholesterol, potassium, calcium, iron …) live in `food_nutrient` keyed by `nutrient_def`. | Hot-path queries stay index-friendly; long tail stays extensible. |
| Units | Mass units convert universally. Volume units convert **only** if the food has a `density_g_per_ml` or an explicit serving for that unit. Count-type servings (piece, slice, bowl, roti …) are food-specific `food_serving_unit` rows. | Spec §13: never assume 1 ml = 1 g. |
| History integrity | Every consumed item stores an immutable **snapshot**: food name, grams, totals for all core nutrients, extra nutrients JSON, and per-100 g basis. Editing/deleting foods or recipes never changes past logs. Foods are soft-deleted (`deleted_at`). | Spec §2, §3, §11, §17. |
| System vs. user foods | Seeded foods are global (`owner_id IS NULL`) and read-only. "Customise" creates a user copy (`derived_from_id`) which **shadows** the original in that user's search. | Idempotent seeding never overwrites user changes, because user changes never live in seeded rows. |
| Targets over time | `nutrition_target` rows are versioned by `effective_from` and day type (`default`, `gym`, `rest`). The target used on a day is frozen into `daily_nutrition_snapshot` the first time the day is touched. | Profile/target edits never rewrite history. |
| Planned vs. modified vs. consumed | Three separate layers: (1) **plan template** (`diet_plan` → `plan_day` → `planned_meal` → `planned_meal_item`), (2) **day plan** — a per-date copy made only when the user changes something that day (`day_plan` → `day_meal` → `day_meal_item`, with `change_type` and an audit `day_plan_change` log), (3) **food journal** (`food_log` → `food_log_item`). Planned meals are *never* counted as consumed. | Spec §4, §5, §13: never silently modify the original plan, never double-count. |
| Meal swap semantics | Swap = exchange the **contents** of two meal slots on a date (slot names/times stay). Replace-slot = load a saved meal or another planned meal into a slot. Replace-item = change one food (with ranked alternatives). | Matches how people describe "having dinner at lunch". |
| Recipes vs. saved meals | **Recipe**: a dish with yield (servings, optional cooked weight) — loggable by serving or grams. **Saved meal** (`meal_template`): a reusable combination of foods/recipes logged as a whole ("my usual breakfast"). | Distinct concepts with distinct maths. |
| Day type | Weekly `activity_schedule` decides gym/rest by weekday; a per-date override lives on the daily snapshot. | Gym-day vs rest-day targets & analytics. |
| NL entry | Rule-based parser in Python + `pg_trgm` similarity over names and aliases. Unknown foods → manual estimate workflow. | No external recognition APIs. |

### Assumptions (change-friendly)
* Single-tenant usage today; all user data carries `owner_id` and every query is owner-scoped.
* Internal storage is metric (kg, cm, g, ml). Imperial display is a preference.
* BMR uses Mifflin–St Jeor; TDEE = BMR × activity factor; goal adjustments (−20 % fat loss, +10 % muscle gain) produce *suggestions* the user can override.
* Visual identity (accent colour, typeface, theme, density) is **configurable** in Settings → Appearance and stored per user. Defaults are documented in `docs/DESIGN.md`.

---

## 3. Database schema

All tables have `id BIGINT IDENTITY` (or natural keys for lookup tables),
`created_at`, `updated_at` (`timestamptz`). User-owned tables have
`owner_id → app_user.id ON DELETE CASCADE` and an index leading with
`owner_id`.

### Identity & profile
| Table | Purpose / notable columns |
|---|---|
| `app_user` | email (unique, citext-like lower index), password_hash, display preferences JSON (`theme`, `accent`, `font`, `density`, `units`). |
| `user_profile` | 1:1 with user. name, birth_date, sex, height_cm, current_weight_kg, target_weight_kg, goal (`fat_loss`/`maintenance`/`muscle_gain`), activity_level, unit_system. |
| `profile_history` | Append-only JSON snapshot of the profile on every change. |
| `activity_schedule` | (owner, weekday 0–6) unique → day_type (`gym`/`rest`), workout_label, workout_time. |
| `nutrition_target` | owner, day_type (`default`/`gym`/`rest`), effective_from, energy_kcal, protein_g, carbs_g, fat_g, fiber_g. Unique (owner, day_type, effective_from). |

### Food database
| Table | Purpose / notable columns |
|---|---|
| `food_source` | key (unique), name, citation, url, notes. Provenance for seeds and user entries. |
| `food_category` | owner nullable (system vs user), name, slug, position. |
| `food` | owner nullable, seed_key (unique, system only), seed_hash, name, brand, description, category_id, preparation (`raw`, `cooked`, `boiled`, `grilled`, `fried`, `baked`, `roasted`, `steamed`, `dried`, `prepared`, `as_sold`), nutrition_basis (`raw_weight`, `cooked_weight`, `as_sold`, `prepared`), energy_kcal / protein_g / carbs_g / fat_g / fiber_g / sugar_g **per 100 g**, density_g_per_ml, default_serving_id, source_id, confidence (`verified`, `reference`, `estimate`), derived_from_id, is_archived, deleted_at, version. CHECK constraints keep values ≥ 0 and macros ≤ 100 g. |
| `food_alias` | food_id, alias. Trigram GIN index. |
| `nutrient_def` | code (PK: `sodium_mg`, `sat_fat_g`, …), name, unit, position. |
| `food_nutrient` | (food_id, nutrient_code) PK, amount_per_100g. |
| `food_serving_unit` | food_id, name (`piece`, `bowl`, `cup` …), grams, is_default. Unique (food_id, lower(name)). |
| `user_food_favorite` | (owner, food_id) PK. |

Search uses `pg_trgm` GIN indexes on `lower(food.name)` and `lower(food_alias.alias)`.

### Recipes & saved meals
| Table | Columns |
|---|---|
| `recipe` | owner, name, description, servings, cooked_weight_g (nullable), instructions, is_archived, deleted_at, version. |
| `recipe_ingredient` | recipe_id, food_id, position, quantity, unit, serving_unit_id, grams (resolved), note. |
| `meal_template` | owner, name, description, meal_category_id, is_archived. |
| `meal_template_item` | template_id, position, food_id XOR recipe_id, quantity, unit, serving_unit_id, grams. |

### Diet planning
| Table | Columns |
|---|---|
| `meal_category` | owner, name, position, default_time. (Breakfast, Lunch, Snack, Dinner seeded per user.) |
| `diet_plan` | owner, name, description, is_active (one active per owner – partial unique index), is_archived. |
| `plan_day` | plan_id, name, position, weekdays `smallint[]`, day_type (`any`/`gym`/`rest`). |
| `planned_meal` | plan_day_id, name, meal_category_id, position, time_of_day. |
| `planned_meal_item` | planned_meal_id, position, food_id XOR recipe_id, quantity, unit, serving_unit_id, grams. |
| `day_plan` | owner, date (unique per owner), source_plan_day_id. Created on first modification of a date. |
| `day_meal` | day_plan_id, source_planned_meal_id, name, meal_category_id, position, time_of_day, status (`planned`/`skipped`), is_modified. |
| `day_meal_item` | day_meal_id, source_item_id, food_id XOR recipe_id, quantity, unit, serving_unit_id, grams, change_type (`original`/`replaced`/`added`/`adjusted`/`swapped_in`), original JSON snapshot. |
| `day_plan_change` | Append-only audit: day_plan_id, action, summary, payload JSON, nutrition_before/after JSON. |

### Journal & progress
| Table | Columns |
|---|---|
| `food_log` | owner, log_date, logged_time, meal_category_id, day_meal_id (marks a planned meal completed), source (`manual`, `plan`, `template`, `recipe`, `natural_language`, `estimate`), note. |
| `food_log_item` | log_id, food_id / recipe_id (nullable, SET NULL), name_snapshot, quantity, unit_label, grams, energy_kcal … sugar_g **totals**, extra_nutrients JSON, basis_per_100g JSON, is_estimate. |
| `daily_nutrition_snapshot` | (owner, date) unique. day_type, day_type_override, frozen target columns, consumed totals, planned totals, entry counts. Maintained transactionally on every journal/plan mutation → history views & analytics are single-index scans. |
| `weight_entry` | (owner, entry_date) unique, weight_kg, body_fat_pct, measurements JSON (waist, chest, hips, arm, thigh, neck), note. |

---

## 4. Nutrition engine (`app/services/nutrition.py`)

```
grams    = resolve(quantity, unit, food)          # see unit rules above
nutrient = grams × nutrient_per_100g ÷ 100        # Decimal, full precision
recipe_total      = Σ ingredient nutrients
recipe_per_serving = recipe_total ÷ servings
recipe_per_100g    = recipe_total × 100 ÷ (cooked_weight_g or Σ ingredient grams)
```
* Logging a recipe: by `serving` or by grams of the finished dish.
* Remaining budget = target − consumed. Projected = consumed + remaining *uncompleted* planned meals.

### Replacement ranking
For an item contributing `E` kcal, every candidate food gets a calorie-matched
portion `p = E × 100 / kcal₁₀₀`. Distance (in SQL) =
`2·|ΔP| + 1·|ΔC| + 1·|ΔF|` (grams at portion `p`), with a bonus for the
same category and a penalty for absurd portions (< 15 g or > 4× the original).
The user may switch between *match calories* and *match protein* portions.

### Adaptive suggestions (`app/services/adaptive.py`)
1. Compute projected totals for the day.
2. If projected energy is above target (> 5 % tolerance): scale **carb/fat-dominant** items in remaining meals down, max −35 % per item, protein-dominant items untouched. Never below an energy floor of `max(1200, 0.8 × BMR)` and never below the protein target.
3. If below target: scale up, protein first.
4. If protein short: increase protein-dominant items or suggest higher-protein swaps.
5. If the target is already exceeded by consumed food alone: **no restriction suggestions** — the engine recommends keeping planned meals protein-forward and moving on (no meal skipping, no compensation into unhealthy territory).
All suggestions carry before/after totals and are only applied when accepted (as `adjusted` items in the day plan; template untouched).

### Natural-language parser (`app/services/nlp.py`)
Split on `,` `;` `and` `with` `plus` `&` → for each segment parse quantity
(digits, decimals, fractions, `½`, number words, `a`/`an`/`half`/`couple`),
unit (mass, volume, and serving words such as bowl, plate, piece, slice,
glass, cup, roti), then match the remainder against names and aliases using
trigram similarity plus exact-alias boosts. Output per item: candidates,
resolved grams, `needs_quantity`, `needs_unit`, `unknown`. Unknown items flow
into the estimated-entry form.

---

## 5. Seed data (`backend/app/seed/`)
* `data/sources.csv`, `data/categories.csv`, `data/nutrients.csv`, `data/foods.csv`.
* Each food row: seed key, name, aliases, category, preparation, basis, core nutrients per 100 g, optional extras, servings, source key, confidence.
* Seeder is idempotent: upsert by `seed_key`, compare a SHA-256 `seed_hash`; unchanged rows are untouched, changed seed rows are updated, user rows are never touched.
* `validate.py` checks energy ≈ Atwater (4/4/9, fiber 2), macro sums ≤ 100 g, positive serving grams, unique keys/aliases, known categories/sources — run in tests and before every seed.

---

## 6. API surface (prefix `/api`)
`auth` (register, login, logout, me) · `profile` (get/put, estimates) ·
`targets` (list, upsert, current) · `schedule` · `meal-categories` ·
`food-categories` · `foods` (search, CRUD, duplicate, archive, favorite,
recent, alternatives) · `recipes` (CRUD, duplicate, nutrition preview) ·
`meals` (saved meals CRUD) · `plans` (CRUD, duplicate, activate, days, meals,
items) · `day/{date}` (overview, swap, replace-slot, item replace/add/remove,
adjustments, reset) · `logs` (CRUD, log-planned-meal) · `parse` (NL) ·
`progress` (weights, history, analytics) · `data` (export JSON/CSV, import,
reset).

---

## 7. Module / implementation order
1. Schema + migrations + seed + validation (foundation).
2. Nutrition engine + unit conversion (+ tests).
3. Auth, profile, targets, schedule.
4. Foods & categories (search, CRUD, alternatives).
5. Recipes, saved meals.
6. Diet plans → day plan layer → swaps/replacements.
7. Journal + snapshots → adaptive engine → NL parser.
8. Progress & analytics, data export/import/reset.
9. Frontend: design system → shell → each module.

## 8. Testing
`pytest` against a real Postgres database (`TEST_DATABASE_URL`), each test in a
rolled-back transaction. Coverage: calculations, unit conversion, recipe yield
maths, swap/replace, planned vs consumed, history snapshots after food edits,
budget recalculation, adaptive engine edge cases, NL parser, idempotent
seeding, and seed validation.

## 9. Frontend (`frontend/src`)

| Path | Role |
|---|---|
| `app/(auth)` | Sign in / register (the browser time zone is sent at registration) |
| `app/onboarding` | Profile → estimated targets → training days → start choice |
| `app/(app)` | Authenticated shell: Today (`/`, `/day/[date]`), journal, plans, foods, recipes & saved meals, progress, settings |
| `components/day` | Day timeline, budget panel, item sheet (amount / similar foods / search), suggestions sheet |
| `components/log` | Global log sheet (`L` shortcut): search, describe (NLP), saved, estimate, multi-item list |
| `components/budget` | The three-state budget bar (eaten / planned / headroom) |
| `components/ui` | Design-system primitives: button, fields, responsive sheet (drawer on phones, dialog on desktop), segmented control, menu, confirm |
| `lib/portion.ts` | Client mirror of the unit maths for instant previews; the API stays authoritative |
| `lib/queries.ts` | TanStack Query hooks. Day-plan mutations return the full overview, which replaces the cache directly |

Theming: `ThemeProvider` applies the user's preferences (theme, accent, font, density) as CSS variables on `<html>`. An inline script applies the stored theme before first paint to avoid a flash. `cn()` uses tailwind-merge so call-site classes override component defaults.
