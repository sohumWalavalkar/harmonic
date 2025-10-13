from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session
from sqlalchemy import update, func
from typing import Optional
import json
import threading
import time
import uuid as _uuid

from backend.db import database

router = APIRouter(
    prefix="/companies",
    tags=["companies"],
)


class CompanyOutput(BaseModel):
    id: int
    company_name: str
    liked: bool
    favorited: bool
    status: Optional[str] = None
    engagement: Optional[str] = None
    company_type: Optional[str] = None
    industry: Optional[str] = None


class CompanyBatchOutput(BaseModel):
    companies: list[CompanyOutput]
    total: int


class BulkMoveRequest(BaseModel):
    company_ids: list[int]
    collection_id: str


def fetch_companies_with_liked(
    db: Session, company_ids: list[int]
) -> list[CompanyOutput]:
    liked_list = (
        db.query(database.CompanyCollection)
        .filter(database.CompanyCollection.collection_name == "Liked Companies List")
        .first()
    )

    companies = (
        db.query(database.Company).filter(database.Company.id.in_(company_ids)).all()
    )

    return [
        CompanyOutput(
            id=company.id,
            company_name=company.company_name,
            liked=company.collection_id == liked_list.id if liked_list else False,
            favorited=getattr(company, "favorited", False),
            status=getattr(company, "status", None),
            engagement=getattr(company, "engagement", None),
            company_type=getattr(company, "company_type", None),
            industry=getattr(company, "industry", None),
        )
        for company in companies
    ]


class CompanyLabelsUpdate(BaseModel):
    favorited: Optional[bool] = None
    status: Optional[str] = None
    engagement: Optional[str] = None
    company_type: Optional[str] = None
    industry: Optional[str] = None


@router.get("", response_model=CompanyBatchOutput)
def get_companies(
    offset: int = Query(
        0, description="The number of items to skip from the beginning"
    ),
    limit: int = Query(10, description="The number of items to fetch"),
    q: Optional[str] = Query(None, description="Search by company name (case-insensitive)"),
    db: Session = Depends(database.get_db),
):
    query = db.query(database.Company)

    if q:
        like_pattern = f"%{q}%"
        query = query.filter(func.lower(database.Company.company_name).like(func.lower(like_pattern)))

    total_count = query.count()
    results = query.offset(offset).limit(limit).all()

    companies = fetch_companies_with_liked(db, [company.id for company in results])

    return CompanyBatchOutput(
        companies=companies,
        total=total_count,
    )


@router.post("/bulk-move")
def bulk_move_companies(
    request: BulkMoveRequest,
    db: Session = Depends(database.get_db),
):
    """Move multiple companies to a different collection"""

    # Verify the target collection exists
    target_collection = db.query(database.CompanyCollection).filter(
        database.CompanyCollection.id == request.collection_id
    ).first()

    if not target_collection:
        from fastapi import HTTPException
        raise HTTPException(status_code=404, detail="Target collection not found")

    # Update all companies to the new collection
    db.execute(
        update(database.Company)
        .where(database.Company.id.in_(request.company_ids))
        .values(collection_id=request.collection_id)
    )

    db.commit()

    return {"message": f"Moved {len(request.company_ids)} companies to {target_collection.collection_name}"}


class StartBulkMoveJobRequest(BaseModel):
    company_ids: list[int]
    collection_id: _uuid.UUID


class JobStatusResponse(BaseModel):
    id: _uuid.UUID
    status: str
    operation: str
    progress: int
    total: int
    error_message: Optional[str] = None


