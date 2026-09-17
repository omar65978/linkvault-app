# LinkVault — front-end

A bookmarks & notes client for the LinkVault ASP.NET API. Plain HTML/CSS/JS —
no framework, no build step, no runtime dependencies.

The interface is fully **bilingual (English / العربية)** with automatic **RTL**
layout, and ships with an in-browser **demo mode** so it can be explored with
no backend at all.

---

## Quick start

```bash
npm start          # static server on http://0.0.0.0:8080
```

Any static server works too (`python3 -m http.server`, nginx, GitHub Pages…).
Open the site and either sign in against the real API, or click
**“Continue in demo mode”** on the sign-in page.

> The pages must be served over HTTP — opening them from `file://` breaks
> `localStorage` partitioning in some browsers and blocks the CDN stylesheets.

`GET /__health` returns `{"ok":true,…}` — useful behind a proxy to tell a real
outage from a tunnel that has not reconnected yet.

### Tests

```bash
npm run check      # static: dictionary parity, missing keys, inline handlers, script order
npm test           # check + 95 runtime assertions + 98 DOM assertions (needs `npm install`)
npm run test:dom   # just the jsdom integration suite
```

`jsdom` is the only dependency and it is a **devDependency** — the shipped
front-end stays dependency-free.

---

## Configuration

| Setting | Where | Default |
| --- | --- | --- |
| API base URL | `localStorage.lv_api_base` → `window.LINKVAULT_CONFIG.apiBase` | `http://linkvaultapi.runasp.net/api` |
| Language | `localStorage.lv_lang` (`en` / `ar`) | browser language, else `en` |
| Theme | `localStorage.lv_theme` (`light` / `dark`) | `dark` |
| Demo mode | `localStorage.lv_mock` (`1`) + demo data in `lv_mock_db` | off |
| Session | `localStorage.lv_token` (JWT) | — |

Point the UI at a local backend from the console:

```javascript
LV.setApiBase('https://localhost:7001/api');   // or LV.setApiBase(null) to reset
```

---

## Architecture

```
index.html            redirector → categories.html or login.html
login.html            sign in · register · demo mode
categories.html       category CRUD
bookmarks.html        bookmark list, filters, CRUD, favourite/archive
bookmark.html         bookmark detail + annotation notes
notes.html            standalone notes, filters, CRUD, pin

js/i18n.js            dictionaries (en/ar), t(), tCount(), language + RTL bootstrap
js/mock.js            in-browser demo backend (localStorage, mirrors the real contract)
js/api.js             transport: config, JWT/session, error normalisation, resource shortcuts
js/ui.js              presentation: navbar, theme, toasts, confirm dialog, forms, tables, boot
js/pages/*.js         one module per page — state and behaviour only

css/style.css         design tokens + components (layer 1: original, layer 2: additions & RTL)
tools/                static server, i18n linter, smoke test, DOM test
```

### Layering rules

1. **`i18n.js`** knows nothing about the DOM beyond `<html lang|dir>` and the
   Bootstrap stylesheet link. It is loaded **first, in `<head>`**, so the
   language (and therefore the LTR/RTL Bootstrap build) is decided before the
   first paint — no flash of the wrong direction.
2. **`api.js`** never touches presentation. Every failure is normalised into an
   `Error` carrying `.fieldErrors` (ASP.NET `ProblemDetails` aware) and `.status`.
3. **`ui.js`** owns everything visual that is shared. Pages do not re-implement
   toasts, modals, tables or validation display.
4. **`js/pages/*.js`** hold page state and wire events. They are IIFEs: nothing
   leaks into the global scope.

### No inline handlers

Markup contains **zero** `onclick`/`oninput` attributes — `npm run check` fails
the build if one appears. Actions are declared as data and handled by one
delegated listener:

```html
<button data-action="delete" data-id="12">Delete</button>
```

```javascript
UI.delegateActions({ delete: (el) => remove(Number(el.dataset.id)) });
```

This is what removed the previous injection hole: row titles and category names
used to be interpolated straight into `onclick="del(1,'${esc(title)}')"`, so a
name containing `'` or `</script>` could execute. Values now travel in
attributes and are escaped once, in one place.

### Double-submit protection

Two layers, because one is not enough:

* `UI.inflight(key, fn)` collapses bursts of the same action into a single
  request. It is applied **before** the handler reads the form — a disabled
  button only takes effect after the current task ends, so three rapid Enter
  presses would otherwise fire three POSTs.
* `UI.withBusyButton(btn, label, fn)` disables the button and restores it in a
  `finally`, so a failed request never leaves the form locked.

---

## Internationalisation

### Markup

