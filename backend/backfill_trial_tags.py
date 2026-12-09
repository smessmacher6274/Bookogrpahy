import asyncio
import json
import os
import sqlite3
from contextlib import closing

import httpx
from pydantic import ValidationError

from character_metadata import ONE_PIECE_ISBNS, clean_isbn
from metadata_lookup import MetadataSearch, ProviderUnavailable, SavedMetadata
from trial import DATABASE


async def backfill_tags(path, metadata):
    """Fill catalog tags, credit roles, and lead characters when their fields are absent."""
    result = {"updated": 0, "no_catalog_tags": 0, "unavailable": 0, "invalid_reference": 0}
    previous_default = json.dumps(["Monkey D. Luffy"])
    with closing(sqlite3.connect(path)) as database:
        rows = database.execute(
            "SELECT id, json_extract(body, '$.source'), json_extract(body, '$.isbn'), "
            "json_extract(body, '$.tags.characters') FROM trial_copies "
            "WHERE json_type(body, '$.tags.authors') IS NULL OR json_type(body, '$.tags.artists') IS NULL"
            " OR json_type(body, '$.tags.characters') IS NULL"
            " OR json_extract(body, '$.tags.characters') = json(?)",
            (previous_default,),
        ).fetchall()
        for copy_id, reference, isbn, characters in rows:
            expand_default = (clean_isbn(isbn or "") in ONE_PIECE_ISBNS
                              and characters == previous_default)
            try:
                source = SavedMetadata.model_validate_json(reference)
            except ValidationError:
                result["invalid_reference"] += 1
                continue
            try:
                matches = await metadata.details(source.provider, source.source_id, "",
                                                 cast=characters is None or expand_default)
                tags = matches[0].tags if matches else None
            except ProviderUnavailable:
                result["unavailable"] += 1
                continue
            if not tags or not (tags.genres or tags.creators or tags.authors or tags.artists or tags.characters):
                result["no_catalog_tags"] += 1
                continue
            groups = {"authors": tags.authors, "artists": tags.artists, "characters": tags.characters}
            missing_groups = {group for group, names in groups.items() if not names}
            with database:
                change = database.execute(
                    "UPDATE trial_copies SET body = json_insert(body, '$.tags', json(?)) "
                    "WHERE id = ? AND json_type(body, '$.tags') IS NULL",
                    (tags.model_dump_json(exclude=missing_groups), copy_id),
                )
                inserted = change.rowcount > 0
                updated = inserted
                if expand_default and len(tags.characters) > 1:
                    change = database.execute(
                        "UPDATE trial_copies SET body = json_set(body, '$.tags.characters', json(?)) "
                        "WHERE id = ? AND json_extract(body, '$.tags.characters') = json(?)",
                        (json.dumps(tags.characters), copy_id, previous_default),
                    )
                    updated |= change.rowcount > 0
                if not inserted:
                    for group, names in groups.items():
                        if not names:
                            continue
                        field = f"$.tags.{group}"
                        change = database.execute(
                            "UPDATE trial_copies SET body = json_insert(body, ?, json(?)) "
                            "WHERE id = ? AND json_type(body, ?) IS NULL",
                            (field, json.dumps(names), copy_id, field),
                        )
                        updated |= change.rowcount > 0
                result["updated"] += int(updated)
    return result


async def main():
    if not DATABASE.is_file():
        raise SystemExit("The trial database does not exist.")
    async with httpx.AsyncClient(timeout=8.0) as client:
        metadata = MetadataSearch(
            client, os.getenv("METRON_API_TOKEN", ""), os.getenv("OPEN_LIBRARY_CONTACT", ""),
        )
        print(json.dumps(await backfill_tags(DATABASE, metadata)))


if __name__ == "__main__":
    asyncio.run(main())
