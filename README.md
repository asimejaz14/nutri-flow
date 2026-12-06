# NutriLoop

**Nutrition that adapts to you.** A self-contained personal nutrition manager: body profile and targets, your own food database, recipes and saved meals, daily/weekly diet plans, an honest food journal, and an adaptive engine that suggests changes to the rest of your day. No third-party nutrition APIs — all data lives in your Postgres.

```
backend/    FastAPI · SQLAlchemy 2 · Alembic · Postgres (Supabase-compatible) · JWT
frontend/   Next.js 16 (App Router) · TypeScript · Tailwind v4 · Motion · TanStack Query
docs/       ARCHITECTURE.md — schema, the plan/day/journal model, calculation rules, assumptions
```

## Quick start (local)

Prereqs: Python 3.12+, Node 20+, Docker (for local Postgres) **or** a Supabase project.

```powershell
docker compose up -d                       # Postgres on localhost:5433 (+ nutriloop_test DB)
```

```powershell
cd backend; python -m venv .venv; .venv\Scripts\pip install -r requirements-dev.txt
```

```powershell
cd backend; copy .env.example .env         # then set JWT_SECRET to a long random string
```

```powershell
cd backend; .venv\Scripts\alembic upgrade head; .venv\Scripts\python -m app.seed
```

```powershell
cd backend; .venv\Scripts\uvicorn app.main:app --reload --port 8000
```

```powershell
cd frontend; npm install; copy .env.example .env.local; npm run dev
```

Open http://localhost:3000 and create an account (onboarding sets up your profile and targets). API docs: http://localhost:8000/docs.

**Demo data (optional):** with the API running, `backend\.venv\Scripts\python backend\scripts\seed_demo.py` creates `demo@example.com` / `nutriloop-demo` with a weekly plan, 3+ weeks of journal history and weigh-ins. Local development only.

## Using Supabase

NutriLoop only uses Supabase as a Postgres host (no Supabase Auth/SDK). Put your connection string in `backend/.env`:

```
DATABASE_URL=postgresql+psycopg://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:6543/postgres?sslmode=require
```

The transaction pooler (port 6543) works — prepared statements are disabled in the driver. `pg_trgm` is enabled by the first migration (it's available on Supabase). Then run `alembic upgrade head` and `python -m app.seed`.

## Tests

```powershell
cd backend; .venv\Scripts\python -m pytest -q
```

45 tests: nutrition maths, unit conversions (no 1 ml = 1 g assumption), recipes/yields, similarity ranking, the adaptive engine (no unhealthy compensation), NL parsing, seed validation and idempotency, and end-to-end API flows — planned vs consumed (no double counting), swaps, replacements and reverts, historical snapshots surviving food edits/deletes, immutable target versions, gym/rest targets, export/import/reset. Tests use the `nutriloop_test` database (`TEST_DATABASE_URL` to override).

## Seed data

`backend/app/seed/data/foods.psv` holds 273 foods (Pakistani and South Asian staples, home-cooked dishes, international foods, beverages and packaged foods) with aliases (e.g. *roti, chawal, anda, dahi, daal*), serving units, densities, source and confidence. Reference values are rounded transcriptions from USDA FoodData Central (SR Legacy), IFCT 2017 and the Pakistan FCT; composite dishes and packaged foods are always marked **estimate**. They are not lab-verified by this project — spot-check foods you rely on. Seeding validates every row (macro sums, energy vs Atwater, fibre ≤ carbs, densities…) and is idempotent: re-running never duplicates, and never touches your edits (editing a seed food creates your personal copy).

## Visual identity

Theme (light/dark/system), accent colour and density are configurable in **Settings → Appearance**, driven by CSS variables in `frontend/src/app/globals.css`. Convention used throughout: **solid = eaten, outline/hatched = planned**.
