import asyncio
import os
import re
from collections import OrderedDict
from email.utils import parsedate_to_datetime
from time import monotonic, time
from typing import Literal
from urllib.parse import urlsplit

import httpx
from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, Field, model_validator

from book_tags import BookTags, latin_creator_name, suggested_group
from character_metadata import (
    ONE_PIECE_ISBNS, character_subjects, clean_isbn, has_manga_subject, kitsu_cast,
    manga_series_title, verified_main_characters,
)
from creator_credits import creator_key, edition_role_tags, openlibrary_contributors, tags_from_credits

router = APIRouter(prefix="/api/metadata")
Provider = Literal["metron", "openlibrary"]
Kind = Literal["Comic", "Manga"]
PROVIDER_NAMES = {"metron": "Metron", "openlibrary": "Open Library", "kitsu": "Kitsu"}
RESULT_LIMIT = 12
CACHE_SECONDS = 900
GENRE_NAMES = {
    name.lower(): name for name in (
        "Action", "Adventure", "Biography", "Comedy", "Crime", "Drama", "Dystopian",
        "Fantasy", "Historical Fiction", "Horror", "Memoir", "Mystery", "Nonfiction",
        "Psychological", "Romance", "Science Fiction", "Slice of Life", "Sports",
        "Superhero", "Supernatural", "Thriller", "War", "Western",
    )
}
GENRE_NAMES.update({
    "adventure stories": "Adventure", "fantasy fiction": "Fantasy", "humor": "Comedy",
    "horror tales": "Horror", "detective and mystery stories": "Mystery",
    "love stories": "Romance", "science-fiction": "Science Fiction",
    "superheroes": "Superhero", "superhero comics": "Superhero", "thrillers": "Thriller",
})


class SavedMetadata(BaseModel):
    provider: Provider
    source_id: str = Field(max_length=32)
    isbn: str = Field(default="", max_length=20)
    upc: str = Field(default="", max_length=20)
    publisher: str = Field(default="", max_length=200)
    published: str = Field(default="", max_length=80)

    @model_validator(mode="after")
    def validate_source_id(self):
        pattern = r"[1-9][0-9]{0,11}" if self.provider == "metron" else r"OL[0-9]{1,18}M"
        if not re.fullmatch(pattern, self.source_id):
            raise ValueError("Invalid provider record ID.")
        return self


class Match(SavedMetadata):
    title: str
    label: str = ""
    edition: str = ""
    display_title: str = ""
    variant: str = ""
    cover: str = ""
    format: str = ""
    source_url: str = ""
    tags: BookTags = Field(default_factory=BookTags)
    character_suggestions: list[str] = Field(default_factory=list)
    is_manga: bool = False
    series_cast: bool = False


class ProviderUnavailable(Exception):
    pass


def source_url(provider, source_id):
    if provider == "metron":
        return "https://metron.cloud/"
    return f"https://openlibrary.org/books/{source_id}"


def barcode(query):
    code = re.sub(r"[\s-]", "", query).upper()
    if re.fullmatch(r"[0-9]{9}[0-9X]", code):
        total = sum((10 - index) * (10 if digit == "X" else int(digit))
                    for index, digit in enumerate(code))
        if total % 11 == 0:
            return "isbn", code
    if re.fullmatch(r"97[89][0-9]{10}", code):
        total = sum(int(digit) * (1 if index % 2 == 0 else 3)
                    for index, digit in enumerate(code))
        if total % 10 == 0:
            return "isbn", code
    if re.fullmatch(r"(?:[0-9]{8}|[0-9]{12,13}|[0-9]{17,18})", code):
        return "upc", code
    return "title", query


def first(values):
    return next(iter(values or []), "")


def cover_url(value):
    if not isinstance(value, str):
        return ""
    try:
        parts = urlsplit(value)
    except ValueError:
        return ""
    if parts.scheme == "https" and parts.netloc in {
        "metron.cloud", "static.metron.cloud", "covers.openlibrary.org"
    }:
        return value
    return ""


