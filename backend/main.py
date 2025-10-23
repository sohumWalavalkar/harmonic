# app/main.py

import randomname
import random
from fastapi import FastAPI
from fastapi.concurrency import asynccontextmanager
from sqlalchemy import text
from sqlalchemy.orm import Session
from starlette.middleware.cors import CORSMiddleware

from backend.db import database
from backend.routes import collections, companies
from backend.routes import jobs


@asynccontextmanager
async def lifespan(app: FastAPI):
    database.Base.metadata.create_all(bind=database.engine)

    db = database.SessionLocal()
    # Ensure new columns exist (dev convenience; not a replacement for migrations)
    db.execute(text("""
ALTER TABLE IF EXISTS companies
  ADD COLUMN IF NOT EXISTS favorited BOOLEAN DEFAULT FALSE NOT NULL,
  ADD COLUMN IF NOT EXISTS status VARCHAR NULL,
  ADD COLUMN IF NOT EXISTS engagement VARCHAR NULL,
  ADD COLUMN IF NOT EXISTS company_type VARCHAR NULL,
  ADD COLUMN IF NOT EXISTS industry VARCHAR NULL;
"""))
    db.commit()
    if not db.query(database.Settings).get("seeded"):
        seed_database(db)

        db.add(database.Settings(setting_name="seeded"))
        db.commit()
        db.close()
    yield
    # Clean up...


app = FastAPI(lifespan=lifespan)


def seed_database(db: Session):
    db.execute(text("TRUNCATE TABLE company_collections CASCADE;"))
    db.execute(text("TRUNCATE TABLE companies CASCADE;"))
    db.execute(
        text("""
    DROP TRIGGER IF EXISTS throttle_updates_trigger ON companies;
    """)
    )
    db.commit()

    # Create collections first
    my_list = database.CompanyCollection(collection_name="My List")
    liked_companies = database.CompanyCollection(collection_name="Liked Companies List")
    companies_to_ignore = database.CompanyCollection(collection_name="Companies to Ignore List")

    db.add(my_list)
    db.add(liked_companies)
    db.add(companies_to_ignore)
    db.commit()

    # Create companies and assign them to collections
    companies = []

    status_options = [
        "contacted",
        "responded",
        "meeting-scheduled",
        "in-progress",
        "on-hold",
        "closed",
        None,
    ]
    engagement_options = [
        "hot-lead",
        "warm-lead",
        "cold-lead",
        "follow-up",
        None,
    ]
    company_type_options = [
        "startup",
        "enterprise",
        "sme",
        "nonprofit",
        None,
    ]
    industry_options = [
        "tech",
        "finance",
        "healthcare",
        "retail",
        "manufacturing",
        None,
    ]

    # First 10,000 companies go to "My List"
    for i in range(10000):
        companies.append(database.Company(
            company_name=randomname.get_name().replace("-", " ").title(),
            collection_id=my_list.id,
            favorited=(i % 97 == 0),
            status=random.choice(status_options),
            engagement=random.choice(engagement_options),
            company_type=random.choice(company_type_options),
            industry=random.choice(industry_options),
        ))

    # Next 10 companies go to "Liked Companies List" (also in My List)
    for i in range(10):
        companies.append(database.Company(
            company_name=randomname.get_name().replace("-", " ").title(),
            collection_id=liked_companies.id,
            favorited=(i % 2 == 0),
            status=random.choice(status_options),
            engagement=random.choice(engagement_options),
            company_type=random.choice(company_type_options),
            industry=random.choice(industry_options),
        ))

    # Next 50 companies go to "Companies to Ignore List"
    for i in range(50):
        companies.append(database.Company(
            company_name=randomname.get_name().replace("-", " ").title(),
            collection_id=companies_to_ignore.id,
            favorited=False,
            status=random.choice(status_options),
            engagement=random.choice(engagement_options),
            company_type=random.choice(company_type_options),
            industry=random.choice(industry_options),
        ))

    db.bulk_save_objects(companies)
    db.commit()

    # Create throttle trigger for companies table
    db.execute(
        text("""
CREATE OR REPLACE FUNCTION throttle_updates()
RETURNS TRIGGER AS $$
BEGIN
    PERFORM pg_sleep(0.1); -- Sleep for 100 milliseconds to simulate a slow update
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
    """)
    )

    db.execute(
        text("""
CREATE TRIGGER throttle_inserts_trigger
BEFORE INSERT ON companies
FOR EACH ROW
EXECUTE FUNCTION throttle_updates();
    """)
    )

    db.execute(
        text("""
CREATE TRIGGER throttle_updates_trigger
BEFORE UPDATE ON companies
FOR EACH ROW
EXECUTE FUNCTION throttle_updates();
    """)
    )
    db.commit()


app.include_router(companies.router)
app.include_router(collections.router)
app.include_router(jobs.router)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
