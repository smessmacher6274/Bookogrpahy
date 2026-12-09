import json
import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path

import httpx

from backfill_trial_tags import backfill_tags
from metadata_lookup import MetadataSearch


class BackfillTrialTagTests(unittest.IsolatedAsyncioTestCase):
    async def test_backfill_populates_legacy_tags_and_preserves_existing_edits(self):
        hits = []

        async def handler(request):
            if request.url.host == "kitsu.io":
                return httpx.Response(503)
            if request.url.path == "/books/OL1M.json":
                hits.append("unavailable")
                return httpx.Response(503)
            if request.url.path == "/books/OL8692999M.json":
                return httpx.Response(200, json={
                    "key": "/books/OL8692999M", "title": "One Piece", "isbn_13": ["9781569319017"],
                })
            reference = request.url.params["bibkeys"]
            hits.append(reference)
            return httpx.Response(200, json={reference: {
                "authors": [{"name": "Eiichiro Oda"}], "subjects": [{"name": "genre:adventure"}],
            }})

        book = {"title": "One Piece", "publisher": "Viz Media", "review": {"rating": 5},
                "source": {"provider": "openlibrary", "source_id": "OL8692999M"}}
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "test.sqlite3"
            with closing(sqlite3.connect(path)) as database, database:
                database.execute("CREATE TABLE trial_copies (id INTEGER PRIMARY KEY, body TEXT NOT NULL)")
                database.executemany("INSERT INTO trial_copies VALUES (?, ?)", [
                    (1, json.dumps(book)),
                    (2, json.dumps({**book, "tags": {
                        "genres": [], "creators": [], "personal": ["Funny"], "artists": [], "characters": [],
                    }})),
                    (3, json.dumps({**book, "source": {"provider": "openlibrary", "source_id": "OL1M"}})),
                ])

            async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as upstream:
                metadata = MetadataSearch(upstream)
                report = await backfill_tags(path, metadata)
                self.assertEqual((report["updated"], report["unavailable"]), (2, 1))
                retry = await backfill_tags(path, metadata)
                self.assertEqual((retry["updated"], retry["unavailable"]), (0, 1))

            with closing(sqlite3.connect(path)) as database:
                copies = {key: json.loads(body) for key, body in database.execute("SELECT * FROM trial_copies")}
            self.assertEqual(hits, ["OLID:OL8692999M", "unavailable", "unavailable"])
            self.assertEqual(copies[1], {**book, "tags": {
                "genres": ["Adventure"], "creators": ["Eiichiro Oda"], "personal": [],
                "authors": ["Eiichiro Oda"], "artists": ["Eiichiro Oda"], "characters": ["Monkey D. Luffy"],
            }})
            self.assertEqual(copies[2]["tags"], {
                "genres": [], "creators": [], "personal": ["Funny"], "authors": ["Eiichiro Oda"], "artists": [],
                "characters": [],
            })
            self.assertNotIn("tags", copies[3])
