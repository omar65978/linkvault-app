# LinkVault

A personal bookmarking & note-taking service, built to the **LinkVault API — MVP Requirements** brief.

Users save web links, organise them under categories, annotate them with short notes, and keep standalone notes for quick thoughts.

**This repository is the complete product:** a REST API backend that implements the brief end-to-end, and a bilingual (English / Arabic, LTR / RTL) front-end that consumes it. One command runs both.

```
npm install              # front-end dev dependencies (jsdom, for tests)
npm install --prefix server   # API dependencies (express)
npm start                # → http://localhost:8080
```

That is it. The database file is created and seeded on first run, so the app has content the moment you open it.

---

## Requirements compliance

Every bullet in the brief, and where it is implemented. All of it is covered by automated tests.

### Categories

| Requirement | Implementation |
|---|---|
| Create categories to organise content | `POST /api/Categories` |
| Name — short text, **required** | `maxlength=100` in the form; `config.limits.category.name`; 422 with `errors.Name` |
| Name — **unique, case-insensitive** | `UNIQUE(nameKey)` where `nameKey = lower(name)`; 409 `category_name_duplicate` |
| Description — medium text, **optional** | defaults to `""`; `config.limits.category.description` |
| Date created tracked automatically | `createdAt` set by the server; a client-supplied value is ignored |
| View all / one / update / delete | `GET`, `GET /:id`, `PUT /:id`, `DELETE /:id` |
| Show how many bookmarks and notes each contains | correlated subqueries → `bookmarkCount`, `noteCount` on both list and detail |
| **Cannot be deleted while it holds content** | 409 `category_not_empty`: *"Category "Development" cannot be deleted because it still contains 3 bookmarks and 1 note. Move or delete them first."* |

### Bookmarks

| Requirement | Implementation |
|---|---|
| Save links under a specific category | `POST /api/Bookmarks` |
| URL — long text, **required** | `config.limits.bookmark.url` (2048) |
| URL — must be **valid** | `new URL()` + scheme allow-list; `javascript:` and friends rejected (stored-XSS guard) |
| URL — **unique across the system** | `UNIQUE(urlKey)` where `urlKey = lower(url)`; 409 `bookmark_url_duplicate`, across *all* categories |
| Title — medium text, required | `config.limits.bookmark.title`; 422 with `errors.Title` |
| Favourite flag — **defaults to false** | `isFavorite` default `0`, returned as a real boolean |
| Archived flag — **defaults to false** | `isArchived` default `0`, returned as a real boolean |
| Category — required, must exist | 422 `bookmark_category_not_found` naming the id |
| Date created tracked automatically | `createdAt` set server-side |
| View all / one / create / update / delete | full CRUD |
| **URL cannot be changed after creation** | `PUT` accepts title + category only; sending a different URL → 409 `bookmark_url_immutable` telling the user to delete and re-create |
| **Favourite and Archive are dedicated toggle actions** | `PATCH /Bookmarks/:id/favorite` and `PATCH /Bookmarks/:id/archive` — not part of `PUT` |
| Show category name and note count | `categoryName` via `LEFT JOIN`, `noteCount` via subquery |
| Filter by category / favourite / archive / search | `GET /Bookmarks?categoryId=&isFavorite=&isArchived=&search=`; search matches **title or URL** |

### Bookmark notes (annotations)

| Requirement | Implementation |
|---|---|
| Short annotation notes on any bookmark | `POST /api/Bookmarks/:id/notes` |
| Content — medium text, **required** | `config.limits.bookmarkNote.content`; 422 with `errors.Content` |
| Date created tracked automatically | `createdAt` set server-side |
| A bookmark can have multiple notes | one-to-many, `bookmark_notes.bookmarkId` |
| **Always accessed through their parent bookmark** | mounted at `/Bookmarks/:id/notes`; no top-level route exists |
| List all / add / delete a note | `GET`, `POST`, `DELETE /:noteId` |
| **Verify the parent bookmark exists first** | 404 `bookmark_not_found` — checked *before* validation |
| **Verify a note belongs to that bookmark before deleting** | the query is keyed on `(bookmarkId, noteId)`; guessing an id from another bookmark → 404, never a deletion |
| Deleting a bookmark deletes its notes | `ON DELETE CASCADE` in the schema |

### Standalone notes

