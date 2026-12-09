# Comics and Manga Collection

First implementation of version 1.0. See [REQUIREMENTS.md](REQUIREMENTS.md) for the full release scope.

With Docker Compose installed, create a project-local `.env` file containing `POSTGRES_PASSWORD` set to a strong alphanumeric password. Run `docker compose up --build` and open http://localhost:3000. The PostgreSQL data lives in the named `catalog` volume.

This local build supports adding copies, browsing and searching the catalog, Read and Unread tabs, and editing release ratings and notes. It binds to loopback for local use. Hosted sign-in, cover uploads, catalog editing, series progress and missing releases, Alembic migrations, and backup verification remain before release.

## Metadata autofill

Open **Add copy** and type a title, ISBN, or comic UPC. Matching editions appear directly beneath the lookup field after a short pause. An ISBN goes to Open Library first. Metron handles comic UPCs and focused Comic title searches. Focused Manga searches use Open Library, and All title searches run both available providers in parallel. Confirm the edition or cover before saving. You can change the populated fields, enter copy details, or add the item manually.

Open Library works with no account. Set `OPEN_LIBRARY_CONTACT` in `.env` if you want to identify your API requests with a contact email. To enable Metron, create a token in your Metron account and set `METRON_API_TOKEN` in `.env`. Apply config changes with `wsl -d Ubuntu -- docker compose up -d api web` on CodeRaptor, or use `docker compose up -d api web` on a host with Docker directly available.

The app saves source metadata with the copy and uses provider artwork for lookup previews. The current private deployment uses Tailscale Serve at https://coderaptor.tail914e80.ts.net:9443/.

Run the metadata regression checks from PowerShell against the running API image with:

```powershell
Get-Content -Raw backend/test_metadata.py | wsl -d Ubuntu -- docker compose exec -T api python -
```