def catalog_names(values):
    if isinstance(values, str):
        return [values]
    if not isinstance(values, list):
        return []
    return [value.get("name") if isinstance(value, dict) else value for value in values]


def subject_genres(subjects):
    for subject in subjects:
        if not isinstance(subject, str):
            continue
        field, separator, label = subject.partition(":")
        if separator and field.strip().lower() == "genre" and label.strip():
            genre = label.strip()
            yield GENRE_NAMES.get(genre.lower(), genre.title() if genre.islower() else genre)
            continue
        for part in re.split(r"\s*(?:/|--|,)\s*", subject):
            if genre := GENRE_NAMES.get(part.strip().lower()):
                yield genre


def openlibrary_match(record, fallback_title="", isbn="", author_names=(), subjects=()):
    key = str(record.get("key") or "").rsplit("/", 1)[-1]
    full_title = str(record.get("title") or fallback_title).strip()
    if not full_title or not re.fullmatch(r"OL[0-9]{1,18}M", key):
        return None
    volume = re.search(r"(?:[\s,:(]+)(?:vol(?:ume)?\.?|tome)\s+(\d+\w*)", full_title, re.I)
    series = full_title[:volume.start()].strip() if volume else full_title
    cover = first(record.get("covers")) or record.get("cover_i")
    explicit_edition = str(record.get("edition_name") or record.get("subtitle") or "")
    if re.fullmatch(r"\d+ editions?", explicit_edition, re.I):
        explicit_edition = ""
    isbn = first(record.get("isbn_13")) or first(record.get("isbn_10")) or first(record.get("isbn")) or isbn
    # Preserve distinctions between print editions of the same title and volume.
    edition = " · ".join(part for part in (explicit_edition[:72], isbn or key) if part)
    genres = catalog_names(record.get("genre"))
    all_subjects = [*catalog_names(record.get("subjects")), *subjects]
    leads, appearances = character_subjects(all_subjects)
    tags = edition_role_tags(
        [*genres, *subject_genres(all_subjects)],
        record, [*catalog_names(record.get("authors")), *author_names], isbn,
    )
    tags.characters = suggested_group([*verified_main_characters(isbn), *leads])
    return Match(
        provider="openlibrary", source_id=key, title=series[:200],
        display_title=full_title, label=volume.group(1)[:80] if volume else "",
        edition=edition[:100], isbn=isbn[:20],
        publisher=str(first(record.get("publishers") or record.get("publisher")))[:200],
        published=str(record.get("publish_date") or "")[:80],
        format=str(record.get("physical_format") or ""),
        source_url=source_url("openlibrary", key),
        cover=f"https://covers.openlibrary.org/b/id/{cover}-M.jpg" if str(cover).isdigit() and int(cover) > 0 else "",
        tags=tags,
        character_suggestions=suggested_group(appearances),
        is_manga=has_manga_subject(all_subjects) or clean_isbn(isbn) in ONE_PIECE_ISBNS,
    )


def metron_match(record):
    series = record.get("series") or {}
    publisher = record.get("publisher") or series.get("publisher") or {}
    series_type = series.get("series_type") or {}
    resource_url = str(record.get("resource_url") or "")
    if not resource_url.startswith("https://metron.cloud/"):
        resource_url = source_url("metron", "")
    title = str(series.get("name") or "").strip()
    key = str(record.get("id") or "")
    if not title or not re.fullmatch(r"[1-9][0-9]{0,11}", key):
        return None
    series_run = str(series.get("year_began") or "")
    # This is present on both the list and detail payloads.
    edition = " · ".join(part for part in (
        f"Run {series.get('volume')}" if series.get("volume") is not None else "",
        series_run,
    ) if part)
    credits = [
        (first(catalog_names([credit.get("creator")])), credit.get("role"))
        for credit in record.get("credits") or [] if isinstance(credit, dict)
    ]
    return Match(
        provider="metron", source_id=key, title=title[:200],
        label=str(record.get("number") or "")[:80], edition=edition[:100],
        display_title=str(record.get("issue") or title),
        isbn=str(record.get("isbn") or "")[:20], upc=str(record.get("upc") or "")[:20],
        publisher=str(publisher.get("name") or "")[:200],
        published=str(record.get("store_date") or record.get("cover_date") or "")[:80],
        format=str(series_type.get("name") or ""), source_url=resource_url,
        cover=cover_url(record.get("image")),
        tags=tags_from_credits(catalog_names(series.get("genres")), credits),
        character_suggestions=suggested_group(catalog_names(record.get("characters"))),
    )


