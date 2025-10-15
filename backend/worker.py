import time
from contextlib import contextmanager
from typing import Optional

from sqlalchemy import update

from backend.db import database


@contextmanager
def session_scope():
    session = database.SessionLocal()
    try:
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


def process_move_company(session: database.SessionLocal, job: database.Job) -> None:
    payload = job.payload or {}
    company_id = payload.get("company_id")
    to_collection_id = payload.get("to_collection_id")
    if company_id is None or to_collection_id is None:
        raise ValueError("Invalid MOVE_COMPANY payload")

    session.execute(
        update(database.Company)
        .where(database.Company.id == company_id)
        .values(collection_id=to_collection_id)
    )


def process_bulk_move_companies(session: database.SessionLocal, job: database.Job) -> None:
    payload = job.payload or {}
    company_ids = payload.get("company_ids", [])
    to_collection_id = payload.get("to_collection_id")
    if not company_ids or to_collection_id is None:
        raise ValueError("Invalid BULK_MOVE_COMPANIES payload")

    from sqlalchemy import update
    session.execute(
        update(database.Company)
        .where(database.Company.id.in_(company_ids))
        .values(collection_id=to_collection_id)
    )


def process_move_all_companies(session: database.SessionLocal, job: database.Job) -> None:
    payload = job.payload or {}
    from_collection_id = payload.get("from_collection_id")
    to_collection_id = payload.get("to_collection_id")
    if from_collection_id is None or to_collection_id is None:
        raise ValueError("Invalid MOVE_ALL_COMPANIES payload")

    from sqlalchemy import update
    session.execute(
        update(database.Company)
        .where(database.Company.collection_id == from_collection_id)
        .values(collection_id=to_collection_id)
    )


def process_job(session: database.SessionLocal, job: database.Job) -> None:
    if job.action == "MOVE_COMPANY":
        process_move_company(session, job)
    elif job.action == "BULK_MOVE_COMPANIES":
        process_bulk_move_companies(session, job)
    elif job.action == "MOVE_ALL_COMPANIES":
        process_move_all_companies(session, job)
    else:
        raise ValueError(f"Unknown job action: {job.action}")


def run_once(max_jobs: int = 50) -> int:
    processed = 0
    with session_scope() as session:
        try:
            pending = (
                session.query(database.Job)
                .filter(database.Job.status == "pending")
                .order_by(database.Job.created_at.asc())
                .limit(max_jobs)
                .all()
            )
        except Exception as e:
            # Table might not exist yet, wait for API to create it
            # Don't print the full error to avoid spam
            if "relation \"jobs\" does not exist" in str(e):
                return 0
            else:
                print(f"Unexpected error querying jobs: {e}")
                return 0

        for job in pending:
            job.status = "processing"
            session.add(job)
            session.commit()
            try:
                process_job(session, job)
                job.status = "done"
                job.error = None
            except Exception as e:
                job.status = "failed"
                job.error = str(e)
            finally:
                session.add(job)
                session.commit()
                # simulate throttle sleep of 100ms
                time.sleep(0.1)
                processed += 1

    return processed


def main() -> None:
    # Give the API time to start up and create tables
    print("Worker starting up, waiting for API to initialize...")
    time.sleep(5)

    while True:
        count = run_once()
        # If nothing was processed, small backoff
        if count == 0:
            time.sleep(0.5)


if __name__ == "__main__":
    main()