```html
<h1 data-i18n="bm.pageTitle">Bookmarks</h1>
<input data-i18n-placeholder="bm.filter.search" placeholder="Title or URL…"/>
<button data-i18n-title="bm.toggleFav" title="Toggle favorite">★</button>
<div data-i18n-html="some.trusted.key"></div>
<title data-i18n="bm.pageTitle" data-i18n-keep>LinkVault — Bookmarks</title>
```

`data-i18n-keep` composes the document title as `<brand> — <page>`;
`data-i18n-title-manual` opts out entirely (used by `bookmark.html`, whose title
is the bookmark’s own name).

### Code

```javascript
t('bm.confirmDelete', { name: b.title });   // interpolation
I18N.tCount('cat.bookmarksCount', 3);       // plural-aware
I18N.fmtDate(note.createdAt);               // locale-aware date
```

### Plurals

English needs `one`/`other`. Arabic implements the full CLDR set
(`zero`/`one`/`two`/`few`/`many`/`other`) — `رابط واحد`, `رابطان`,
`5 روابط`, `15 رابطاً`, `100 رابط`. `tCount()` picks the form and falls back to
`.other` whenever a language does not define one.

### RTL

* `<html lang|dir>` is stamped before first paint.
* The Bootstrap **RTL build** is loaded for Arabic, so its logical utilities
  (`ms-*`, `text-start`, `float-*`) flip correctly.
* Hand-written components use logical properties (`margin-inline-*`,
  `inset-inline-end`, `text-align: start|end`).
* Directional decorations are mirrored in CSS: toast slide-in, the “back” arrow,
  the action column.
* Latin-script content inside an RTL page (URLs, dates, the user chip) is
  isolated with `direction: ltr; unicode-bidi: isolate`.
* Arabic gets its own font stack (Cairo), a slightly larger size, and drops
  `text-transform: uppercase` / `letter-spacing`, which are meaningless for
  Arabic script.

### Keeping the dictionaries honest

`npm run check` verifies:

* every key exists in **both** languages (Arabic-only plural forms are allowed),
* every `data-i18n*` attribute in markup resolves to a real key,
* every `t('…')` / `tCount('…')` call resolves — including dynamically composed
  prefixes such as `t('auth.strength.' + level)`,
* interpolations match between languages (`{name}` cannot appear in one only),
* each plural family defines `.other`,
* no inline event handlers,
* `js/i18n.js` is loaded before the Bootstrap stylesheet on every page.

---

## Demo mode

`js/mock.js` is a small router over `localStorage` that mirrors the real API:
the same routes, the same response shapes, the same `ProblemDetails`-style
errors, and the same business rules (a category holding bookmarks or notes
cannot be deleted; a bookmark URL is immutable after creation). It signs you in
with a syntactically valid fake JWT so the navbar can render the session.

It exists so the UI — including both languages and the RTL layout — can be
reviewed, demoed and tested without deploying the backend. `apiFetch()`
short-circuits into it only while `lv_mock === '1'`; the “Exit demo mode”
button clears the flag, the data and the token.

---

## API surface used

```
POST   /Auth/login                 POST   /Auth/register
GET    /Categories                 POST   /Categories
PUT    /Categories/{id}            DELETE /Categories/{id}
GET    /Bookmarks?categoryId&search&isFavorite&isArchived
GET    /Bookmarks/{id}             POST   /Bookmarks
PUT    /Bookmarks/{id}             DELETE /Bookmarks/{id}
PATCH  /Bookmarks/{id}/favorite    PATCH  /Bookmarks/{id}/archive
GET    /Bookmarks/{id}/notes       POST   /Bookmarks/{id}/notes
DELETE /Bookmarks/{id}/notes/{noteId}
GET    /Notes?categoryId&search&isPinned
POST   /Notes                      PUT    /Notes/{id}
DELETE /Notes/{id}                 PATCH  /Notes/{id}/pin
```

All requests are authenticated with `Authorization: Bearer <jwt>`. A `401`
clears the session and redirects to `login.html?returnUrl=<current page>`, and
the login page honours that `returnUrl` (relative same-origin targets only —
external URLs are rejected).

---

## Keyboard shortcuts

| Key | Where | Action |
| --- | --- | --- |
| `n` (or `ن`) | bookmarks / notes list | open the create dialog |
| `/` | bookmarks / notes list | focus the search field |
| `Enter` | inside a modal form | submit |
| `Esc` | inside a modal | close |

---

## Accessibility notes

* Landmarks (`<main>`, `<nav>`), table `<caption>`s and `scope="col"` headers.
* `aria-pressed` on every toggle (favourite, archive, pin, theme).
* `aria-invalid` + adjacent `.field-error` text on invalid inputs.
* Toasts live in a `role="status"` `aria-live="polite"` region.
* Focus moves into the modal field that matters when a dialog opens.
* The confirm dialog replaced `window.confirm`, so destructive actions are
  themed and translated like everything else.
