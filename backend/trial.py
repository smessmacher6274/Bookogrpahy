import json
import os
import sqlite3
from contextlib import asynccontextmanager, closing
from pathlib import Path

import httpx
from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, StringConstraints
from typing import Annotated

from book_tags import CREATOR_GROUPS, BookTags, creator_tags, suggested_group
from character_metadata import verified_main_characters
from metadata_lookup import MetadataSearch, ProviderUnavailable, SavedMetadata, cover_url, router
from trial_library import ReadingProgress, TrialSeries, WishlistEntry, release_key

TRIAL_ROOT = Path(__file__).resolve().parents[1] / ".local-trial"
DATABASE = Path(os.getenv("TRIAL_DATABASE", str(TRIAL_ROOT / "copies.sqlite3")))
FRONTEND = TRIAL_ROOT / "web"


class CopyDraft(BaseModel):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    volume: str = Field(default="", max_length=80)
    edition: str = Field(default="", max_length=100)
    printing: str = Field(default="", max_length=100)
    date: str = Field(default="", max_length=80)
    isbn: str = Field(default="", max_length=20)
    upc: str = Field(default="", max_length=20)
    publisher: str = Field(default="", max_length=200)
    variant: str = Field(default="", max_length=100)
    cover: str = Field(default="", max_length=800)
    source: SavedMetadata
    tags: BookTags = Field(default_factory=BookTags)
    series: TrialSeries | None = None


class CopyReview(BaseModel):
    rating: int | None = Field(default=None, strict=True, ge=1, le=5)
    description: str = Field(default="", max_length=10000)


@asynccontextmanager
async def lifespan(app):
    DATABASE.parent.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(DATABASE)) as database, database:
        database.execute("CREATE TABLE IF NOT EXISTS trial_copies (id INTEGER PRIMARY KEY, body TEXT NOT NULL)")
        database.execute("CREATE TABLE IF NOT EXISTS trial_wishlist "
                         "(id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, body TEXT NOT NULL)")
    async with httpx.AsyncClient(timeout=6.0) as client:
        app.state.metadata = MetadataSearch(
            client, os.getenv("METRON_API_TOKEN", ""), os.getenv("OPEN_LIBRARY_CONTACT", "")
        )
        yield


app = FastAPI(lifespan=lifespan)
app.include_router(router)


def saved_copy(copy_id, body):
    copy = json.loads(body)
    tags = copy.setdefault("tags", BookTags().model_dump())
    for group in CREATOR_GROUPS:
        tags[group] = creator_tags(tags.get(group, []))
    tags.setdefault("characters", [])
    copy.setdefault("reading", ReadingProgress().model_dump())
    return {"id": copy_id, **copy}


@app.get("/api/trial/copies")
def list_copies():
    with closing(sqlite3.connect(DATABASE)) as database:
        return [
            saved_copy(copy_id, body)
            for copy_id, body in database.execute("SELECT id, body FROM trial_copies ORDER BY id DESC")
        ]


@app.post("/api/trial/copies", status_code=201)
def save_copy(draft: CopyDraft):
    body = draft.model_dump()
    body["cover"] = cover_url(draft.cover)
    with closing(sqlite3.connect(DATABASE)) as database, database:
        database.execute("BEGIN IMMEDIATE")
        key = release_key(body)
        for (_, previous) in copy_records(database):
            if release_key(previous) == key and previous.get("reading"):
                body["reading"] = previous["reading"]
                break
        body.setdefault("reading", ReadingProgress().model_dump())
        cursor = database.execute("INSERT INTO trial_copies(body) VALUES (?)", (json.dumps(body),))
        return {"id": cursor.lastrowid, **body}


def copy_records(database):
    for copy_id, body in database.execute("SELECT id, body FROM trial_copies ORDER BY id DESC"):
        yield copy_id, json.loads(body)


