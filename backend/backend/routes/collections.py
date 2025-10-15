import uuid

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.orm import Session
from typing import Optional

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

    collection = db.query(database.CompanyCollection).get(collection_id)
    if not collection:
        from fastapi import HTTPException
        raise HTTPException(status_code=404, detail="Collection not found")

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
    """Move all companies from one collection to another in a single operation."""
    # Ensure collections exist
    source = db.query(database.CompanyCollection).get(collection_id)
    target = db.query(database.CompanyCollection).get(request.target_collection_id)
    if not source or not target:
        from fastapi import HTTPException
        raise HTTPException(status_code=404, detail="Collection not found")

    # Execute bulk update
    result = (
        db.query(database.Company)
        .filter(database.Company.collection_id == collection_id)
        .update({database.Company.collection_id: request.target_collection_id})
    )
    db.commit()

    return {"moved": int(result)}
