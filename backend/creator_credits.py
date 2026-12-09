import re

from book_tags import BookTags, latin_creator_name


AUTHOR_ROLES = {
    "author", "aut", "co-author", "writer", "written", "writing", "story", "script", "scripter",
    "plot", "plotter", "original story",
}
ARTIST_ROLES = {
    "art", "artist", "illustrator", "illustrated", "illustrations", "ill", "visual art", "pencils",
    "penciler", "penciller", "inks", "inker", "colors", "colours", "colorist", "colourist", "cover",
    "cover art", "cover artist", "cover illustrator", "painted art", "painter", "layouts",
}

# The publisher credits both roles on these editions.
# https://www.viz.com/manga-books/manga/one-piece-volume-1/product/139
# https://www.viz.com/manga-books/manga/one-piece-omnibus-edition-volume-1/product/2452
# https://www.viz.com/manga-books/manga/one-piece-omnibus-edition-volume-2/product/2453
# https://www.viz.com/manga-books/manga/one-piece-omnibus-edition-volume-3/product/2454
ODA_STORY_AND_ART_ISBNS = {"9781569319017", "9781421536255", "9781421536262", "9781421536279"}


def creator_key(name):
    return (latin_creator_name(name) or name).strip().casefold() if isinstance(name, str) else ""


def roles_for(raw_roles):
    roles = raw_roles if isinstance(raw_roles, list) else [raw_roles]
    for value in roles:
        label = value.get("name") if isinstance(value, dict) else value
        if isinstance(label, str):
            yield from re.split(r"\s*(?:/|,|&|\band\b)\s*", label.strip().casefold())


def tags_from_credits(genres, credits):
    creators, authors, artists = [], [], []
    for name, raw_roles in credits:
        if not isinstance(name, str) or not name.strip():
            continue
        roles = set(roles_for(raw_roles))
        creators.append(name)
        if roles & AUTHOR_ROLES:
            authors.append(name)
        if roles & ARTIST_ROLES:
            artists.append(name)
    return BookTags.suggestions(genres, creators, authors=authors, artists=artists)


def openlibrary_contributors(record):
    values = record.get("contributors")
    if isinstance(values, list):
        for entry in values:
            if isinstance(entry, dict):
                yield entry.get("name"), entry.get("role")
            elif isinstance(entry, str):
                role, separator, name = entry.partition(":")
                if separator:
                    yield name.strip(), role.strip().casefold().removesuffix(" by")
                else:
                    yield entry, None
    statement = record.get("by_statement")
    if isinstance(statement, str):
        for credit in statement.split(";"):
            match = re.fullmatch(r"\s*\[?([^\[\]]{1,40}?) by:?\s+([^\[\]]+?)\]?\s*", credit, re.I)
            if match and set(roles_for(match[1])) & (AUTHOR_ROLES | ARTIST_ROLES):
                yield match[2].strip(), match[1]


def edition_role_tags(genres, record, authors, isbn):
    credits = list(openlibrary_contributors(record))
    explicitly_credited = {creator_key(name) for name, _ in credits}
    credits.extend((name, "author") for name in authors if creator_key(name) not in explicitly_credited)
    if re.sub(r"[\s-]", "", isbn) in ODA_STORY_AND_ART_ISBNS:
        credits.append(("Eiichiro Oda", "story and art"))
    return tags_from_credits(genres, credits)
