<!-- 
NOTE: This file serves as the English documentation and explanation for `AGENTS.md` (which is maintained in Chinese to maximize token efficiency and context retention). Any updates or new rules added to `AGENTS.md` must also be translated and updated in this file.
-->

# Agent Programming Guidelines

## Core Principles

### Single Responsibility Principle (SRP)

* Every function, class, and module should have one clear reason to change.
* Avoid "god functions" that handle multiple concerns.
* If you describe a function with "and", it likely violates SRP.
* Prefer composition over large multi-purpose units.

### Simplicity over Cleverness

* Prefer readable code over "clever" abstractions.
* Avoid premature optimization.
* If a junior engineer can’t understand it in 30 seconds → simplify.

### Explicit Over Implicit

* Make dependencies visible.
* Avoid hidden state changes.
* Avoid "magic behavior" (implicit globals, side effects).
* Isolate I/O, network, and filesystem operations where possible.

## Architecture Rules

### Separation of Concerns

Split logic into clear layers:

* UI / interface layer
* Business logic layer
* Data / persistence layer
* Utility/helpers (pure functions)
**Agent rule:** Never mix data access with business logic unless explicitly justified.

### Feature-based Modularity

* Prefer modular files over large monoliths.
* Keep file sizes reasonable (soft rule: <300–500 lines).
* Group by feature, not by type (often better for scaling systems).
* Prefer modular monolith over microservices unless scale demands it.

## System-Specific Rules

### Ecosystem & Tooling Defaults

* **Prioritize SASS:** Use SASS (`.scss`) for styling instead of standard CSS or inline styles.
* **Use `_projects`:** Leverage the modular project auto-registration system in the `_projects/` directory for new projects.
* **System Expansion:** Work within the existing systems and expand them if needed, rather than creating completely new parallel architectures.
* **Calendar pages:** Keep layout and modal styling out of `navigation/calendar.md`; use semantic classes and SCSS instead of utility-heavy inline markup.
* **Cross-origin APIs:** Spring endpoints consumed from `pages.opencodingsociety.com` should explicitly allow credentialed cross-origin requests.
* **Documentation:** Create detailed documentation for difficult or complex implementations as necessary.
* **Commenting:** Add comments for non-trivial logic, but keep them minimal and focused on *why* rather than *what*.
* **Ask Questions:** If system-level constraints, requirements, or patterns are unclear, pause and ask the user questions before proceeding.

### Project Workflow

* Treat [Makefile](Makefile) as the single source of truth; common targets are `make`/`make serve-current`, `make dev`, `make stop`, `make convert`, and `make convert-single` (details in [README.md](README.md)).
* Order matters: stop → build projects → convert notebooks/docx → split courses → jekyll serve (follow [Makefile](Makefile)).
* Project builds must run the [SASS import generator](scripts/generate_sass_imports.py) to create `_sass/projects/_all.scss`; `build-registered-projects` owns this dependency so Jekyll can resolve `projects/all`.
* **Makerspace-only publish:** `_config.yml` `exclude` currently blocks non-makerspace pages/assets (navigation, courses, games, etc.). The public site only builds makerspace pages. To restore the full site, update `exclude` and `minima.nav_pages` together — do not only delete makerspace pages.

### Makerspace Pages (Del Norte Makerspace)

* Dedicated layout: [_layouts/makerspace.html](_layouts/makerspace.html) + shared topbar [_includes/makerspace-topbar.html](_includes/makerspace-topbar.html); the only stylesheet is [assets/css/makerspace.css](assets/css/makerspace.css), with logic in [assets/js/makerspace.js](assets/js/makerspace.js).
* Pages: `index.html` (homepage, permalink `/`, includes the "Who can use it?" note), `submit.md` (print request form), `requests.md` (active requests + print history), `admin.md` (admin tools + member directory), `signin.md`, `signup.md`, `signout.md`; all use `layout: makerspace`. Do not wrap them in the minima/`page` layout again (that reintroduces the theme header/post-title chrome). **The About page was deleted** (`about.md` no longer exists — do not re-add `/about/` links in the topbar/footer).
* `index.md` is an unpublished legacy homepage draft (`published: false`) so it does not collide with `index.html`'s `/` permalink; homepage edits belong in `index.html`.
* Brand name is consistently **Del Norte Makerspace** (matches `_config.yml`).
* URL convention: makerspace pages use trailing-slash pretty permalinks (`/submit/`, `/requests/`, `/admin/`, `/signin/`, `/signup/`, `/signout/`); HTML links must use `relative_url`; JS navigation must use `msUrl()` (reads `window.MAKERSPACE_BASE` / `data-makerspace-base`). Never hard-code `window.location.href = '/requests'` — that drops `site.baseurl` or 404s depending on trailing slashes.

