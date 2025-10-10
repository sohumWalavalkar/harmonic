from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session
from sqlalchemy import update

from backend.db import database

router = APIRouter(
    prefix="/companies",
    tags=["companies"],
)


class CompanyOutput(BaseModel):
    id: int
    company_name: str
    liked: bool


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
        )
        for company in companies
    ]


@router.get("", response_model=CompanyBatchOutput)
def get_companies(
    offset: int = Query(
        0, description="The number of items to skip from the beginning"
    ),
    limit: int = Query(10, description="The number of items to fetch"),
    db: Session = Depends(database.get_db),
):
    results = db.query(database.Company).offset(offset).limit(limit).all()

    count = db.query(database.Company).count()
    companies = fetch_companies_with_liked(db, [company.id for company in results])

    return CompanyBatchOutput(
        companies=companies,
        total=count,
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