def _run_bulk_move_job(job_id: _uuid.UUID, company_ids: list[int], target_collection_id: _uuid.UUID):
    db = database.SessionLocal()
    try:
        job = db.query(database.Job).get(job_id)
        if not job:
            return
        job.status = "processing"
        job.updated_at = func.now()
        job.total = len(company_ids)
        job.progress = 0
        db.add(job)
        db.commit()

        batch_size = 100
        moved = 0
        for i in range(0, len(company_ids), batch_size):
            batch_ids = company_ids[i:i+batch_size]
            if not batch_ids:
                continue
            # Simulate work
            time.sleep(0.1)
            db.execute(
                update(database.Company)
                .where(database.Company.id.in_(batch_ids))
                .values(collection_id=target_collection_id)
            )
            db.commit()
            moved += len(batch_ids)
            job = db.query(database.Job).get(job_id)
            if not job:
                break
            job.progress = moved
            job.updated_at = func.now()
            db.add(job)
            db.commit()

        job = db.query(database.Job).get(job_id)
        if job:
            job.status = "completed"
            job.updated_at = func.now()
            db.add(job)
            db.commit()
    except Exception as e:
        job = db.query(database.Job).get(job_id)
        if job:
            job.status = "failed"
            job.error_message = str(e)
            job.updated_at = func.now()
            db.add(job)
            db.commit()
    finally:
        db.close()


@router.post("/bulk-move-async", response_model=JobStatusResponse)
def start_bulk_move_job(
    request: StartBulkMoveJobRequest,
    db: Session = Depends(database.get_db),
):
    target_collection = db.query(database.CompanyCollection).get(request.collection_id)
    if not target_collection:
        from fastapi import HTTPException
        raise HTTPException(status_code=404, detail="Target collection not found")

    job = database.Job(
        status="queued",
        operation="bulk-move",
        payload=json.dumps({
            "company_ids": request.company_ids,
            "collection_id": str(request.collection_id),
        }),
        total=len(request.company_ids),
        progress=0,
    )
    db.add(job)
    db.commit()
    db.refresh(job)

    t = threading.Thread(
        target=_run_bulk_move_job,
        args=(job.id, request.company_ids, request.collection_id),
        daemon=True,
    )
    t.start()

    return JobStatusResponse(
        id=job.id,
        status=job.status,
        operation=job.operation,
        progress=job.progress,
        total=job.total,
        error_message=job.error_message,
    )


@router.get("/jobs/{job_id}", response_model=JobStatusResponse)
def get_job_status(job_id: _uuid.UUID, db: Session = Depends(database.get_db)):
    job = db.query(database.Job).get(job_id)
    if not job:
        from fastapi import HTTPException
        raise HTTPException(status_code=404, detail="Job not found")
    return JobStatusResponse(
        id=job.id,
        status=job.status,
        operation=job.operation,
        progress=job.progress,
        total=job.total,
        error_message=job.error_message,
    )


@router.patch("/{company_id}/labels", response_model=CompanyOutput)
def update_company_labels(
    company_id: int,
    update: CompanyLabelsUpdate,
    db: Session = Depends(database.get_db),
):
    company = db.query(database.Company).get(company_id)
    if not company:
        from fastapi import HTTPException
        raise HTTPException(status_code=404, detail="Company not found")

    # Apply provided fields only
    if update.favorited is not None:
        company.favorited = update.favorited
    if update.status is not None:
        company.status = update.status
    if update.engagement is not None:
        company.engagement = update.engagement
    if update.company_type is not None:
        company.company_type = update.company_type
    if update.industry is not None:
        company.industry = update.industry

    db.add(company)
    db.commit()
    db.refresh(company)

    # Return with liked derived
    liked_list = (
        db.query(database.CompanyCollection)
        .filter(database.CompanyCollection.collection_name == "Liked Companies List")
        .first()
    )

    return CompanyOutput(
        id=company.id,
        company_name=company.company_name,
        liked=company.collection_id == liked_list.id if liked_list else False,
        favorited=getattr(company, "favorited", False),
        status=getattr(company, "status", None),
        engagement=getattr(company, "engagement", None),
        company_type=getattr(company, "company_type", None),
        industry=getattr(company, "industry", None),
    )
