import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

import trial


class TrialReviewTests(unittest.TestCase):
    def test_normalizes_creator_tags_on_save_and_on_legacy_reads(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(
            trial, "DATABASE", Path(directory) / "test.sqlite3"
        ), TestClient(trial.app) as client:
            draft = {"title": "Example book",
                     "source": {"provider": "openlibrary", "source_id": "OL8692999M"},
                     "tags": {"creators": ["尾田 栄一郎", "Eiichirō Oda", "Łukasz Żuk"]}}
            created = client.post("/api/trial/copies", json=draft).json()
            self.assertEqual(created["tags"]["creators"], ["Eiichiro Oda", "Lukasz Zuk"])
            with closing(trial.sqlite3.connect(trial.DATABASE)) as database, database:
                database.execute("UPDATE trial_copies SET body = json_set(body, '$.tags.creators', json(?)) WHERE id = ?",
                                 ('["尾田栄一郎"]', created["id"]))
            self.assertEqual(client.get("/api/trial/copies").json()[0]["tags"]["creators"], ["Eiichiro Oda"])

    def test_tags_can_be_saved_and_edited_without_replacing_the_review(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(
            trial, "DATABASE", Path(directory) / "test.sqlite3"
        ):
            draft = {"title": "Example book",
                     "source": {"provider": "openlibrary", "source_id": "OL8692999M"}}
            with TestClient(trial.app) as client:
                old = client.post("/api/trial/copies", json=draft).json()
                saved = client.post("/api/trial/copies", json={
                    **draft, "tags": {"genres": [" Fantasy ", "FANTASY", ""], "creators": ["Oda, Eiichiro"],
                                      "authors": ["Eiichiro Oda"], "artists": ["Eiichiro Oda", "Guest Artist"],
                                      "characters": [" Monkey D. Luffy ", "monkey d. luffy", "Nami"]},
                }).json()
                self.assertEqual(saved["tags"], {
                    "genres": ["Fantasy"], "creators": ["Oda, Eiichiro"], "personal": [],
                    "authors": ["Eiichiro Oda"], "artists": ["Eiichiro Oda", "Guest Artist"],
                    "characters": ["Monkey D. Luffy", "Nami"],
                })
                base = f"/api/trial/copies/{saved['id']}"
                review = {"rating": 5, "description": "Excellent."}
                self.assertEqual(client.put(base + "/review", json=review).json()["tags"], saved["tags"])
                edited = client.put(base + "/tags", json={"personal": ["Found Family"], "artists": []}).json()
                self.assertEqual(edited["review"], review)
                self.assertEqual(edited["tags"], {
                    "genres": [], "creators": [], "personal": ["Found Family"],
                    "authors": ["Eiichiro Oda"], "artists": [],
                    "characters": ["Monkey D. Luffy", "Nami"],
                })
                self.assertEqual(client.put(base + "/tags", json={"genres": [123]}).status_code, 422)
                self.assertEqual(client.put("/api/trial/copies/999/tags", json={}).status_code, 404)
                # Store the original pre-tag record shape.
                with trial.sqlite3.connect(trial.DATABASE) as database:
                    database.execute("UPDATE trial_copies SET body = json_remove(body, '$.tags') WHERE id = ?", (old["id"],))
                database.close()

            with TestClient(trial.app) as client:
                copies = {copy["id"]: copy for copy in client.get("/api/trial/copies").json()}
                self.assertEqual(copies[old["id"]]["tags"], {
                    "genres": [], "creators": [], "personal": [], "authors": [], "artists": [], "characters": [],
                })
                self.assertEqual(copies[saved["id"]]["tags"], edited["tags"])
                self.assertEqual(copies[saved["id"]]["review"], review)
                response = client.put(f"/api/trial/copies/{old['id']}/tags", json={"genres": ["Mystery"]})
                self.assertEqual(response.json()["tags"]["genres"], ["Mystery"])

    def test_review_stays_with_the_selected_copy_after_restart(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(
            trial, "DATABASE", Path(directory) / "test.sqlite3"
        ):
            draft = {
                "title": "Example book",
                "edition": "Paperback",
                "source": {"provider": "openlibrary", "source_id": "OL8692999M"},
            }
            with TestClient(trial.app) as client:
                first = client.post("/api/trial/copies", json=draft).json()
                other = client.post("/api/trial/copies", json=draft).json()
                endpoint = f"/api/trial/copies/{first['id']}/review"
                review = {"rating": 4, "description": "My favorite printing."}
                self.assertEqual(client.put(endpoint, json=review).status_code, 200)
                for bad_rating in (0, 6, True, 2.5, "3"):
                    self.assertEqual(client.put(endpoint, json={"rating": bad_rating}).status_code, 422)
                self.assertEqual(client.put("/api/trial/copies/999/review", json=review).status_code, 404)

            with TestClient(trial.app) as client:
                copies = {copy["id"]: copy for copy in client.get("/api/trial/copies").json()}
                self.assertEqual(copies[first["id"]]["review"], review)
                self.assertEqual(copies[first["id"]]["edition"], "Paperback")
                self.assertIsNone(copies[other["id"]].get("review"))
                self.assertEqual(client.put(endpoint, json={"description": "Updated."}).json()["review"],
                                 {"rating": None, "description": "Updated."})


if __name__ == "__main__":
    unittest.main()
