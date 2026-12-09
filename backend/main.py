import os
from contextlib import asynccontextmanager
from typing import Literal

import httpx
from fastapi import Depends, FastAPI, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import CheckConstraint, ForeignKey, String, UniqueConstraint, create_engine, select
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column

from metadata_lookup import MetadataSearch, SavedMetadata, router, source_url

engine = create_engine(os.environ["DATABASE_URL"], pool_pre_ping=True)


class Base(DeclarativeBase):
    pass


class Series(Base):
    __tablename__ = "series"
    __table_args__ = (UniqueConstraint("title", "kind"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(200))
    kind: Mapped[str] = mapped_column(String(10))


class Release(Base):
    __tablename__ = "releases"
    __table_args__ = (
        UniqueConstraint("series_id", "label", "edition"),
        CheckConstraint("rating BETWEEN 1 AND 10"),
    )
    id: Mapped[int] = mapped_column(primary_key=True)
    series_id: Mapped[int] = mapped_column(ForeignKey("series.id"))
    label: Mapped[str] = mapped_column(String(80))
    edition: Mapped[str] = mapped_column(String(100), default="")
    is_read: Mapped[bool] = mapped_column(default=False)
    rating: Mapped[int | None]
    review_notes: Mapped[str | None]


class Copy(Base):
    __tablename__ = "copies"
    id: Mapped[int] = mapped_column(primary_key=True)
    release_id: Mapped[int] = mapped_column(ForeignKey("releases.id"), index=True)
    variant: Mapped[str] = mapped_column(String(100), default="")
    location: Mapped[str] = mapped_column(String(100), default="")


class CopyMetadata(Base):
    __tablename__ = "copy_metadata"
    copy_id: Mapped[int] = mapped_column(ForeignKey("copies.id", ondelete="CASCADE"), primary_key=True)
    provider: Mapped[str] = mapped_column(String(16))
    source_id: Mapped[str] = mapped_column(String(32))
    isbn: Mapped[str] = mapped_column(String(20))
    upc: Mapped[str] = mapped_column(String(20))
    publisher: Mapped[str] = mapped_column(String(200))
    published: Mapped[str] = mapped_column(String(80))


class AddCopy(BaseModel):
    metadata: SavedMetadata | None = None
    title: str = Field(min_length=1, max_length=200)
    kind: Literal["Comic", "Manga"]
    label: str = Field(min_length=1, max_length=80)
    edition: str = Field(default="", max_length=100)
    variant: str = Field(default="", max_length=100)
    location: str = Field(default="", max_length=100)


class ReadingUpdate(BaseModel):
    is_read: bool


class ReviewUpdate(BaseModel):
    rating: int = Field(strict=True, ge=1, le=10)
    notes: str = Field(default="", max_length=10000)


@asynccontextmanager
async def lifespan(app):
    Base.metadata.create_all(engine)
    async with httpx.AsyncClient(timeout=6.0) as client:
        app.state.metadata = MetadataSearch(
            client, os.getenv("METRON_API_TOKEN", ""), os.getenv("OPEN_LIBRARY_CONTACT", "")
        )
        yield
    engine.dispose()


app = FastAPI(lifespan=lifespan)
app.include_router(router)


def database():
    with Session(engine) as session:
        yield session


@app.get("/api/collection")
def collection(db: Session = Depends(database)):
    query = select(Series, Release, Copy, CopyMetadata).join_from(Series, Release).join_from(
        Release, Copy
    ).outerjoin_from(Copy, CopyMetadata).order_by(Series.title, Release.label, Copy.id)
    return [
        {
            "id": copy.id, "release_id": release.id, "title": series.title,
            "kind": series.kind, "label": release.label, "edition": release.edition,
            "variant": copy.variant, "location": copy.location, "is_read": release.is_read,
            "rating": release.rating, "review_notes": release.review_notes,
            "metadata": {
                "provider": metadata.provider, "source_url": source_url(metadata.provider, metadata.source_id),
                "source_id": metadata.source_id, "isbn": metadata.isbn, "upc": metadata.upc,
                "publisher": metadata.publisher, "published": metadata.published,
            } if metadata else None,
        }
        for series, release, copy, metadata in db.execute(query)
    ]


@app.post("/api/copies", status_code=201)
def add_copy(data: AddCopy, db: Session = Depends(database)):
    from sqlalchemy.dialects.postgresql import insert

    title, label, edition = data.title.strip(), data.label.strip(), data.edition.strip()
    if not title or not label:
        raise HTTPException(422, "Enter a series title and issue or volume label.")
    series_id = db.scalar(insert(Series).values(title=title, kind=data.kind)
        .on_conflict_do_update(index_elements=["title", "kind"], set_={"title": title})
        .returning(Series.id))
    release_id = db.scalar(insert(Release).values(series_id=series_id, label=label, edition=edition)
        .on_conflict_do_update(index_elements=["series_id", "label", "edition"], set_={"label": label})
        .returning(Release.id))
    copy = Copy(release_id=release_id, variant=data.variant.strip(), location=data.location.strip())
    db.add(copy)
    db.flush()
    copy_id = copy.id
    if data.metadata:
        db.add(CopyMetadata(copy_id=copy_id, **data.metadata.model_dump()))
    db.commit()
    return {"id": copy_id}


def get_release(release_id, db):
    release = db.get(Release, release_id)
    if release is None:
        raise HTTPException(404, "Release not found.")
    return release


@app.put("/api/releases/{release_id}/reading", status_code=204)
def update_reading(release_id: int, data: ReadingUpdate, db: Session = Depends(database)):
    get_release(release_id, db).is_read = data.is_read
    db.commit()


@app.put("/api/releases/{release_id}/review", status_code=204)
def update_review(release_id: int, data: ReviewUpdate, db: Session = Depends(database)):
    release = get_release(release_id, db)
    release.rating = data.rating
    release.review_notes = data.notes.strip()
    db.commit()
