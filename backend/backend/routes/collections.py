import uuid

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.orm import Session
from typing import Optional
import json
import threading
import time

from backend.db import database
from backend.routes.companies import (
    CompanyBatchOutput,
    fetch_companies_with_liked,
)

router = APIRouter(
    prefix="/collections",
    tags=["collections"],
)


class CompanyCollectionMetadata(BaseModel):
    id: uuid.UUID
    collection_name: str


class CompanyCollectionOutput(CompanyBatchOutput, CompanyCollectionMetadata):
    pass


@router.get("", response_model=list[CompanyCollectionMetadata])
def get_all_collection_metadata(
    db: Session = Depends(database.get_db),
):
    collections = db.query(database.CompanyCollection).all()

    return [
        CompanyCollectionMetadata(
            id=collection.id,
            collection_name=collection.collection_name,
        )
        for collection in collections
    ]


@router.get("/{collection_id}", response_model=CompanyCollectionOutput)
def get_company_collection_by_id(
    collection_id: uuid.UUID,
    offset: int = Query(
        0, description="The number of items to skip from the beginning"
    ),
    limit: int = Query(10, description="The number of items to fetch"),
    q: Optional[str] = Query(None, description="Search by company name (case-insensitive)"),
    db: Session = Depends(database.get_db),
):
    collection = db.query(database.CompanyCollection).get(collection_id)
    if not collection:
        from fastapi import HTTPException
        raise HTTPException(status_code=404, detail=f"Collection not found: {collection_id}")

    query = (
        db.query(database.Company)
        .filter(database.Company.collection_id == collection_id)
    )

    if q:
        like_pattern = f"%{q}%"
        query = query.filter(func.lower(database.Company.company_name).like(func.lower(like_pattern)))

    total_count = query.count()

    results = query.offset(offset).limit(limit).all()
    companies = fetch_companies_with_liked(db, [company.id for company in results])

    return CompanyCollectionOutput(
        id=collection_id,
        collection_name=collection.collection_name,
        companies=companies,
        total=total_count,
    )


class MoveAllRequest(BaseModel):
    target_collection_id: uuid.UUID


@router.post("/{collection_id}/move-all")
def move_all_companies_in_collection(
    collection_id: uuid.UUID,
    request: MoveAllRequest,
    db: Session = Depends(database.get_db),
):
    """Move all companies from one collection to another in a single operation (synchronous)."""
    # Preserve existing sync endpoint for compatibility
    source = db.query(database.CompanyCollection).get(collection_id)
    target = db.query(database.CompanyCollection).get(request.target_collection_id)
    if not source:
        from fastapi import HTTPException
        raise HTTPException(status_code=404, detail=f"Source collection not found: {collection_id}")
    if not target:
        from fastapi import HTTPException
        raise HTTPException(status_code=404, detail=f"Target collection not found: {request.target_collection_id}")

    result = (
        db.query(database.Company)
        .filter(database.Company.collection_id == collection_id)
        .update({database.Company.collection_id: request.target_collection_id})
    )
    db.commit()

    return {"moved": int(result)}


class StartMoveAllJobRequest(BaseModel):
    target_collection_id: uuid.UUID


class JobStatusResponse(BaseModel):
    id: uuid.UUID
    status: str
    operation: str
    progress: int
    total: int
    error_message: Optional[str] = None


def _run_move_all_job(job_id: uuid.UUID, source_collection_id: uuid.UUID, target_collection_id: uuid.UUID):
    """Background worker function to simulate long-running move-all with progress updates."""
    db = database.SessionLocal()
    try:
        job = db.query(database.Job).get(job_id)
        if not job:
            return
        job.status = "processing"
        job.updated_at = func.now()
        db.add(job)
        db.commit()

        # Query IDs first
        company_ids = [row.id for row in db.query(database.Company.id).filter(database.Company.collection_id == source_collection_id).all()]
        total = len(company_ids)
        job.total = total
        job.progress = 0
        db.add(job)
        db.commit()

        batch_size = 100
        moved = 0
        for i in range(0, total, batch_size):
            batch_ids = company_ids[i:i+batch_size]
            if not batch_ids:
                continue
            # Simulate slow processing to mimic ECS task workload
            time.sleep(0.1)

            db.execute(
                database.Company.__table__.update()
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


@router.post("/{collection_id}/move-all-async", response_model=JobStatusResponse)
def start_move_all_job(
    collection_id: uuid.UUID,
    request: StartMoveAllJobRequest,
    db: Session = Depends(database.get_db),
):
    """Start an async move-all job. Returns job metadata immediately."""
    source = db.query(database.CompanyCollection).get(collection_id)
    target = db.query(database.CompanyCollection).get(request.target_collection_id)
    if not source:
        from fastapi import HTTPException
        raise HTTPException(status_code=404, detail=f"Source collection not found: {collection_id}")
    if not target:
        from fastapi import HTTPException
        raise HTTPException(status_code=404, detail=f"Target collection not found: {request.target_collection_id}")

    job = database.Job(
        status="queued",
        operation="move-all",
        payload=json.dumps({
            "source_collection_id": str(collection_id),
            "target_collection_id": str(request.target_collection_id),
        }),
        total=0,
        progress=0,
    )
    db.add(job)
    db.commit()
    db.refresh(job)

    # Launch background thread (local dev). In production, replace with ECS task.
    t = threading.Thread(
        target=_run_move_all_job,
        args=(job.id, collection_id, request.target_collection_id),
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
def get_job_status(job_id: uuid.UUID, db: Session = Depends(database.get_db)):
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

