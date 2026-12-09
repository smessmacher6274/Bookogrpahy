import re
from unicodedata import combining, normalize

from pydantic import BaseModel, Field, ValidationInfo, field_validator


MAX_TAGS = 20
MAX_TAG_LENGTH = 80
CREATOR_GROUPS = ("creators", "authors", "artists")
LIMITED_GROUPS = ("genres", "personal")
PREFERRED_CREATOR_NAMES = {
    # Spelling used by the English publisher, https://www.viz.com/one-piece
    "尾田栄一郎": "Eiichiro Oda",
}
LATIN_EQUIVALENTS = str.maketrans({
    "Ł": "L", "ł": "l", "Ø": "O", "ø": "o", "Đ": "D", "đ": "d",
    "Ð": "D", "ð": "d", "Þ": "Th", "þ": "th", "ß": "ss", "ẞ": "SS",
    "Æ": "Ae", "æ": "ae", "Œ": "Oe", "œ": "oe", "ı": "i",
    "’": "'", "‘": "'", "‐": "-", "‑": "-", "–": "-",
})


def latin_creator_name(name):
    if not isinstance(name, str):
        return None
    label = " ".join(normalize("NFKC", name).split())
    preferred = PREFERRED_CREATOR_NAMES.get(label.replace(" ", ""), label)
    spelling = "".join(char for char in normalize("NFKD", preferred.translate(LATIN_EQUIVALENTS))
                       if not combining(char))
    return spelling if spelling.isascii() and re.search(r"[A-Za-z]", spelling) else None


def unique_tags(values):
    tags = {}
    for value in values:
        if not isinstance(value, str):
            continue
        label = " ".join(value.split())
        if label:
            tags.setdefault(normalize("NFKC", label).lower(), label)
    return list(tags.values())


def creator_tags(values):
    return unique_tags(latin_creator_name(name) or name for name in values)


def suggested_group(values, limit=None):
    return [label for label in unique_tags(values) if len(label) <= MAX_TAG_LENGTH][:limit]


class BookTags(BaseModel):
    genres: list[str] = Field(default_factory=list, max_length=100)
    creators: list[str] = Field(default_factory=list)
    authors: list[str] = Field(default_factory=list)
    artists: list[str] = Field(default_factory=list)
    characters: list[str] = Field(default_factory=list)
    personal: list[str] = Field(default_factory=list, max_length=100)

    @field_validator(*LIMITED_GROUPS, *CREATOR_GROUPS, "characters")
    @classmethod
    def clean_group(cls, values, info: ValidationInfo):
        tags = creator_tags(values) if info.field_name in CREATOR_GROUPS else unique_tags(values)
        if any(len(tag) > MAX_TAG_LENGTH for tag in tags):
            raise ValueError(f"Use up to {MAX_TAG_LENGTH} characters per tag.")
        if info.field_name in LIMITED_GROUPS and len(tags) > MAX_TAGS:
            raise ValueError(f"Use up to {MAX_TAGS} tags in this group.")
        return tags

    @classmethod
    def suggestions(cls, genres, creators, *, authors=(), artists=(), characters=()):
        return cls(
            genres=suggested_group(genres, MAX_TAGS),
            creators=suggested_group(creator_tags(creators)),
            authors=suggested_group(creator_tags(authors)),
            artists=suggested_group(creator_tags(artists)),
            characters=suggested_group(characters),
        )
