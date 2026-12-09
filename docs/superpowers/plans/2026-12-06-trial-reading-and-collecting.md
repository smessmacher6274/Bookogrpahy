# Trial reading and collecting implementation plan

**Goal** Add the four approved features to the local phone trial.

**Architecture** Extend trial SQLite copy records with reading and series data and store the wishlist in its own table. React reads the same collection to derive series coverage, unread recommendations, and bookstore results. The bookstore uses the existing scanner and catalog endpoints.

**Requirements** [Trial reading and collecting](../../../REQUIREMENTS.md#trial-reading-and-collecting)

- [x] Verify release-level reading persistence, ISBN-equivalent copies, legacy defaults, reading filters, and the optional marker.
- [x] Verify single and collected editions, overlapping ownership, comic run separation, editable expected labels, and unknown contents. Live trial coverage found all nine volumes in the three saved One Piece omnibuses.
- [x] Verify recommendations for up to three unread releases, including a shared-artist explanation, duplicate handling, opening the suggested copy, and fallback without ratings.
- [x] Verify bookstore code entry against test catalog responses. Check exact ownership, an overlapping omnibus, wishlist persistence and removal, and an unknown code. A live Open Library lookup for the first One Piece paperback matched the contents of an owned omnibus after retrying a temporary provider timeout.
- [x] Verify the combined flow and rapid swipe regression at 390 CSS pixels. Deploy to the existing private trial and confirm that all seven saved copies remain accessible.
- [ ] Verify a physical iPhone camera scan through the new Bookstore entry point.
