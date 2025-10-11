from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session
from sqlalchemy import update, func
from typing import Optional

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
