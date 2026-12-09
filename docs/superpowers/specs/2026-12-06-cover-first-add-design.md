# Cover-first Add Copy design

## Purpose

Make it quick to add a comic or manga from an iPhone. The collector can find a candidate, confirm it by its cover and title, and edit the details that distinguish the copy they own.

## Approaches

| Approach | Tradeoff |
| --- | --- |
| Search and edit on one screen | The search stays close to the form. Showing every field under the matches makes the screen longer. |
| Search, then show a full review form | The form gets its own screen. Printing and other fields take up space even when the catalog match is right. |
| Cover summary with expandable details | The selected cover, title, and edition are visible immediately. One tap reveals the metadata fields. The owner chose this approach after trying the mockup. |

## High-level requirements (HLRs)

| ID | Requirement |
| --- | --- |
| HLR-08 | Let the collector search comic and manga catalogs by typing in the Add menu and select the closest available match. |
| HLR-09 | Show the selected copy as a cover-first summary and let the collector customize the catalog details before saving. |
| HLR-10 | Run the first Add Copy trial directly on the local computer and persist test copies for verification. |
| HLR-11 | Browse saved trial copies by swiping through their covers. View details and leave a 1–5 star rating and a description for the selected copy. |

## Low-level requirements (LLRs)

| ID | Parent | Verifiable behavior |
| --- | --- | --- |
| LLR-08.1 | HLR-08 | Show one lookup field in Add. After a short typing pause, send the query to FastAPI and show suggestions directly below it. Show the cover when available, the title, and an edition or issue label when available. Discard stale responses when the query changes. Verify that typing `One` shows suggestions without submitting a form. |
| LLR-08.2 | HLR-08 | Use Metron for comic metadata and Open Library for ISBN and book-edition metadata. Query both configured providers for a broad title search. Return usable matches when either provider is unavailable. Verify a manga or collected edition by ISBN, a comic issue from Metron, and results from one provider when the other fails. |
| LLR-08.3 | HLR-08, HLR-09 | Open the chosen candidate as a draft and copy its available metadata. Let the collector use a near match and revise it. Leave fields blank when the provider supplies no value. Offer Change match from the draft. Save only when the collector explicitly selects Save copy. |
| LLR-08.4 | HLR-08, HLR-09 | Offer By title and By ISBN in Add, with one lookup field visible at a time. Let the collector submit a typed or pasted ISBN-10 or ISBN-13, with or without hyphens. Validate it before querying providers. Show the matching edition for confirmation and open the same cover summary used by title lookup. |
| LLR-08.5 | HLR-08, HLR-09 | Offer Scan barcode or QR code in Add. Prefer the rear camera and decode book barcodes and QR codes containing an ISBN on the device. Send only the extracted identifier to the existing lookup. Release the camera after a scan or cancellation. Show the normal matches for confirmation and keep typed entry available if the camera cannot start. |
| LLR-09.1 | HLR-09 | Show the cover, title, and edition when available, with Save copy visible while More details is collapsed. Use a placeholder when the cover is missing. Verify the collapsed and expanded states at a phone-width viewport. |
| LLR-09.2 | HLR-09 | Expand More details in place. Let the collector edit title, issue or volume, edition, printing, publication date, ISBN, publisher, and cover variant. Reflect title and edition edits in the summary. Retain edits when the details panel is closed and reopened. |
| LLR-09.3 | HLR-09, HLR-10 | Save the reviewed values as an owned copy. Keep the chosen source reference for provenance. Verify that editing metadata on a new copy leaves an existing copy with the same catalog match intact, and that saved changes are available after restarting the local app. |
| LLR-10.1 | HLR-10 | Run React and FastAPI directly on localhost for the first trial. Use an isolated test database. Verify the Add flow at phone width before planning hosting. |
| LLR-11.1 | HLR-11 | Replace the saved-copy list with a horizontal cover carousel. Show one full cover at a time and provide Previous and Next buttons as an alternative to swiping. Show the selected copy's metadata after 500 milliseconds without carousel movement. Hide those details while the carousel is moving. |
| LLR-11.2 | HLR-11 | Let the collector save or edit an optional whole-number rating from 1 to 5 stars and a description for the selected trial copy. Keep saved reviews across restarts and accept existing copies without reviews. |
| LLR-11.3 | HLR-11 | Wrap navigation from the first cover to the last and from the last to the first for swipes, buttons, and keyboard navigation. Show the correct details and review for the wrapped selection after the existing pause. A collection with one copy has no navigation controls. |
| LLR-11.4 | HLR-11 | Filter saved copies by title, issue or volume, edition, printing, publication date, ISBN, publisher, cover variant, catalog source, source record ID, saved review description, and rating. Combine active filters and allow any exact star rating or Unrated. Show the matching count, a clear action, and an empty state. The carousel and its wrap navigation use the filtered copies. |

## Local trial scope and decisions

The trial covers finding a match, reviewing the summary, editing details, saving a copy, and browsing saved covers with copy-level reviews. Reading progress and longer-term hosting can be specified in later design discussions.

SQLite is proposed for disposable local trial data so the first run needs no separate database service. PostgreSQL remains the previously selected deployment database. Live Metron verification depends on an account token. Simulated provider responses can cover comic matches and provider failures during local testing.

These requirements describe the restart design. The [previous requirements](../../../REQUIREMENTS.md) document records the earlier build and deployment.
