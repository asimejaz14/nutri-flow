# NutriLoop

**Nutrition that adapts to you.** A personal nutrition ledger for planning meals, logging what you actually eat, and adapting the rest of the day when plans change. It is built around everyday Pakistani and South Asian food, with international staples alongside.

- **Backend:** FastAPI · SQLAlchemy 2 · Alembic · PostgreSQL (local or Supabase)
- **Frontend:** Next.js 16 · React 19 · Tailwind CSS 4 · TanStack Query · Motion
- **No third-party nutrition APIs, food databases, auth or analytics.** All data stays in your database.

## What it does

| Area | Highlights |
|---|---|
| Today | A budget bar per nutrient shows what you've eaten (solid), what's still planned (hatched) and the headroom to target. It also has a meal timeline, one-tap "log as planned", per-day swaps/replacements/skips, and opt-in adaptive suggestions with before/after totals. |
| Logging | Search with recent and favourite foods. You can also type naturally ("2 chapatis, a bowl of daal and 150g chicken"), log saved meals and recipes, or enter estimates. It supports a multi-item list and undo. |
| Plans | Every-day, weekly or gym/rest plans. Weekday pinning, meal ordering, swaps, saved-meal loading, and plan totals vs target. |
| Library | 312 seeded foods with provenance and confidence. Your own foods, plus "customise" for built-ins (your copy shadows the original). Archive or delete without breaking history. Recipes with servings and cooked weight. Saved meals. |
| Journal | Week view of entries with immutable nutrition snapshots; editing an amount recalculates only that item. |
| Progress | Energy by day vs target, gym vs rest averages, weight trend, adherence, and week-by-week tables. |
| Settings | Profile with BMR/TDEE estimates, versioned targets (gym/rest split), training days, meal and food categories, and appearance. JSON/CSV export, JSON import, and reset with typed confirmation. |

See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the schema, engine rules and API, and [`docs/DESIGN.md`](docs/DESIGN.md) for the design direction.

## Running locally

Prerequisites: Python 3.12+, Node 20+, and PostgreSQL 15+ (or a Supabase project).

### 1. Database

```bash
createdb nutriloop
createdb nutriloop_test   # only needed for the test suite
```

**Supabase:** copy the connection string from *Project Settings → Database* and change the prefix to `postgresql+psycopg://`. For the transaction pooler (port 6543), set `DATABASE_POOL_MODE=transaction`. The migration enables row-level security on every table with no policies. The app connects as the database owner, and Supabase's public REST API cannot read the tables.

### 2. Backend

```bash
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env                  # then set DATABASE_URL and a long random JWT_SECRET
alembic upgrade head
python -m app.seed.seeder             # idempotent: re-running only applies changes
uvicorn app.main:app --port 8000
```

### 3. Frontend

```bash
cd frontend
npm install
cp .env.example .env.local            # BACKEND_URL defaults to http://127.0.0.1:8000
npm run dev                           # http://localhost:3000
```

The frontend proxies `/api/*` to the backend, so the session cookie stays first-party and no CORS setup is needed.

### Tests

```bash
cd backend && pytest -q               # uses TEST_DATABASE_URL; migrates and seeds it automatically
cd frontend && npm run lint           # TypeScript check
```

## Changing the visual identity

- **Per user:** *Settings → Appearance* sets the theme (light/dark/system), accent colour, typeface (Manrope, Inter, Geist, IBM Plex Sans) and density. The choice is saved to the account.
- **Product defaults:** design tokens live in `frontend/src/app/globals.css`. These include paper/surface/ink, the nutrient colours, radii and the type scale, for light and dark. Default preferences (accent `#1F7A55`, Manrope) are set in `frontend/src/components/theme.tsx` and `backend/app/services/account.py`. Nutrient colours are semantic and fixed across themes so charts read consistently.

## About the seed data

Values are rounded figures compiled from published food-composition references; each food records its source. Seeded foods are never marked "verified". Composite dishes such as karahi, biryani or nihari vary a lot between kitchens and are marked as estimates. For dishes you cook often, use a recipe or customise the food.

NutriLoop is a tracking tool, not medical advice. Its suggestions never go below an energy floor (the higher of 1,200 kcal and 80% of BMR) and are always opt-in.