| Requirement | Implementation |
|---|---|
| Notes not attached to any bookmark | `/api/Notes` |
| Title — medium text, required; Content — long text, required | 422 with `errors.Title` / `errors.Content` |
| Pinned flag — **defaults to false** | `isPinned` default `0` |
| Category — required, must exist | 422 `note_category_not_found` |
| Date created tracked automatically | `createdAt` set server-side |
| View all / one / create / update / delete | full CRUD |
| **Pin is a dedicated toggle action** | `PATCH /Notes/:id/pin` — not part of `PUT` |
| Show the category name | `categoryName` via `LEFT JOIN` |
| Filter by category / pinned / search | `GET /Notes?categoryId=&isPinned=&search=`; search matches **title or content** |

### Error handling

* **Consistent JSON format** — every failure is RFC 7807 ProblemDetails (the same shape ASP.NET Core emits), served as `application/problem+json`:

  ```json
  {
    "type":    "https://linkvault.app/errors/category_not_empty",
    "title":   "Conflict",
    "status":  409,
    "message": "Category \"Development\" cannot be deleted because it still contains 3 bookmarks and 1 note. Move or delete them first.",
    "code":    "category_not_empty"
  }
  ```

  Validation failures add `errors: { Field: ["…"] }` so forms can highlight the right input.

* **Never expose internals** — a test asserts no response body ever contains SQL, a stack frame, or a module path. Unexpected exceptions are replaced by a generic message; the real error goes to the log.
* **Not found** → 404 whose message names the id that was requested.
* **Duplicate** → 409 whose message says "already exists".
* **Business rule** → 409 (or 422) explaining *why*, and how many items are blocking the action.

### Logging

```
2026-09-20T09:41:23.048Z INFO  --> GET /api/Bookmarks query={"categoryId":"1","isFavorite":"true"} ip=127.0.0.1
2026-09-20T09:41:23.050Z INFO  <-- GET /api/Bookmarks?categoryId=1&isFavorite=true 200 ms=1.44
2026-09-20T09:41:23.050Z WARN  business error 404 bookmark_not_found: Bookmark with id 999 was not found.
2026-09-20T09:41:23.051Z ERROR unhandled failure: … cause=… stack=…
```

| Requirement | Implementation |
|---|---|
| Log every request with method, path, query parameters | `middleware/request-log.js` |
| Log every response with status code and milliseconds | same, measured on the `finish` event |
| Handled business errors as **warnings** | `sendError()` → `logger.warn` for any status < 500 |
| Unexpected errors as **errors with full details, server-side only** | `logger.error` with message, cause **and stack**; the client only gets the generic 500 |

Set `LOG_FILE=server/logs/api.log` to persist every line as JSON.

---

## Running it

```bash
npm install && npm install --prefix server
npm start                 # API + front-end on one origin: http://localhost:8080
```

* Front-end: `http://localhost:8080/`
* API root: `http://localhost:8080/api`

Sign in by creating an account on the sign-in page, or click **Continue in demo mode** to explore with an in-browser backend and no server involved.

### Configuration

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `8080` | listening port (`0.0.0.0`, so it works in containers) |
| `DB_FILE` | `server/data/linkvault.sqlite` | SQLite file; `:memory:` for a throwaway DB |
| `DB_SEED` | `true` | seed sample data when the database is empty |
| `SERVE_FRONTEND` | `true` | set `false` for a pure JSON API |
| `LOG_LEVEL` / `LOG_FILE` | `info` / *(console)* | logging verbosity and optional JSON log file |
| `CORS_ORIGIN` | `*` | comma-separated allow-list |
| `AUTH_REQUIRED` | `false` | require a bearer token on the data resources |
| `JWT_SECRET` | dev default | **set this in production** |

> **Authentication note.** The brief describes an open MVP API and never mentions auth, so the documented resources are reachable without a token — that contract is pinned by a test. `/api/Auth/*` exists because the shipped front-end signs in; set `AUTH_REQUIRED=true` to gate the data endpoints (the auth endpoints stay open so tokens can be obtained).

### Other commands

```bash
npm test              # everything: 405 assertions
npm run test:api      # 167 API tests (node:test)
npm run test:e2e      # 45 end-to-end assertions: real pages → real API
npm run test:frontend # 193 front-end assertions (i18n, smoke, jsdom)
npm run seed          # re-seed an existing database
npm run serve         # static-only server (no API), for the demo backend
```

---

## API reference

