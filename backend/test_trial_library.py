import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

import trial


class TrialLibraryTests(unittest.TestCase):
    def setUp(self):
        folder = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.object(trial, "DATABASE", Path(folder) / "test.sqlite3"))

    def add_copy(self, client, isbn, source_id="OL8692999M", **fields):
        response = client.post("/api/trial/copies", json={
            "title": "Example volume", "isbn": isbn,
            "source": {"provider": "openlibrary", "source_id": source_id}, **fields,
        })
        self.assertEqual(response.status_code, 201)
        return response.json()["id"]

    def test_reading_is_shared_by_equivalent_isbns_and_inherited_by_later_copies(self):
        with TestClient(trial.app) as client:
            first = self.add_copy(client, "9781569319017")
            second = self.add_copy(client, "1-56931-901-4", "OL1M")
            other = self.add_copy(client, "9781421536255")
            self.assertEqual(client.get("/api/trial/copies").json()[0]["reading"]["status"], "unread")
            progress = {"status": "reading", "progress": "Chapter 3"}
            update = client.put(f"/api/trial/copies/{first}/reading", json=progress)
            self.assertEqual(update.status_code, 200)
            self.assertCountEqual(update.json()["copy_ids"], [first, second])
            self.assertEqual(update.json()["reading"], progress)
            later = self.add_copy(client, "9781569319017")
            self.assertEqual(client.put(f"/api/trial/copies/{first}/reading", json={"status": "bogus"}).status_code, 422)

        with TestClient(trial.app) as client:
            copies = {copy["id"]: copy for copy in client.get("/api/trial/copies").json()}
            self.assertEqual(copies[other]["reading"]["status"], "unread")
            for copy_id in (first, second, later):
                self.assertEqual(copies[copy_id]["reading"], progress)

    def test_series_edits_and_wishlist_survive_restart(self):
        series = {"name": "Example", "unit": "issue", "labels": ["1", "2"], "expected": ["1", "2", "3"]}
        with TestClient(trial.app) as client:
            copy_id = self.add_copy(client, "9781569319017")
            route = f"/api/trial/copies/{copy_id}"
            client.put(route + "/review", json={"rating": 5})
            response = client.put(route + "/series", json=series)
            self.assertEqual(response.json()["series"], series)
            self.assertEqual(response.json()["review"]["rating"], 5)
            first = client.post("/api/trial/wishlist", json={"title": "Wanted", "code": "978-1-56931-901-7"})
            same = client.post("/api/trial/wishlist", json={"title": "Second label", "code": "1569319014"})
            self.assertEqual(first.status_code, 201)
            self.assertEqual(first.json()["id"], same.json()["id"])
            self.assertEqual(client.post("/api/trial/wishlist", json={"title": "Invalid", "code": "abc"}).status_code, 422)

        with TestClient(trial.app) as client:
            self.assertEqual(client.get("/api/trial/copies").json()[0]["series"], series)
            self.assertEqual(client.get("/api/trial/wishlist").json(), [first.json()])
            self.assertEqual(client.delete(f"/api/trial/wishlist/{first.json()['id']}").status_code, 204)
            self.assertEqual(client.get("/api/trial/wishlist").json(), [])
            self.assertEqual(len(client.get("/api/trial/copies").json()), 1)