@app.put("/api/trial/copies/{copy_id}/reading")
def save_reading(copy_id: int, reading: ReadingProgress):
    with closing(sqlite3.connect(DATABASE)) as database, database:
        database.execute("BEGIN IMMEDIATE")
        copies = dict(copy_records(database))
        if copy_id not in copies:
            raise HTTPException(404, "This copy could not be found.")
        key = release_key(copies[copy_id])
        copy_ids = [item_id for item_id, copy in copies.items() if release_key(copy) == key]
        database.executemany(
            "UPDATE trial_copies SET body = json_set(body, '$.reading', json(?)) WHERE id = ?",
            ((reading.model_dump_json(), item_id) for item_id in copy_ids),
        )
        return {"reading": reading, "copy_ids": copy_ids}


@app.put("/api/trial/copies/{copy_id}/series")
def save_series(copy_id: int, series: TrialSeries):
    return update_copy_field(copy_id, "series", series.model_dump_json())


@app.get("/api/trial/wishlist")
def list_wishlist():
    with closing(sqlite3.connect(DATABASE)) as database:
        return [{"id": item_id, **json.loads(body)} for item_id, body in database.execute(
            "SELECT id, body FROM trial_wishlist ORDER BY id DESC"
        )]


@app.post("/api/trial/wishlist", status_code=201)
def save_wishlist(entry: WishlistEntry):
    body = entry.model_dump()
    body["cover"] = cover_url(entry.cover)
    with closing(sqlite3.connect(DATABASE)) as database, database:
        database.execute("INSERT INTO trial_wishlist (code, body) VALUES (?, ?) ON CONFLICT (code) DO NOTHING",
                         (entry.code, json.dumps(body)))
        item_id, stored = database.execute("SELECT id, body FROM trial_wishlist WHERE code = ?",
                                           (entry.code,)).fetchone()
        return {"id": item_id, **json.loads(stored)}


@app.delete("/api/trial/wishlist/{item_id}", status_code=204)
def remove_wishlist(item_id: int):
    with closing(sqlite3.connect(DATABASE)) as database, database:
        database.execute("DELETE FROM trial_wishlist WHERE id = ?", (item_id,))
    return Response(status_code=204)


def update_copy_field(copy_id, field, value, *, merge=False):
    path = f"$.{field}"
    if merge:
        expression = "json_patch(COALESCE(json_extract(body, ?), '{}'), json(?))"
        parameters = (path, path, value, copy_id)
    else:
        expression = "json(?)"
        parameters = (path, value, copy_id)
    with closing(sqlite3.connect(DATABASE)) as database, database:
        row = database.execute(
            f"UPDATE trial_copies SET body = json_set(body, ?, {expression}) WHERE id = ? RETURNING body",
            parameters,
        ).fetchone()
        if row is None:
            raise HTTPException(404, "This copy could not be found.")
        return saved_copy(copy_id, row[0])


@app.put("/api/trial/copies/{copy_id}/review")
def save_review(copy_id: int, review: CopyReview):
    return update_copy_field(copy_id, "review", review.model_dump_json())


@app.put("/api/trial/copies/{copy_id}/tags")
def save_tags(copy_id: int, tags: BookTags):
    omitted_groups = {"authors", "artists", "characters"} - tags.model_fields_set
    return update_copy_field(copy_id, "tags", tags.model_dump_json(exclude=omitted_groups), merge=True)


@app.get("/api/trial/copies/{copy_id}/cast")
async def lookup_saved_cast(copy_id: int, request: Request):
    with closing(sqlite3.connect(DATABASE)) as database:
        row = database.execute("SELECT body FROM trial_copies WHERE id = ?", (copy_id,)).fetchone()
    if row is None:
        raise HTTPException(404, "This copy could not be found.")
    copy = json.loads(row[0])
    source = SavedMetadata.model_validate(copy["source"])
    verified = verified_main_characters(copy.get("isbn", ""))
    try:
        matches = await request.app.state.metadata.details(source.provider, source.source_id, "", cast=True)
    except ProviderUnavailable as exc:
        if not verified:
            raise HTTPException(503, str(exc)) from exc
        matches = []
    match = next(iter(matches), None)
    return {
        "characters": suggested_group([*verified, *(match.tags.characters if match else [])]),
        "suggestions": match.character_suggestions if match else [],
        "series_cast": bool(match and match.series_cast),
    }


app.mount("/", StaticFiles(directory=FRONTEND, html=True, check_dir=False), name="trial")
