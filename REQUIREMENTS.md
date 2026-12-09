# Comics and Manga Collection Requirements

This file records the agreed collection requirements, current deployment decisions, and proposals for later versions.

## Purpose

<!-- Add the project purpose here. -->

## Requirements workflow

1. Before coding, read this file and identify the applicable HLRs and LLRs.
2. If a request introduces new behavior, assign a unique requirement ID and link each new LLR to its parent HLR before coding. Mark unresolved behavior as pending.
3. If a request conflicts with an existing requirement, identify the affected requirement and resolve the conflict with the owner before changing the behavior.
4. Revise an agreed HLR or LLR only with the owner's explicit approval. Apply the same rule to additions that would change existing behavior.
5. Verify the affected LLRs before reporting completion. Record any checks still pending.

## High-level requirements (HLRs)

| ID | Requirement |
| --- | --- |
| HLR-01 | Maintain a private catalog of comic and manga series, issues or volumes, and owned copies. Allow the collector to add and edit records, including editions, cover variants, duplicates, and copy-specific details. |
| HLR-02 | Browse the collection in a cover grid or compact list. Search by title, issue or volume label, or ISBN. Filter by media type, series, condition, and storage location. |
| HLR-03 | Provide a Reading section with Read and Unread tabs and counts. Let the collector change reading status from the collection and release pages, and show reading progress by series. |
| HLR-04 | Allow one editable personal review per release, with a whole-number rating from 1 to 10 and optional notes. Display saved ratings and allow sorting by rating. |
| HLR-05 | Show owned and missing releases on each series page using a release list maintained by the collector. |
| HLR-06 | Restrict access to the collector and preserve catalog data and uploaded covers across restarts and recovery. |
| HLR-07 | Offer external metadata lookup in Add Copy for comics, manga, and collected editions. Let the collector confirm and edit a match before saving. |

## Low-level requirements (LLRs)

Use a React frontend, a Python FastAPI backend, and PostgreSQL. Apply MVC responsibilities with React as the view, FastAPI routes as controllers, and SQLAlchemy models backed by PostgreSQL. Keep validation and catalog rules in the backend. Manage schema changes with Alembic.

| ID | Parent | Verifiable implementation |
| --- | --- | --- |
| LLR-01 | HLR-01 | Create PostgreSQL tables for series, releases, and owned copies, with foreign keys from releases to series and copies to releases. Store the issue or volume label as text to support labels such as `1A` and `Annual 2024`. Store edition and optional ISBN or barcode on the release. Store cover variant, cover reference, format, condition, purchase date, price, shelf or box, and collection notes on each owned copy. Provide FastAPI create and update endpoints and React forms that suggest existing series and releases. |
| LLR-02 | HLR-02 | Implement a paginated collection endpoint with search and filter query parameters. Use it for both React layouts. Apply condition and location filters to owned copies and return the associated release and series details. |
| LLR-03 | HLR-03 | Store reading status on the release and default it to Unread. Provide a status update endpoint and query owned releases for each Reading tab. Calculate series progress using distinct owned releases so duplicates and cover variants count once. |
| LLR-04 | HLR-04 | Create a reviews table with a unique release foreign key, an integer rating constrained to 1–10, nullable notes, and a last-edited timestamp. Validate ratings in FastAPI and use an upsert endpoint for saves. Include the rating in collection responses and support sorting with unrated entries last. Keep review saves independent of reading status. |
| LLR-05 | HLR-05 | Allow releases to be entered without an owned-copy record. Derive ownership for the series page from associated copies, and display a listed release as missing when it has zero copies. |
| LLR-06 | HLR-06 | Require an authenticated session for catalog and private cover access. Use a persistent upload directory in local development and private object storage for hosted covers, with file references in PostgreSQL. Use managed PostgreSQL for hosting and verify that database and cover backups can be restored together. |
| LLR-07.1 | HLR-07 | Expose one FastAPI search endpoint. Try Open Library first for ISBN, Metron first for comic UPC, and use the selected media type for focused title searches. Query both concurrently for broad title searches and preserve results from an available provider if the other fails. |
| LLR-07.2 | HLR-07 | Show catalog suggestions directly below the lookup field after a short typing pause. Update suggestions as the query changes and require the collector to choose a match before prefilling. Show the source, edition or issue details, and cover when available. Offer Metron cover choices when details are available and let the collector edit the prefilled fields or continue manually. Preserve copy-specific input when applying a result. |
| LLR-07.3 | HLR-07 | Keep the optional Metron token in the backend. Cache repeated lookups, pace provider calls, and honor rate-limit responses. Keep confirmed provider references with saved copies in PostgreSQL. Keep private reading state and collection details out of provider requests. |

