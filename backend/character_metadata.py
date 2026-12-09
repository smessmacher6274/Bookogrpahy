import re


from book_tags import suggested_group


ONE_PIECE_ISBNS = {"9781569319017", "9781421536255", "9781421536262", "9781421536279"}
VERIFIED_BOOK_CAST = {
    # Penguin Random House and the book-one character guide.
    # https://www.penguinrandomhouse.com/books/772002/dungeon-crawler-carl-by-matt-dinniman/9780593820254/
    # https://crawlerscookbook.com/books/dungeon-crawler-carl/
    "9780593820254": (
        "Carl", "Princess Donut", "Mordecai", "Mongo", "Odette", "Zev", "Agatha",
    ),
    # https://us.macmillan.com/books/9781627792134/crookedkingdom/
    "9781627792134": (
        "Kaz Brekker", "Inej Ghafa", "Jesper Fahey", "Wylan Van Eck", "Nina Zenik", "Matthias Helvar",
    ),
    # https://www.nybooks.com/articles/2018/07/19/han-kang-korean-souls/
    "9781101906743": ("Dong-ho", "Jeong-dae", "Jeong-mi", "Seon-ju", "Eun-sook", "Jin-su"),
}
KITSU_NAME_ALIASES = {
    "Luffy Monkey D.": "Monkey D. Luffy",
    "Zoro Roronoa": "Roronoa Zoro",
    "Robin Nico": "Nico Robin",
    "Chopper Tony Tony": "Tony Tony Chopper",
}
LEAD_SUBJECTS = {"main character", "main characters", "protagonist", "protagonists"}
CAST_SUBJECTS = {"character", "characters"}


def clean_isbn(isbn):
    return re.sub(r"[\s-]", "", isbn)


def verified_main_characters(isbn):
    code = clean_isbn(isbn)
    if code in ONE_PIECE_ISBNS:
        return ["Monkey D. Luffy"]
    return VERIFIED_BOOK_CAST.get(code, ())


def has_manga_subject(subjects):
    return any(isinstance(label, str) and re.search(r"\b(?:manga|manhwa|manhua)\b", label, re.I)
               for label in subjects)


def manga_series_title(title, isbn):
    if clean_isbn(isbn) in ONE_PIECE_ISBNS:
        return "One Piece"
    return re.sub(r"\s*\((?:omnibus|\d+-in-\d+) edition\)\s*$", "", title, flags=re.I).strip()


def matching_kitsu_id(records, title, numbered):
    def key(value):
        return " ".join(re.findall(r"[^\W_]+", value.casefold())) if isinstance(value, str) else ""

    title_key = key(title)
    if not title_key:
        return None
    matches = set()
    for record in records:
        attributes = record.get("attributes") or {}
        if numbered and attributes.get("subtype") == "oneshot":
            continue
        declared = (attributes.get("titles") or {}).values()
        record_id = str(record.get("id") or "")
        if re.fullmatch(r"[1-9][0-9]{0,11}", record_id) and any(
            key(value) == title_key for value in [attributes.get("canonicalTitle"), *declared]
        ):
            matches.add(record_id)
    return next(iter(matches)) if len(matches) == 1 else None


async def kitsu_cast(fetch, title, numbered):
    results = await fetch("kitsu", "/manga", {"filter[text]": title, "page[limit]": 10})
    series_id = matching_kitsu_id(results.get("data") or [], title, numbered)
    if not series_id:
        return [], []
    leads, appearances = [], []
    offset = 0
    while True:
        page = await fetch("kitsu", f"/manga/{series_id}/characters", {
            "include": "character", "sort": "role", "page[limit]": 20, "page[offset]": offset,
        })
        names = {}
        for person in page.get("included") or []:
            if person.get("type") != "characters":
                continue
            attributes = person.get("attributes") or {}
            name = (attributes.get("names") or {}).get("en") or attributes.get("canonicalName")
            if name:
                names[person.get("id")] = KITSU_NAME_ALIASES.get(name, name)
        rows = page.get("data") or []
        has_supporting = False
        for credit in rows:
            role = (credit.get("attributes") or {}).get("role")
            person = ((credit.get("relationships") or {}).get("character") or {}).get("data") or {}
            name = names.get(person.get("id"))
            if role == "main":
                leads.append(name)
            else:
                has_supporting = True
                appearances.append(name)
        if has_supporting or not rows or not (page.get("links") or {}).get("next"):
            return suggested_group(leads), suggested_group(appearances)
        offset += len(rows)


def character_subjects(subjects):
    leads, appearances = [], []
    for subject in subjects:
        if not isinstance(subject, str):
            continue
        field, separator, name = subject.partition(":")
        role = field.strip().casefold()
        if separator and name.strip() and role in LEAD_SUBJECTS:
            leads.append(name.strip())
        elif separator and name.strip() and role in CAST_SUBJECTS:
            appearances.append(name.strip())
        elif match := re.fullmatch(r"\s*(.+?)\s+\((?:fictitious|fictional) character\)\.?\s*", subject, re.I):
            appearances.append(match[1])
    return leads, appearances
