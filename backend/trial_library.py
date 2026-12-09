from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints, field_validator

from book_tags import unique_tags
from metadata_lookup import SavedMetadata, barcode


def canonical_book_code(value):
    kind, code = barcode(value)
    if kind == "isbn" and len(code) == 10:
        body = "978" + code[:9]
        weighted_sum = sum(int(digit) * (1 if index % 2 == 0 else 3) for index, digit in enumerate(body))
        return body + str(-weighted_sum % 10)
    if kind == "upc":
        if len(code) == 13 and code[:3] in {"978", "979"}:
            return ""
        if len(code) in {13, 18} and code.startswith("0"):
            return code[1:]
    return code if kind in {"isbn", "upc"} else ""


def release_key(copy):
    source = copy.get("source") or {}
    if source.get("provider") == "metron" and source.get("source_id"):
        return "metron", source["source_id"]
    isbn = copy.get("isbn") or source.get("isbn") or ""
    if barcode(isbn)[0] == "isbn":
        return "isbn", canonical_book_code(isbn)
    return source.get("provider"), source.get("source_id")


class ReadingProgress(BaseModel):
    status: Literal["unread", "reading", "read"] = "unread"
    progress: Annotated[str, StringConstraints(strip_whitespace=True, max_length=80)] = ""


class TrialSeries(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)] = ""
    unit: Literal["issue", "volume"] = "volume"
    labels: list[Annotated[str, StringConstraints(max_length=80)]] = Field(default_factory=list)
    expected: list[Annotated[str, StringConstraints(max_length=80)]] = Field(default_factory=list)

    @field_validator("labels", "expected")
    @classmethod
    def normalize_labels(cls, labels):
        return unique_tags(labels)


class WishlistEntry(BaseModel):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    code: Annotated[str, StringConstraints(max_length=40)]
    cover: str = Field(default="", max_length=800)
    series: TrialSeries | None = None
    source: SavedMetadata | None = None

    @field_validator("code")
    @classmethod
    def normalize_code(cls, value):
        code = canonical_book_code(value)
        if not code:
            raise ValueError("Enter a valid ISBN or barcode.")
        return code
