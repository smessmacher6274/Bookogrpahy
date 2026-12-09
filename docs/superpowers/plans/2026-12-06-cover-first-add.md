# Cover-first Add Copy implementation plan

**Goal** Run the approved Add flow on CodeRaptor and provide a private iPhone test link.

**Architecture** A separate React entry point calls the existing FastAPI metadata router. A local FastAPI entry point serves the built frontend and stores draft-confirmed copies in an isolated SQLite file. Tailscale Serve proxies a dedicated HTTPS port to the loopback server.

**Spec** [Cover-first Add Copy design](../specs/2026-12-06-cover-first-add-design.md)

## Tasks

- [x] Implement the isolated trial server in `backend/trial.py`. Save and read two copies from the same source record with different printing values. Verify optional fields and persistence after reopening the database.
- [x] Create the trial frontend under `frontend/trial/`. Reuse the metadata endpoints. At 390 CSS pixels, verify that typing shows matches, choosing one shows a collapsed cover summary, and reopening More details retains edits.
- [x] Build the trial frontend and start FastAPI directly on CodeRaptor. Verify the private [Tailscale trial](https://coderaptor.tail914e80.ts.net:9444/) and a live Open Library ISBN lookup.
- [x] Verify LLR-08.4. Use By ISBN in the live browser to find a hyphenated ISBN, select the edition, and confirm the prefilled ISBN under More details. Check that the API rejects an invalid checksum.
- [x] Verify the software checks for LLR-08.5. Decode a generated ISBN QR image with ZXing, check identifier extraction and unsupported QR handling, and verify the scanner bundle and ISBN lookup through Tailscale.
- [ ] Verify camera permission, a physical book scan, and camera release on the owner's iPhone.
- [x] Verify HLR-11. At 390 CSS pixels, navigate between cover slides and confirm the displayed details and review draft follow the selected copy. Test review validation and persistence after restart in an isolated SQLite database.
- [x] Verify LLR-11.3 in the live trial at 390 CSS pixels. Previous and Arrow Left wrap from the first cover to the last. Next and Arrow Right wrap back to the first. The details match the selected cover at both ends.
- [ ] Verify wrapping with a physical touch swipe on the owner's iPhone.
- [x] Verify recovery at both ends when the last scroll position falls just short of the duplicate cover. Check that wrap waits for finger release. At 390 CSS pixels, repeat native horizontal scrolls in both directions across the ends and verify that Previous still wraps.
- [x] Verify LLR-11.3 with consecutive swipes through four covers. Automated tests exercise full loops in both directions without a pause at the wrap. At 390 CSS pixels in the live trial, pointer drags wrapped in both directions and advanced again after each wrap.
- [x] Verify the touch-event path at 390 CSS pixels with four test copies. Repeat swipes past the wrap in both directions, including when the pointer stream is canceled during each swipe. Confirm vertical page scrolling, matching book details, and wrapping with Previous and Next. Physical iPhone verification remains pending.
- [x] Verify LLR-11.4. Automated tests cover combined metadata and exact rating, ISBN formatting, and Unrated. At 390 CSS pixels on the live trial, combine publication date and rating, collapse the filters, wrap through the matching covers, and verify the empty state and Clear filters.
- [ ] Verify the missing-cover presentation and live Metron lookup. Live Metron verification requires an API token.