class MetadataSearch:
    def __init__(self, client, token="", contact=""):
        self.client = client
        self.token = token
        self.contact = contact
        self.cache = OrderedDict()
        self.locks = {provider: asyncio.Lock() for provider in PROVIDER_NAMES}
        self.next_request = dict.fromkeys(PROVIDER_NAMES, 0.0)

    async def fetch(self, provider, path, params=None):
        if provider == "metron" and not self.token:
            raise ProviderUnavailable("Metron needs an API token in the server settings.")
        key = (provider, path, tuple((params or {}).items()))
        try:
            async with asyncio.timeout(9), self.locks[provider]:
                cached = self.cache.get(key)
                if cached and monotonic() < cached[0]:
                    self.cache.move_to_end(key)
                    return cached[1]
                wait = self.next_request[provider] - monotonic()
                if wait > 4:
                    raise ProviderUnavailable(f"{PROVIDER_NAMES[provider]} is rate limited. Try again later.")
                await asyncio.sleep(max(0, wait))
                if provider == "metron":
                    base = "https://metron.cloud"
                    headers = {"Authorization": f"Bearer {self.token}"}
                    interval = 3.1
                elif provider == "kitsu":
                    base = "https://kitsu.io/api/edge"
                    headers = {"Accept": "application/vnd.api+json", "User-Agent": "ComicsAndMangaCollection/1.0"}
                    interval = 0.5
                else:
                    base = "https://openlibrary.org"
                    headers = {"User-Agent": "ComicsAndMangaCollection/1.0" +
                               (f" ({self.contact})" if self.contact else "")}
                    interval = 0.4 if self.contact else 1.0

                # Start spacing at completion so a delayed request cannot bunch at the provider.
                response = await self.client.get(base + path, params=params, headers=headers,
                                                 follow_redirects=provider == "openlibrary")
                self.next_request[provider] = monotonic() + interval
                if response.status_code == 429:
                    retry_after = response.headers.get("Retry-After", "")
                    try:
                        delay = int(retry_after) if retry_after.isascii() and retry_after.isdigit() else (
                            parsedate_to_datetime(retry_after).timestamp() - time()
                        )
                    except (ValueError, OverflowError, OSError):
                        delay = 60
                    self.next_request[provider] = monotonic() + max(interval, delay)
                    raise ProviderUnavailable(f"{PROVIDER_NAMES[provider]} is rate limited. Try again later.")
                if response.status_code in (401, 403) and provider == "metron":
                    raise ProviderUnavailable("Metron rejected the server's API token.")
                if response.status_code == 404:
                    payload = {}
                else:
                    response.raise_for_status()
                    payload = response.json()
                if not isinstance(payload, dict):
                    raise ValueError("Expected an object.")
                self.cache[key] = (monotonic() + CACHE_SECONDS, payload)
                self.cache.move_to_end(key)
                if len(self.cache) > 128:
                    self.cache.popitem(last=False)
                return payload
        except (TimeoutError, httpx.HTTPError, ValueError) as exc:
            raise ProviderUnavailable(f"{PROVIDER_NAMES[provider]} is temporarily unavailable.") from exc

    async def openlibrary_creator_name(self, credit):
        name = credit.get("name") if isinstance(credit, dict) else credit
        latin = latin_creator_name(name)
        if latin or not isinstance(credit, dict):
            return latin or name
        try:
            profile = urlsplit(str(credit.get("url") or ""))
        except ValueError:
            return name
        key = re.match(r"^/authors/(OL[0-9]{1,18}A)(?:/|$)", profile.path)
        if profile.hostname != "openlibrary.org" or not key:
            return name
        try:
            async with asyncio.timeout(3):
                author = await self.fetch("openlibrary", f"/authors/{key[1]}.json")
        except (TimeoutError, ProviderUnavailable):
            return name
        for candidate in (author.get("personal_name"), author.get("name"),
                          *catalog_names(author.get("alternate_names"))):
            if latin := latin_creator_name(candidate):
                return latin
        return name

    async def openlibrary_tags(self, source_id):
        bibkey = f"OLID:{source_id}"
        try:
            async with asyncio.timeout(3):
                data = await self.fetch("openlibrary", "/api/books", {
                    "bibkeys": bibkey, "format": "json", "jscmd": "data",
                })
        except TimeoutError as exc:
            raise ProviderUnavailable("Open Library catalog tags are temporarily unavailable.") from exc
        book = data.get(bibkey)
        if not isinstance(book, dict):
            return BookTags(), [], False
        supplied = book.get("authors")
        authors = supplied if isinstance(supplied, list) else catalog_names(supplied)
        names = await asyncio.gather(*(self.openlibrary_creator_name(credit) for credit in authors))
        credits = list(openlibrary_contributors(book))
        classified = {creator_key(name) for name, _ in credits}
        credits.extend(
            (name, (entry.get("role") or "author") if isinstance(entry, dict) else "author")
            for name, entry in zip(names, authors) if creator_key(name) not in classified
        )
        subjects = catalog_names(book.get("subjects"))
        leads, appearances = character_subjects(subjects)
        tags = tags_from_credits(subject_genres(subjects), credits)
        tags.characters = suggested_group(leads)
        return tags, suggested_group(appearances), has_manga_subject(subjects)

    async def enrich_openlibrary_match(self, match):
        if match is None:
            return []
        try:
            catalog, appearances, is_manga = await self.openlibrary_tags(match.source_id)
        except ProviderUnavailable:
            return [match]
        explicit_authors = {creator_key(name) for name in match.tags.authors}
        non_writers = {creator_key(name) for name in match.tags.creators} - explicit_authors
        authors = [name for name in catalog.authors if creator_key(name) not in non_writers]
        match.tags = BookTags.suggestions(
            [*match.tags.genres, *catalog.genres],
            [*match.tags.creators, *catalog.creators],
            authors=[*match.tags.authors, *authors],
            artists=[*match.tags.artists, *catalog.artists],
            characters=[*match.tags.characters, *catalog.characters],
        )
        match.character_suggestions = suggested_group([*match.character_suggestions, *appearances])
        match.is_manga = match.is_manga or is_manga
        return [match]

    async def enrich_manga_cast(self, match):
        if not match.is_manga:
            return
        try:
            async with asyncio.timeout(6):
                leads, appearances = await kitsu_cast(
                    self.fetch, manga_series_title(match.title, match.isbn), numbered=bool(match.label),
                )
        except (TimeoutError, ProviderUnavailable):
            return
        match.tags.characters = suggested_group([*match.tags.characters, *leads])
        match.character_suggestions = suggested_group([*match.character_suggestions, *appearances])
        match.series_cast = bool(leads or appearances)

    async def openlibrary(self, mode, value, suggest=False):
        if mode == "isbn":
            record = await self.fetch("openlibrary", f"/isbn/{value}.json")
            return await self.enrich_openlibrary_match(openlibrary_match(record, isbn=value))
        terms = re.findall(r"[^\W_]+", value)
        query = value
        if suggest and len(terms) > 1 and len(terms[-1]) >= 2:
            query = "title:(" + " AND ".join(term.lower() for term in terms) + "*)"
        data = await self.fetch("openlibrary", "/search.json", {
            "q": query, "limit": RESULT_LIMIT,
            "fields": "key,title,author_name,subject,editions,editions.key,editions.title,editions.cover_i",
        })
        matches = {}
        for work in data.get("docs") or []:
            for record in (work.get("editions") or {}).get("docs") or []:
                match = openlibrary_match(
                    record, work.get("title"), author_names=catalog_names(work.get("author_name")),
                    subjects=catalog_names(work.get("subject")),
                )
                if match:
                    matches.setdefault(match.source_id, match)
        return list(matches.values())[:RESULT_LIMIT]

    async def metron(self, mode, value):
        if mode == "isbn":
            params = {"isbn": value}
        elif mode == "upc":
            params = {"upc_starts_with" if len(value) == 12 else "upc": value}
        else:
            series, separator, number = value.rpartition("#")
            params = {"series_name": series.strip(), "number": number.strip()} if (
                separator and series.strip() and number.strip()
            ) else {"series_name": value}
        data = await self.fetch("metron", "/api/issue/", params)
        return [match for item in (data.get("results") or [])[:RESULT_LIMIT]
                if (match := metron_match(item)) is not None]

    async def search(self, query, kind, suggest=False):
        mode, value = barcode(query)
        warnings = []

        async def lookup(provider):
            try:
                if provider == "openlibrary":
                    return await self.openlibrary(mode, value, suggest)
                return await self.metron(mode, value)
            except ProviderUnavailable as exc:
                warnings.append(str(exc))
                return []

        if mode == "isbn":
            matches = await lookup("openlibrary")
            if not matches and self.token:
                matches = await lookup("metron")
        elif mode == "upc" or kind == "Comic":
            matches = await lookup("metron")
        elif kind == "Manga":
            matches = await lookup("openlibrary")
        else:
            comics, books = await asyncio.gather(lookup("metron"), lookup("openlibrary"))
            matches = comics + books
        return {"matches": matches, "warnings": warnings, "barcode": value if mode == "upc" else ""}

    async def details(self, provider, source_id, upc, cast=False):
        if provider == "openlibrary":
            record = await self.fetch(provider, f"/books/{source_id}.json")
            matches = await self.enrich_openlibrary_match(openlibrary_match(record))
            if cast and matches:
                await self.enrich_manga_cast(matches[0])
            return matches
        record = await self.fetch(provider, f"/api/issue/{source_id}/")
        main = metron_match(record)
        if not main:
            return []
        variants = [
            main.model_copy(update={"variant": str(variant.get("name") or "Variant cover")[:100],
                                    "cover": cover_url(variant.get("image")),
                                    "upc": str(variant.get("upc") or "")[:20]})
            for variant in record.get("variants") or []
        ]
        return sorted([main, *variants], key=lambda match: not bool(upc and match.upc.startswith(upc)))


@router.get("/search")
async def search_metadata(request: Request, q: str = Query(min_length=2, max_length=180),
                          kind: Kind | None = None, suggest: bool = False,
                          isbn_only: bool = False):
    query = q.strip()
    if len(query) < 2:
        raise HTTPException(422, "Enter a title, ISBN, or comic UPC.")
    if isbn_only and barcode(query)[0] != "isbn":
        raise HTTPException(422, "Enter a valid ISBN-10 or ISBN-13.")
    return await request.app.state.metadata.search(query, kind, suggest)


@router.get("/{provider}/{source_id}")
async def metadata_details(request: Request, provider: Provider, source_id: str,
                           upc: str = Query(default="", pattern=r"^[0-9]{0,18}$"), cast: bool = False):
    try:
        SavedMetadata(provider=provider, source_id=source_id)
    except ValueError as exc:
        raise HTTPException(422, "Invalid provider record ID.") from exc
    try:
        matches = await request.app.state.metadata.details(provider, source_id, upc, cast=cast)
    except ProviderUnavailable as exc:
        raise HTTPException(503, str(exc)) from exc
    if not matches:
        raise HTTPException(404, "This record is no longer available.")
    return matches
