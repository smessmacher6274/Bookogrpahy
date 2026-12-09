import asyncio
import unittest

import httpx

from main import app
from metadata_lookup import MetadataSearch

ISBN = "9781569319017"
UPC = "75960609558200111"
ISSUE = {"id": 50, "series": {"name": "Example", "volume": 1, "year_began": 2018},
         "number": "1", "upc": "75960609558200110"}
BOOK = {"key": "/books/OL8692999M", "title": "One Piece, Vol. 1", "isbn_13": [ISBN]}
BOOK_SEARCH = {"docs": [{"title": BOOK["title"], "editions": {"docs": [BOOK]}}]}


class MetadataRouteTests(unittest.IsolatedAsyncioTestCase):
    async def request(self, path, handler, token="test-token", **params):
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as upstream:
            app.state.metadata = MetadataSearch(upstream, token=token)
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),
                                         base_url="http://test") as client:
                return await client.get("/api/metadata/" + path, params=params)

    async def test_formatted_isbn_routes_to_open_library_even_when_comic_is_selected(self):
        async def handler(request):
            if request.url.path == "/api/books":
                self.assertEqual(request.url.params["bibkeys"], "OLID:OL8692999M")
                return httpx.Response(200, json={"OLID:OL8692999M": {
                    "authors": [{"name": "Eiichiro Oda"}],
                    "subjects": [{"name": "genre:adventure"}, {"name": "genre:science fantasy"},
                                 {"name": "universe:One Piece"}, {"name": "Libraries"}],
                }})
            self.assertEqual(str(request.url), f"https://openlibrary.org/isbn/{ISBN}.json")
            return httpx.Response(200, json=BOOK)

        response = await self.request("search", handler, q="978-1-56931-901-7", kind="Comic")
        self.assertEqual(response.status_code, 200)
        match = response.json()["matches"][0]
        self.assertEqual((match["title"], match["label"], match["isbn"]), ("One Piece", "1", ISBN))
        self.assertEqual(match["tags"]["genres"], ["Adventure", "Science Fantasy"])
        self.assertEqual(match["tags"]["creators"], ["Eiichiro Oda"])
        self.assertEqual(match["tags"]["authors"], ["Eiichiro Oda"])
        self.assertEqual(match["tags"]["artists"], ["Eiichiro Oda"])
        self.assertEqual(match["tags"]["characters"], ["Monkey D. Luffy"])

    async def test_openlibrary_details_enrich_sparse_title_matches_by_edition(self):
        async def handler(request):
            if request.url.path == "/api/books":
                return httpx.Response(200, json={"OLID:OL8692999M": {
                    "authors": [{"name": "Eiichiro Oda"}], "subjects": [{"name": "genre:adventure"}],
                }})
            return httpx.Response(200, json=BOOK)

        response = await self.request("openlibrary/OL8692999M", handler)
        self.assertEqual(response.json()[0]["tags"]["genres"], ["Adventure"])
        self.assertEqual(response.json()[0]["isbn"], ISBN)

    async def test_uses_latin_creator_names_and_reads_author_profiles_for_non_latin_names(self):
        async def handler(request):
            if request.url.path == "/api/books":
                return httpx.Response(200, json={"OLID:OL8692999M": {"authors": [
                    {"name": "尾田栄一郎"},
                    {"name": "荒川弘", "url": "http://openlibrary.org/authors/OL44A/荒川弘"},
                    {"name": "未知", "url": "https://example.com/authors/OL3A"},
                ]}})
            if request.url.path == "/authors/OL44A.json":
                return httpx.Response(200, json={"name": "荒川弘", "personal_name": "Hiromu Arakawa",
                                                "alternate_names": ["H. Arakawa"]})
            self.assertEqual(request.url.path, f"/isbn/{ISBN}.json")
            return httpx.Response(200, json=BOOK)

        response = await self.request("search", handler, q=ISBN)
        self.assertEqual(response.json()["matches"][0]["tags"]["creators"], [
            "Eiichiro Oda", "Hiromu Arakawa", "未知",
        ])

    async def test_isbn_remains_available_when_tag_enrichment_fails(self):
        async def handler(request):
            if request.url.path == "/api/books":
                return httpx.Response(503)
            return httpx.Response(200, json=BOOK)

        response = await self.request("search", handler, q=ISBN)
        match = response.json()["matches"][0]
        self.assertEqual(match["isbn"], ISBN)
        self.assertEqual(match["tags"]["genres"], [])
        self.assertEqual(match["tags"]["personal"], [])

    async def test_isbn_miss_falls_back_to_metron(self):
        async def handler(request):
            if request.url.host == "openlibrary.org":
                return httpx.Response(404)
            self.assertEqual(request.url.params["isbn"], ISBN)
            return httpx.Response(200, json={"results": [ISSUE]})

        response = await self.request("search", handler, q=ISBN)
        self.assertEqual(response.json()["matches"][0]["provider"], "metron")

    async def test_exact_upc_routes_to_metron(self):
        async def handler(request):
            self.assertEqual(request.url.host, "metron.cloud")
            self.assertEqual(request.url.params["upc"], UPC)
            return httpx.Response(200, json={"results": [ISSUE]})

        response = await self.request("search", handler, q=UPC)
        self.assertEqual(response.json()["matches"][0]["source_id"], "50")
        self.assertEqual(response.json()["barcode"], UPC)

    async def test_detail_prioritizes_variant_with_matching_barcode(self):
        async def handler(request):
            self.assertEqual(request.url.path, "/api/issue/50/")
            return httpx.Response(200, json={
                **ISSUE, "series": {**ISSUE["series"], "genres": [{"name": "Superhero"}]},
                "credits": [
                    {"creator": "Stan Lee", "role": [{"name": "Writer"}]},
                    {"creator": "Jack Kirby", "role": [{"name": "Writer"}, {"name": "Penciller"}]},
                    {"creator": "Dick Ayers", "role": [{"name": "Inker"}]},
                    {"creator": "Artie Simek", "role": [{"name": "Letterer"}]},
                ],
                "variants": [{"name": "Cover B", "upc": UPC}],
                "characters": [{"id": 1, "name": "Spider-Man"}, {"id": 2, "name": "J. Jonah Jameson"}],
            })

        response = await self.request("metron/50", handler, upc=UPC)
        self.assertEqual([item["variant"] for item in response.json()], ["Cover B", ""])
        self.assertEqual(response.json()[0]["tags"], {
            "genres": ["Superhero"], "creators": ["Stan Lee", "Jack Kirby", "Dick Ayers", "Artie Simek"],
            "authors": ["Stan Lee", "Jack Kirby"], "artists": ["Jack Kirby", "Dick Ayers"], "personal": [],
            "characters": [],
        })
        self.assertEqual(response.json()[0]["character_suggestions"], ["Spider-Man", "J. Jonah Jameson"])

    async def test_openlibrary_prefills_explicit_leads_and_keeps_other_characters_as_choices(self):
        async def handler(request):
            if request.url.path == "/api/books":
                return httpx.Response(200, json={"OLID:OL1M": {"subjects": [
                    {"name": "Main character: Mae Hero"},
                    {"name": "character: Eli Extra"},
                    {"name": "Pip (Fictitious character)"},
                    {"name": "Fantasy"},
                ]}})
            return httpx.Response(200, json={"key": "/books/OL1M", "title": "Example Book"})

        response = await self.request("openlibrary/OL1M", handler)
        result = response.json()[0]
        self.assertEqual(result["tags"]["characters"], ["Mae Hero"])
        self.assertEqual(result["character_suggestions"], ["Eli Extra", "Pip"])

    async def test_cast_lookup_matches_the_manga_series_and_keeps_appearances_selectable(self):
        async def handler(request):
            if request.url.host == "openlibrary.org":
                if request.url.path == "/api/books":
                    return httpx.Response(200, json={})
                return httpx.Response(200, json={
                    "key": "/books/OL1M", "title": "Example, Vol. 1", "subjects": ["Manga"],
                })
            if request.url.path == "/api/edge/manga":
                self.assertEqual(request.url.params["filter[text]"], "Example")
                return httpx.Response(200, json={"data": [
                    {"id": "8", "attributes": {"canonicalTitle": "Example: Sequel"}},
                    {"id": "19", "attributes": {"canonicalTitle": "Example", "subtype": "oneshot"}},
                    {"id": "12", "attributes": {"canonicalTitle": "Example", "subtype": "manga"}},
                ]})
            self.assertEqual(request.url.path, "/api/edge/manga/12/characters")
            return httpx.Response(200, json={
                "data": [
                    {"attributes": {"role": "main"}, "relationships": {"character": {"data": {"id": "42"}}}},
                    {"attributes": {"role": "supporting"}, "relationships": {"character": {"data": {"id": "43"}}}},
                ],
                "included": [
                    {"id": "42", "type": "characters", "attributes": {"canonicalName": "Example Lead"}},
                    {"id": "43", "type": "characters", "attributes": {"canonicalName": "Example Supporting"}},
                ],
            })

        response = await self.request("openlibrary/OL1M", handler, cast=True)
        result = response.json()[0]
        self.assertEqual(result["tags"]["characters"], ["Example Lead"])
        self.assertEqual(result["character_suggestions"], ["Example Supporting"])
        self.assertTrue(result["series_cast"])

    async def test_openlibrary_preserves_separate_authors_and_explicit_illustrators(self):
        async def handler(request):
            if request.url.path == "/api/books":
                return httpx.Response(200, json={"OLID:OL1M": {"authors": [
                    {"name": "Ada Writer"}, {"name": "Inez Artist"},
                ]}})
            return httpx.Response(200, json={"key": "/books/OL1M", "title": "Example Book", "contributors": [
                {"role": "Illustrator", "name": "Inez Artist"},
                {"role": "Author", "name": "Sam Writer"},
                "Illustrated by: Leo Artist",
                {"role": "Translator", "name": "Terry Translator"},
            ]})

        response = await self.request("openlibrary/OL1M", handler)
        tags = response.json()[0]["tags"]
        self.assertCountEqual(tags["authors"], ["Ada Writer", "Sam Writer"])
        self.assertCountEqual(tags["artists"], ["Inez Artist", "Leo Artist"])
        self.assertIn("Terry Translator", tags["creators"])

    async def test_large_comic_credit_lists_keep_all_named_artists(self):
        names = [f"Artist {index}" for index in range(25)]

        async def handler(request):
            return httpx.Response(200, json={**ISSUE, "credits": [
                {"creator": name, "role": [{"name": "Penciller"}]} for name in names
            ]})

        response = await self.request("metron/50", handler)
        self.assertEqual(response.json()[0]["tags"]["artists"], names)

    async def test_title_search_returns_work_creators_and_genres_for_the_edition(self):
        async def handler(request):
            self.assertIn("author_name", request.url.params["fields"].split(","))
            return httpx.Response(200, json={"docs": [{
                **BOOK_SEARCH["docs"][0], "author_name": ["Eiichiro Oda"], "subject": ["Adventure stories"],
            }]})

        response = await self.request("search", handler, q="One Piece", kind="Manga")
        tags = response.json()["matches"][0]["tags"]
        self.assertEqual(tags["genres"], ["Adventure"])
        self.assertEqual(tags["authors"], ["Eiichiro Oda"])

    async def test_broad_search_runs_concurrently_and_keeps_results_after_failure(self):
        arrived = set()
        ready = asyncio.Event()

        async def handler(request):
            arrived.add(request.url.host)
            if len(arrived) == 2:
                ready.set()
            await asyncio.wait_for(ready.wait(), 1)
            if request.url.host == "metron.cloud":
                return httpx.Response(503)
            self.assertEqual(request.url.params["q"], "One Piece")
            return httpx.Response(200, json=BOOK_SEARCH)

        response = await self.request("search", handler, q="One Piece")
        data = response.json()
        self.assertEqual([item["provider"] for item in data["matches"]], ["openlibrary"])
        self.assertEqual(data["warnings"], ["Metron is temporarily unavailable."])

    async def test_focused_titles_send_only_the_selected_provider(self):
        for kind, host in (("Comic", "metron.cloud"), ("Manga", "openlibrary.org")):
            with self.subTest(kind=kind):
                async def handler(request):
                    self.assertEqual(request.url.host, host)
                    if kind == "Comic":
                        self.assertEqual(request.url.params["series_name"], "Example")
                        self.assertEqual(request.url.params["number"], "1")
                        return httpx.Response(200, json={"results": [ISSUE]})
                    return httpx.Response(200, json=BOOK_SEARCH)

                response = await self.request("search", handler, q="Example #1", kind=kind)
                self.assertEqual(len(response.json()["matches"]), 1)

    async def test_missing_token_leaves_open_library_available(self):
        async def handler(request):
            self.assertEqual(request.url.host, "openlibrary.org")
            return httpx.Response(200, json=BOOK_SEARCH)

        response = await self.request("search", handler, token="", q="One Piece")
        self.assertEqual(len(response.json()["matches"]), 1)
        self.assertIn("Metron needs an API token", response.json()["warnings"][0])

    async def test_repeated_search_is_cached(self):
        hits = 0

        async def handler(request):
            nonlocal hits
            hits += 1
            return httpx.Response(200, json=BOOK_SEARCH)

        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as upstream:
            service = MetadataSearch(upstream)
            first = await service.search("One Piece", "Manga")
            second = await service.search("One Piece", "Manga")
        self.assertEqual(first, second)
        self.assertEqual(hits, 1)

    async def test_provider_retry_after_stops_immediate_upstream_retries(self):
        hits = 0

        async def handler(request):
            nonlocal hits
            hits += 1
            return httpx.Response(429, headers={"Retry-After": "30"})

        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as upstream:
            service = MetadataSearch(upstream, token="test-token")
            await service.search("Example", "Comic")
            second = await service.search("Example", "Comic")
        self.assertEqual(second["warnings"], ["Metron is rate limited. Try again later."])
        self.assertEqual(hits, 1)


if __name__ == "__main__":
    unittest.main()
