from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.orm import Session
from typing import Any, Literal, Optional, Union

from backend.db import database


router = APIRouter(
    prefix="/jobs",
    tags=["jobs"],
)


class EnqueueMovePayload(BaseModel):
    company_id: int
    to_collection_id: str


class EnqueueBulkMovePayload(BaseModel):
    company_ids: list[int]
    to_collection_id: str


class EnqueueMoveAllPayload(BaseModel):
    from_collection_id: str
    to_collection_id: str


class EnqueueRequest(BaseModel):
    action: Literal["MOVE_COMPANY", "BULK_MOVE_COMPANIES", "MOVE_ALL_COMPANIES"]
    payload: Union[EnqueueMovePayload, EnqueueBulkMovePayload, EnqueueMoveAllPayload]

    class Config:
        use_enum_values = True


class EnqueueResponse(BaseModel):
    job_id: int
    status: Literal["queued"]


@router.post("", response_model=EnqueueResponse)
def enqueue_job(request: EnqueueRequest, db: Session = Depends(database.get_db)):
    # Extract company_id based on action type
    company_id = None

    # Handle different payload types explicitly
    if request.action == "MOVE_COMPANY":
        payload = request.payload
        if hasattr(payload, 'company_id'):
            company_id = payload.company_id
    elif request.action == "BULK_MOVE_COMPANIES":
        payload = request.payload
        if hasattr(payload, 'company_ids') and payload.company_ids:
            company_id = payload.company_ids[0]
    elif request.action == "MOVE_ALL_COMPANIES":
        # For move-all, we don't have a specific company_id, so we'll leave it None
        company_id = None

    job = database.Job(
        action=request.action,
        payload=request.payload.model_dump(),
        company_id=company_id,
        status="pending",
    )
    db.add(job)
    db.commit()
    db.refresh(job)
    return EnqueueResponse(job_id=job.id, status="queued")


class JobStatusResponse(BaseModel):
    id: int
    status: Literal["pending", "processing", "done", "failed"]
    error: Optional[str] = None


@router.get("/{job_id}", response_model=JobStatusResponse)
def get_job_status(job_id: int, db: Session = Depends(database.get_db)):
    job = db.query(database.Job).get(job_id)
    if not job:
        from fastapi import HTTPException
        raise HTTPException(status_code=404, detail="Job not found")
    return JobStatusResponse(id=job.id, status=job.status, error=job.error)


