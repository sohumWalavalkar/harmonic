from fastapi import APIRouter, Depends, Query, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session
import uuid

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
    """
    Move multiple companies to a different collection.
    """
    try:
        # Validate collection_id is a valid UUID
        try:
            collection_uuid = uuid.UUID(request.collection_id)
        except ValueError:
            raise HTTPException(
                status_code=400,
                detail=f"Invalid collection_id format: {request.collection_id}"
            )

        # Check if the target collection exists
        target_collection = (
            db.query(database.CompanyCollection)
            .filter(database.CompanyCollection.id == collection_uuid)
            .first()
        )

        if not target_collection:
            raise HTTPException(
                status_code=404,
                detail=f"Collection with id {request.collection_id} not found"
            )

        # Check if all companies exist
        existing_companies = (
            db.query(database.Company)
            .filter(database.Company.id.in_(request.company_ids))
            .all()
        )

        existing_ids = {company.id for company in existing_companies}
        missing_ids = set(request.company_ids) - existing_ids

        if missing_ids:
            raise HTTPException(
                status_code=404,
                detail=f"Companies not found: {list(missing_ids)}"
            )

        # Update all companies to the new collection
        updated_count = (
            db.query(database.Company)
            .filter(database.Company.id.in_(request.company_ids))
            .update(
                {"collection_id": collection_uuid},
                synchronize_session=False
            )
        )

        db.commit()

        return {
            "message": f"Successfully moved {updated_count} companies to {target_collection.collection_name}",
            "moved_count": updated_count,
            "target_collection": target_collection.collection_name
        }

    except HTTPException:
        raise
    except Exception as e:
        db.rollback()
        raise HTTPException(
            status_code=500,
            detail=f"Internal server error: {str(e)}"
        )