## Owner decisions and remaining questions

| Related requirements | Decision or verification |
| --- | --- |
| HLR-01, HLR-03, HLR-04 | Reading status and personal reviews belong to the release. Copies of the same release can have different covers and shelf locations. |
| HLR-07, LLR-07.1 | Use one lookup endpoint and route specific searches by input and media type. Run both configured providers for broad title searches. |
| HLR-07, LLR-07.2 | Confirm the edition or cover before applying a match. The collector can edit the catalog fields and save manually when there is no match. |
| HLR-07, LLR-07.3 | Live Metron verification awaits the owner's API token. Coverage for the owner's collection remains to be sampled. |

## Current deployment decisions

CodeRaptor runs the React frontend, FastAPI API, and PostgreSQL database through Docker Compose in Ubuntu on WSL. Tailscale Serve provides private HTTPS on [port 9443](https://coderaptor.tail914e80.ts.net:9443/) and proxies to `127.0.0.1:3000`. PostgreSQL data is stored in the Compose catalog volume. Provider configuration lives in the local `.env` file. The backend sends lookup terms to the metadata providers.

## Version 1.0 implementation record

The [cover-first trial design](docs/superpowers/specs/2026-12-06-cover-first-add-design.md) defines HLR-08 through HLR-11 and their linked acceptance checks. HLR-11 defines the trial's swipeable covers and 1–5 star reviews. See the [implementation plan](docs/superpowers/plans/2026-12-06-cover-first-add.md).

The trial runs directly on CodeRaptor with an isolated SQLite database. Tailscale Serve proxies [the trial on port 9444](https://coderaptor.tail914e80.ts.net:9444/) to `127.0.0.1:3010`. Verified the live Open Library lookup, cover-first layout and retained edits at 390 CSS pixels, and isolated copy persistence. The iPhone device check and live Metron lookup remain pending.

| Area | Requirements | Implementation and verification |
| --- | --- | --- |
| Catalog and browsing | LLR-01, LLR-02 | The baseline adds copies with series, issue or volume, edition, variant, and shelf details. The collection grid provides title, issue or volume, and location search plus a media type filter. General editing, full copy fields, search suggestions, server-side pagination, and the compact list remain pending. |
| Reading and reviews | LLR-03, LLR-04 | The baseline offers Read and Unread tabs and counts, release-level reading status, and editable ratings and notes. The baseline stores reviews on release records. The separate review table, review timestamp, release detail view, and series progress remain pending. |
| Series and deployment | LLR-05, LLR-06 | The baseline runs on PostgreSQL with private Tailscale access. Missing-release views, app sign-in, cover uploads, Alembic migrations, managed hosting, and backup restoration verification remain pending. |
| Metadata autofill | LLR-07.1 through LLR-07.3 | Add Copy supports suggestions while typing, match selection, and manual entry. Nine API checks passed with simulated provider responses, including concurrent search, partial failure, variants, caching, and rate limits. Live Open Library title and omnibus ISBN searches and edition details passed through Tailscale. A PostgreSQL save and read check passed and rolled back its test record. Live Metron verification requires a configured account token. |

## Trial book tags and preferences

| ID | Requirement |
| --- | --- |
| HLR-12 | Let the collector tag individual comics and manga and see which genres, creators, and personal tags occur most often in highly rated books. |

| ID | Parent | Verifiable behavior |
| --- | --- | --- |
| LLR-12.1 | HLR-12 | Show optional Genres, Creators, and Personal tags in the Add Copy details and offer editing from a saved book's details. Accept multiple values per group, remove duplicates regardless of letter case, and persist changes independently of the review. Books saved before tags were introduced start with empty tags. |
| LLR-12.2 | HLR-12, HLR-07 | Prefill editable creator and genre suggestions when the selected catalog record supplies relevant metadata. Leave unavailable values and personal tags blank. Permit saving the copy with collector edits even when suggestions are unavailable. |
| LLR-12.3 | HLR-12, HLR-11 | Offer a filter for each tag group. Combine those filters with the existing metadata and star filters, and include tags in the collection's general search. |
| LLR-12.4 | HLR-12 | Offer a What I Like summary of the top five tags per group based on the number of saved copies rated 4 or 5 stars. Count a tag at most once per copy and sort ties alphabetically. Use the entire collection and refresh the summary when a tag or rating saves. Handle an empty summary with guidance to tag and rate books. |
| LLR-12.5 | HLR-12, HLR-07 | Automatically prefill and save creator and genre tags from the selected catalog match unless the collector edits them before saving. Recognize explicit genre labels supplied by Open Library, including its `genre:` subjects. Preserve the selected edition when optional tag details are unavailable. |
| LLR-12.6 | HLR-12 | Derive publisher tags from the saved Publisher field. Show them in the saved book's tags and include them in What I Like. Reuse the existing Publisher filter and offer saved publisher names as suggestions. |
| LLR-12.7 | HLR-12 | Populate available catalog genres and creators for trial copies saved before tags were introduced. Look up only the saved catalog reference. Preserve existing tags, reviews, and book details. Keep copies eligible for another attempt when a provider is temporarily unavailable. |
| LLR-12.8 | HLR-12, HLR-07 | Prefer established creator spellings using the ISO basic Latin alphabet. Convert diacritics in Latin-script spellings and use the creator's catalog authority record for other scripts when it supplies a Latin spelling. Show `Eiichiro Oda` for `尾田栄一郎` on new matches and saved copies. Use the same spelling for creator filters and What I Like. Keep a creator's source spelling editable when no reliable Latin spelling is available. |
| LLR-12.9 | HLR-12, HLR-07 | Store and edit separate Authors and Artists lists in Add Copy and on saved books. Import all available writer and artwork credits for each edition. Include a person in both lists when credited for story and art. Preserve other creator credits. Use verified publisher credits for the One Piece editions when the lookup only supplies the author. Backfill missing role fields on saved books without replacing saved tags, reviews, or explicit role edits. |
| LLR-12.10 | HLR-12, HLR-11 | Provide separate Author and Artist filters drawn from the saved role lists. Match a book if any name in the selected role matches. Combine the two filters and existing filters when active together. Include both roles in general metadata search and What I Like. |
| LLR-12.11 | HLR-12, HLR-07 | Show an editable Main characters list alongside Authors and Artists in Add Copy and on saved books. Persist multiple names with the other tags. Prefill characters explicitly identified as leads or verified against the publisher for the edition. Offer catalog appearances for the collector to select in Add Copy. |
| LLR-12.12 | HLR-12, HLR-11 | Include saved main characters in a dedicated filter, general search, and What I Like. Backfill verified names for existing copies whose character field is missing. Preserve saved character edits, including a list the collector explicitly cleared. |
| LLR-12.13 | HLR-12, HLR-07 | Show the cast of protagonists and significant recurring characters. Use Kitsu's series cast for a uniquely matched manga after a catalog edition is selected. Mark series-level cast suggestions as such. Offer supporting appearances for the collector to add. Use verified book-specific cast data where available and retain the editable cast if an optional lookup fails. |
| LLR-12.14 | HLR-12 | Offer a cast lookup while editing a saved book. Add linked cast names to the draft only when selected by the collector. Backfill verified new cast names into missing fields and expand the original Luffy-only defaults on the saved One Piece editions. Preserve customized and explicitly cleared casts, other tags, and reviews. |

Verified the tag editor, filters, and summary at 390 CSS pixels against an isolated SQLite database. A live Open Library ISBN lookup returned a creator through Tailscale. Metron suggestions passed with simulated data. Physical iPhone and live Metron checks remain pending. See the [book tags implementation plan](docs/superpowers/plans/2026-12-07-book-tags.md).

## Trial reading and collecting

| ID | Requirement |
| --- | --- |
| HLR-13 | Track reading progress from the cover shelf. |
| HLR-14 | Show series coverage, including missing installments and what collected editions contain. |
| HLR-15 | Recommend what to read next from the owned collection and explain each choice. |
| HLR-16 | Check an ISBN or barcode against the collection and wishlist while shopping. |

| ID | Parent | Verifiable behavior |
| --- | --- | --- |
| LLR-13.1 | HLR-13, HLR-03 | Save Unread, Reading, or Read and an optional page or chapter marker. Default existing releases to Unread, share progress across copies of an identified release, and provide filters on the phone shelf. |
| LLR-14.1 | HLR-14, HLR-05 | Group owned books by editable series and issue or volume unit. Save covered issue or volume labels and an optional expected list. Show missing labels from the expected list or gaps within the known numbered run. Display coverage of single and collected editions together without double-counting an installment. |
| LLR-14.2 | HLR-14 | Prefill trustworthy serial and content labels where available. Let the collector correct the series or enter the included issues and volumes manually. Keep unspecified contents unknown. |
| LLR-15.1 | HLR-15, HLR-12 | Show up to three unread owned releases with explanations based on saved ratings and shared tags. Keep rated favorites and duplicate editions out of the unread picks where identified. Provide readable fallback explanations when no matching rating history exists. |
| LLR-16.1 | HLR-16 | Reuse the book camera scanner and allow typed ISBN or UPC. Report an exact owned edition, a different owned edition covering the same installment, and a wishlist match when known. Distinguish an unknown match from a confirmed match and support checking without saving a copy. |
| LLR-16.2 | HLR-16 | Let the collector add or remove a wishlist entry without creating an owned copy. Persist wishlist entries across restart and prevent duplicate entries for an equivalent ISBN or UPC. |

The [reading and collecting implementation plan](docs/superpowers/plans/2026-12-06-trial-reading-and-collecting.md) records the phone trial checks and what remains to verify.

## Trial collection appearance

| ID | Requirement |
| --- | --- |
| HLR-17 | Use the Collector’s Edition design selected by the owner in the phone trial. |

| ID | Parent | Verifiable behavior |
| --- | --- | --- |
| LLR-17.1 | HLR-17, HLR-11 | Use warm paper colors, burgundy accents, and serif headings throughout the trial. Display the full book cover in a framed area near the top of the shelf, with the cover controls and book details beneath it. Keep collection tools below the shelf. |
| LLR-17.2 | HLR-17, HLR-11 | Keep the shelf, filters, forms, and controls usable on phone-width screens. Preserve swipe wrapping, the half-second detail delay, and the reading and review controls. |

Verified the live Tailscale trial at 320 and 390 CSS pixels in Chromium. The framed cover loaded, swipe navigation wrapped in both directions, and the review controls, expanded filters, and Add Copy opened. The 40 frontend tests passed. Physical iPhone verification remains pending.

## Proposed additions for brainstorming

These candidates are pending owner review.

| Candidate | Benefit |
| --- | --- |
| Grand Comics Database fallback | Expand coverage if a sample of the collection shows gaps in Metron. |