| Method | Path | Notes |
|---|---|---|
| `GET` | `/api/Categories` | each row carries `bookmarkCount` + `noteCount` |
| `POST` | `/api/Categories` | `{ name, description? }` |
| `GET` | `/api/Categories/:id` | 404 names the id |
| `PUT` | `/api/Categories/:id` | 409 on a duplicate name |
| `DELETE` | `/api/Categories/:id` | 409 while it holds content |
| `GET` | `/api/Bookmarks` | `?categoryId=&isFavorite=&isArchived=&search=` |
| `POST` | `/api/Bookmarks` | `{ url, title, categoryId }` |
| `GET` | `/api/Bookmarks/:id` | adds `categoryName`, `noteCount` |
| `PUT` | `/api/Bookmarks/:id` | title + category only — the URL is immutable |
| `DELETE` | `/api/Bookmarks/:id` | annotations cascade |
| `PATCH` | `/api/Bookmarks/:id/favorite` | `{}` flips; `{isFavorite:true}` sets |
| `PATCH` | `/api/Bookmarks/:id/archive` | `{}` flips; `{isArchived:true}` sets |
| `GET` | `/api/Bookmarks/:id/notes` | annotations — only via the parent |
| `POST` | `/api/Bookmarks/:id/notes` | `{ content }` |
| `DELETE` | `/api/Bookmarks/:id/notes/:noteId` | ownership is part of the key |
| `GET` | `/api/Notes` | `?categoryId=&isPinned=&search=` |
| `POST` | `/api/Notes` | `{ title, content, categoryId }` |
| `GET` | `/api/Notes/:id` | adds `categoryName` |
| `PUT` | `/api/Notes/:id` | title, content, category |
| `DELETE` | `/api/Notes/:id` | |
| `PATCH` | `/api/Notes/:id/pin` | `{}` flips; `{isPinned:true}` sets |
| `POST` | `/api/Auth/register` | `{ firstName, lastName, email, password }` → `{ token, expiresAt, user }` |
| `POST` | `/api/Auth/login` | `{ email, password }` → `{ token, expiresAt, user }` |
| `GET` | `/api/Auth/me` | identity from the bearer token |
| `GET` | `/api/Diagnostics/unexpected-error` | always 500 — proves the error pipeline |

---

## Project layout

```
├── server/                  the API
│   ├── src/
│   │   ├── server.js        entry point; graceful shutdown
│   │   ├── app.js           composition root (also used by the tests)
│   │   ├── config.js        every setting, all env-overridable
│   │   ├── logger.js        request/response lines, warn/error split
│   │   ├── http-errors.js   the one ProblemDetails error type
│   │   ├── validators.js    shared field + filter validation
│   │   ├── db/
│   │   │   ├── index.js     schema — the rules are enforced in SQL too
│   │   │   └── seed.js      sample data for a fresh database
│   │   ├── repositories/    SQL only, no HTTP concepts
│   │   ├── services/        the brief's business rules
│   │   ├── routes/          HTTP → service
│   │   └── middleware/      request logging, error handling
│   └── test/                167 tests
├── js/                      front-end
│   ├── api.js               transport, session, error normalisation
│   ├── i18n.js              EN/AR dictionary + RTL switching
│   ├── ui.js                rendering helpers, toasts, guards
│   ├── mock.js              in-browser demo backend
│   └── pages/               one module per page
├── tools/                   smoke, i18n, jsdom and end-to-end tests
└── *.html                   the pages
```

**Layering:** `route → service → repository → SQLite`. Rules live in the service (business language), and the constraints that must never be bypassed — case-insensitive uniqueness, restricted deletes, cascades — are enforced by the schema as well.

**Why SQLite?** `node:sqlite` ships with Node 22, so the project has one dependency (`express`) and runs anywhere Node does, with a real relational database and real SQL constraints. The repository layer is the only place that touches SQL, so moving to PostgreSQL or SQL Server is a single-directory change.

---

## Testing

| Suite | Assertions | What it proves |
|---|---|---|
| `npm run test:api` | 167 | every rule in the brief, in isolation, against throwaway in-memory databases |
| `npm run test:e2e` | 45 | the **real** HTML pages driving the **real** API over HTTP — a renamed field fails here |
| `npm run test:frontend` | 193 | i18n parity, smoke tests, and DOM behaviour in both languages |

The end-to-end suite is the integration proof: it boots the Express app on an ephemeral port, points the unmodified front-end at it, and asserts on what lands in the DOM — including that clicking the star icon actually changes the row in the database, and that a refused delete shows the API's explanation in the form banner.