### Sources vs Generated Files

* Sources live in [notebook sources](_notebooks/) and [docx sources](_docx/); converted Markdown is written to [generated posts](_posts/) (generated, do not hand-edit).
* Course-split outputs (`*_csp.md`/`*_csa.md`/`*_csse.md`/`*_content.md`) are generated; never edit them. See [scripts/split_multi_course_files.py](scripts/split_multi_course_files.py).
* Conversion behavior is defined in [scripts/convert_notebooks.py](scripts/convert_notebooks.py) and [scripts/convert_docx.py](scripts/convert_docx.py).

### Project Registry & Styling

* New projects must follow [_projects/REGISTRATION.md](_projects/REGISTRATION.md); architecture reference in [_projects/ARCHITECTURE.md](_projects/ARCHITECTURE.md).
* Use SCSS-first styling; theme and styling conventions are in [README.md](README.md).

### Backend Boundary

* Makerspace shared backend: [makerspace_backend/README.md](makerspace_backend/README.md) (`python3 makerspace_backend/server.py`, default `:8787`, Render reads `PORT`, data in `makerspace_backend/data/db.json`). **Accounts, inventory, member directory, print-request status, and request chats** are owned by that API; browser `localStorage` is only a cache. Production API: `https://makerspace-api-o7u6.onrender.com` (`makerspace_api` in `_config.yml`). `make makerspace-api` / `make makerspace-api-stop`. **Render free has no persistent disk:** without a durable backend, every redeploy/cold start resets `data/db.json` to seed (members/chats/inventory wiped). **Default fix:** run `python3 makerspace_backend/setup_remote_db.py --force-backup` to push an encrypted snapshot to school Flask topic `makerspace-state-v1` (`MAKERSPACE_STATE_SECRET`; the public API denies access to that topic). Optional `MAKERSPACE_DATA_URL` (any GET/PUT JSON endpoint). On boot the server picks the richest source (remote → flask → local → seed); saves write local + a throttled Flask snapshot. Disable Render **Snapshots never lose the last save:** the old throttle dropped any save within 15 s of the previous push (an admin set Orange back in stock, then a Render restart restored the out-of-stock copy). [makerspace_backend/snapshot_pusher.py](makerspace_backend/snapshot_pusher.py) now keeps only the newest pending snapshot, always pushes it eventually, one push at a time (tests in `test_snapshot_pusher.py`; `Dockerfile` must `COPY snapshot_pusher.py`). Auto Deploy so routine git pushes do not redeploy the API.
* **Inventory announcements (read-only, ms34):** request chat has been removed entirely (no `chat-area`, `openChatIds` or `spring-chat.js` script; the backend `/api/microblog` and `/api/chats` endpoints still exist but the client no longer calls them). Inventory announcements on topic `makerspace-inventory` still go through the makerspace API proxy `GET/POST /api/inventory-feed` (POST is admin-only; production must not call Flask directly, only localhost falls back to `microblog-chat.js`). The `#inventoryFeed` on `submit`/`admin` is **read-only for everyone**: the manual `#inventoryFeedForm` box is gone, and the only posts are the automatic `"X was added."` / `"X is out of stock."` / `"X is back in stock."` sent when an admin adds an item or toggles stock; `isAutomaticInventoryAnnouncement()` hides older hand-typed posts still in the topic. Cache-bust stamp is now `?v=ms40`. Render sleep/recovery: `keep-render-awake.yml` pings `/api/health` every 14 minutes; `#makerspaceApiStatus` banner + Retry; `recoverApiState()` is armed before the first hydrate and re-hydrates every 15s and on `visibilitychange` while the API is unhealthy or the banner is stuck on `waking`/`blocked`; 502/503/504 map to retryable `NETWORK`; `isUserTyping()` only defers DOM renders, never fetches. **Member edit:** server `unquote`s `/api/members/{email}`; blank password keeps the existing one.
* **Request status machine (admin, ms34):** a yes/no decision replaces chat. Pending cards show `Accept` (`data-action="accept"` → Approved) and `Decline` (`data-action="reject"` → Rejected); Approved cards show only `Complete request` (→ Completed → print history). Students see Approved/Rejected as **Accepted/Declined** (`requestStatusLabel`) with a `.request-decision-note` on the card; declined requests appear in the student's Print history on `requests` with the fixed text **"Go to the library to know why"** (`DECLINED_MESSAGE`). The admin list and member detail `memberRequestHistory` still hide rejected requests. No backend change was needed (accept/reject/complete already existed).
* **Local testing pitfall (learned the hard way):** `bundle exec jekyll serve` injects `_config.yml`'s `makerspace_api` (the production Render URL), so a local page reads and writes **production data** by default, even with `server.py` running locally (this once flipped the production demo request to Rejected). Safe setup: create an override file outside the repo (`makerspace_api: "http://localhost:8787"` and `makerspace_flask_api: ""`), run `bundle exec jekyll serve --config _config.yml,<override>`, and run the API as `MAKERSPACE_STATE_TOPIC= MAKERSPACE_DATA_URL= MAKERSPACE_FLASK_API= python3 makerspace_backend/server.py` so it is fully cut off from Flask/remote stores. Check `window.MAKERSPACE_API` is localhost before clicking anything. Delete `makerspace_backend/data/db.json` and `data/uploads/` afterwards.
* **Home page gallery (ms35):** the `#gallery` section in `index.html` shows finished prints; images live in `assets/images/makerspace-gallery/` (webp), styled by `.gallery-grid`/`.gallery-item` (the `img` needs `height: auto`, or its width/height attributes override `aspect-ratio`). To add a print, copy one `<figure class="makerspace-panel gallery-item">`.
* **Visual design (ms36):** the look is "ink on paper with one club-blue accent" (`--ms-accent: #1f63b5`; the user asked to switch back from orange to blue; the eyebrow on the dark CTA band uses lighter `#8fb8ee` for contrast), deliberately avoiding AI-template tells (no gradients, glow shadows, emoji icons or dot eyebrows). Fonts: Archivo variable (`font-stretch: 72%` + uppercase = condensed headings; normal width = body) plus JetBrains Mono for eyebrows, badges and meta. The `@import` must stay at the very top of `makerspace.css` or browsers ignore it. Tokens live in `:root` (`--ms-ink`, `--ms-accent`, …); the old `--ms-navy/--ms-cyan/--ms-blue` names are gone, so don't reintroduce them. Subpage `.page-header-block.makerspace-panel` is a card-less title band (the doubled class overrides the panel look). The home hero is described in the ms37 entry below; `.makerspace-shell` uses `overflow-x: clip` to stop sideways scrolling on phones (don't change it to `hidden`, which breaks sticky and transitions). Cards use a numbered `.card-index`. **Logo:** a layered isometric cube (sides cut into print layer lines, blue top), with one source of truth in [_includes/makerspace-logo-mark.html](_includes/makerspace-logo-mark.html). The top bar and footer both include it; the sides use `currentColor` and the top face lifts on hover. `favicon.svg` is the same mark with **no background tile** and a tight viewBox (`3 1.5 34 37`) so the cube fills the tab icon (the user asked to drop the black box and enlarge the logo); its sides turn light on dark browser themes (`prefers-color-scheme`). The PNG/ICO files (16/32/48) are rasterized in pure Python (no PIL/ImageMagick here: point-in-polygon + supersampling + zlib PNG writer). `apple-touch-icon.png` keeps the ink tile (iOS turns transparency black). After changing the logo, regenerate them and bump the favicon `?v=ms3dN` stamp in the layout (now ms3d3). **Page transitions:** pure-CSS cross-document View Transitions (`@view-transition { navigation: auto; }`; the top bar has `view-transition-name: ms-topbar` so it stays still); unsupported browsers just navigate normally. **Scroll reveal:** add `data-reveal` (optional `style="--reveal-delay: .1s"`); `attachScrollReveal()` adds `.is-revealed` via IntersectionObserver. Elements are only hidden after JS adds `html.ms-reveal-ready`, and reduced motion turns it all off. The mobile menu is an always-laid-out drop-down animated with opacity/transform; the hamburger turns into an X via `aria-expanded`. The design borrows ideas from dnhscivitas.org (transitions, condensed headings, flat colors), but the fonts, colors and layout are original; don't copy that site.
* **Client-side page switching (ms40):** the user disliked the browser tab icon's loading spinner on every page change (Civitas avoids it with Astro's ClientRouter). [assets/js/makerspace/page-router.js](assets/js/makerspace/page-router.js) intercepts same-site link clicks: it `fetch`es the next page in the background (prefetched on hover/touch, cached 30 s), swaps only `#main` (inside `document.startViewTransition`, so the existing root cross-fade CSS and `ms-topbar` still apply), syncs the top bar's `.is-active`, calls `pushState` and handles `popstate`. Any failure falls back to a normal navigation. It then dispatches `makerspace:page-swapped`, and `makerspace.js` re-runs `attachPageHandlers()` + `renderAll()`. **Rules:** listeners on `document` must go through `listenOnDocumentOnce(key, …)` (otherwise each swap registers them again and buttons fire several times); listeners on page elements are written normally and called from `attachPageHandlers()`; first-load-only setup (the hamburger toggle, polling, visibilitychange) stays in `init()`. The 10 s poll checks the current page's elements on every tick. JS redirects use `goTo(msUrl(...))`. Don't put inline `<script>` inside `#main` (it won't run after a swap). The duplicate button rows under the admin/submit/requests titles (Home/Submit/Requests) were removed at the user's request; the sign-out page keeps its buttons.
* **Hero rework + consistent inventory names (ms38):** hero (revised in ms39): the user requires "Turn ideas into real objects" to be the first thing people see, with the text and photo never overlapping. On desktop the copy is on the left and Crouton on the right (columns 0.95fr / 1.05fr; the copy column is kept compact so the photo box stays wider than tall, otherwise the long dragon loses his tail). At ≤1100px the card stacks with **the copy first** and the photo below (`aspect-ratio: 21/9`, 16/10 at ≤900px); at ≤900px the photo caption moves to its own line under the photo so it doesn't cover Crouton. `crouton-hero.jpg` is cropped from `articulated-dragon.webp` to 1550×898 with Crouton horizontally centered (`object-position: 50% 30%`). **`sips` pitfall:** `--cropOffset` must come before `-c`, otherwise it is ignored and the crop is centered (this once left Crouton off-center); `sips` here can't write WebP, hence the JPEG. `.hero-specs` has only Materials / Files (the user asked to drop "Every job is staff-approved"). The hero and footer Sign in links carry `data-auth-area="signed-out"` so they hide once signed in. Inventory names: `inventoryDisplayName(name, material)` drops a repeated material prefix and capitalizes each word ("PETG black" → "Black" with a PETG tag). It is used in the admin list, the student color dropdown (`option.value` stays the stored name, so old requests still match), the out-of-stock panel, request card colors and announcement text ("PETG Black is out of stock."); new items are saved in that style. `inventoryKey()` also ignores "Basic" when matching ("Basic Orange" ≡ "Orange") and is used for the duplicate check when adding. Stored data was not migrated.
* **Submit page split + faster inventory feed (ms37):** `submit.md` is split into two separate `.submit-section` blocks: "Submit a print" (the form) and "Inventory" (out-of-stock colors and the announcements feed), each with its own `section-header` title and panel. The feed was slow because every load made the Render API sign in to the school Flask server (1–3 round trips) before fetching posts. [makerspace_backend/ttl_cache.py](makerspace_backend/ttl_cache.py) now caches the Flask guest cookie (10 minutes; on 401/403 it is dropped and the API signs in again once) and shared-topic posts (fresh for 20 s; when Flask fails it falls back to data up to 6 hours old; cleared when an admin posts). The `Dockerfile` must `COPY ttl_cache.py` (tests: `python3 -m unittest makerspace_backend/test_ttl_cache.py`). **The server change only takes effect after a manual Deploy on Render.** The front end stores the last 4 automatic announcements in `localStorage` under `makerspace-inventory-feed`, paints them as soon as the page opens and refreshes in the background. Requests are merged (`inventoryFeedInFlight` plus a queued refresh), unchanged HTML isn't redrawn, and on failure the cached posts stay instead of an error.
* **Home hero (ms37):** the user felt the old hero looked too much like Civitas, so it is now a bordered "spec card". Left: the copy (print-bed dot background, mono `.hero-tag` label, **sentence-case, normal-width** h1 with a blue underlined accent phrase). Right: the race car photo, flush to the edge. Bottom: `.hero-specs` (a `<dl>`: Materials / Files / Review) in three columns. On mobile the photo goes on top and the specs stack. Don't bring back the condensed uppercase headline in the home hero.
* **Admin lists scroll and search (ms36):** `#inventoryList` and `#memberList` carry `.scroll-list` (fixed max-height, `overscroll-behavior: contain`). Inventory search `#inventorySearch` matches name, material, "in stock" and "out of stock" (`inventoryMatchesQuery`). The member list now **shows every member by default** (you first, then admins, then members A–Z; `memberSortRank`), filtered by `#memberSearch`. `setListCount()` shows "3 of 17 items" in `#inventoryCount`/`#memberCount`.
* **Model file upload + admin 3D preview (ms35):** previously only the filename was saved and the file was never uploaded. Now, after the request is created, the client's `uploadModelFile()` sends the raw bytes with `PUT /api/requests/{id}/file` (`X-File-Name` header, ≤20 MB, .stl/.3mf only, request owner or admin). The admin card's `Preview model` button (`data-model-preview`) `GET`s the same path and renders it in a `<dialog class="model-preview-dialog">` attached to `body`, outside the lists, so the 10s list rebuild never closes it. Rendering lives in [assets/js/makerspace/model-preview.js](assets/js/makerspace/model-preview.js) (`window.MakerspaceModelPreview.render`; dynamically imports three@0.160.0 + OrbitControls/STLLoader/3MFLoader from esm.sh on first use; converts Z-up to Y-up and sits the model on the grid; shows the size in mm; has a Download button). Storage logic is in [makerspace_backend/model_files.py](makerspace_backend/model_files.py) (tests: `python3 -m unittest makerspace_backend/test_model_files.py`); files go to `makerspace_backend/data/uploads/<requestId>.<ext>`. **The user chose Render free's temporary disk:** redeploys, restarts and sleep wipe the files. They are not in db.json or the Flask snapshot (200-char chunks can't hold them); a missing file returns 404 "no longer on the server". The `Dockerfile` must also `COPY model_files.py`, or Render fails on import. CORS now allows `PUT` and `X-File-Name`.
* **Inventory stock toggle & faster out-of-stock refresh (ms32):** admin inventory items are no longer removed via a Remove button — each row has an in/out-of-stock slider (`data-inventory-stock` checkbox + `.inventory-stock-slider` in `renderInventoryList`); server side is `PATCH /api/inventory/{id}` with body `{inStock: bool}` (admin-only in `do_PATCH`, 400 when the field is missing). Items with `inStock: false` stay in state but are filtered out of the student color dropdown (`inventoryForMaterial`). The out-of-stock panel (`outOfStockByMaterial`) = defaults ∪ all state items that are unstocked/flagged, so admin-added custom colors show up when toggled out (the old catalog-diff only checked defaults). Announcements: `in` → `"X is back in stock."`, `out`/`removed` → `"X is out of stock."`. **Default inventory = 17 items** (JS `defaultInventory()`: 7 short names Orange/White/Dark Green/Yellow/Red/Lime Green = PLA, Clear = PETG, plus 10 lowercase-prefixed names: PLA basic purple, PLA basic blue, SILK+ blue, PLA matte orange, PLA basic mistletoe green, PLA matte mandarin orange, PETG dark brown, PETG translucent, PLA matte charcoal, PETG black; **Black PLA was deliberately removed from the defaults** at the user's request — a live Black item is unaffected). `server.py DEFAULT_INVENTORY` holds the same 17 items under **Title Case** names (PLA Basic Orange, PETG Clear, SILK+ Basic Blue, PLA Matte Charcoal Black, …) — the user explicitly chose to change server.py only and not propagate that naming to JS/live; the two sources intentionally differ and the divergence only affects a fresh seed. **Local API test gotcha:** `python3 makerspace_backend/server.py` shares the production Flask snapshot topic — saves during local tests push intermediate state into the snapshot that production restores from (a test `inStock` flag once leaked into production; each save also pushes hundreds of small chunks and takes minutes). When testing locally, run with `MAKERSPACE_STATE_TOPIC=` (empty) to disable snapshot push/pull. **Faster refresh:** state poll 20s→10s, and `visibilitychange` now also `hydrateFromApi()`s + renders while the API is healthy (previously `recoverApiState` returned early when healthy, so tab-back showed stale stock).
* Other backend services live in [node_backend/README.md](node_backend/README.md) and are separate from the site build pipeline; read it before making backend changes.

## Coding Standards

### Naming Conventions

Names should:

* Explain *intent*, not implementation.
* Avoid abbreviations unless standard.
* Be consistent across the codebase.
* Example: Use `normalizeUserTransactionData()` instead of `procData2()`.

### Error Handling

* **Fail Fast:** Validate inputs early, raise errors immediately with clear messages, and don't silently ignore failures.
* **Defensive Programming:** Assume inputs are invalid or malicious, add guards for edge cases, and never trust external data sources.
* **Discipline:** Never swallow exceptions silently. Always include context in errors and use typed/custom errors where appropriate.

### Logging Rules

* Log meaningful events, not noise.
* Logs should answer: *what happened and why?*
* Avoid logging sensitive data.

## Testing Rules

### Behavior-driven Tests

* Tests should describe behavior, not implementation.
* Every critical logic path should be testable.
* Prefer unit tests for logic, integration tests for flows.

### Critical Path Coverage Required

* **Agent rule:** If code changes behavior, update or add tests.
* Ensure deterministic behavior (avoid randomness unless explicitly required, fix seeds when needed).

## Agent Behavior Rules

### Plan Before Coding

* For non-trivial tasks: write a short plan before coding.
* Break into steps before implementation.

### Minimize Diffs

* Prefer minimal diffs over refactors unless required.
* Don’t rewrite working code without reason.

### Follow Existing Patterns

* Match existing codebase style and structure.
* Don’t introduce new architecture unless necessary.
* **Verify Assumptions:** If unclear, infer cautiously and flag assumptions. Never silently guess critical requirements.

### Self-Updating and Continuous Learning

* **Update this file:** As you iterate, make mistakes, and learn new system patterns or constraints, actively update `AGENTS.md` (and its optimized counterpart) with important notes so the system improves over time.

## Anti-Patterns

### God Functions

* Avoid functions that do too many things. Stick to SRP.

### Hidden Side Effects

* Ensure predictability by keeping side effects explicit and well-documented.

### Over-engineering

* **YAGNI (You Aren’t Gonna Need It):** Don’t build features unless required now. Avoid speculative generalization.
* Optimize only after correctness is guaranteed (Profile before optimizing).
