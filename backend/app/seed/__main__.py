"""python -m app.seed  — validate and load seed data (idempotent)."""
import sys

from app.core.db import SessionLocal
from app.seed.loader import seed


def main() -> int:
    with SessionLocal() as db:
        rep = seed(db)
        if rep.errors:
            print("Seed validation failed:")
            for e in rep.errors:
                print("  -", e)
            db.rollback()
            return 1
        db.commit()
    print(f"Seed OK — foods inserted {rep.foods_inserted}, updated {rep.foods_updated}, unchanged {rep.foods_unchanged}; "
          f"new categories {rep.categories}, new sources {rep.sources}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
