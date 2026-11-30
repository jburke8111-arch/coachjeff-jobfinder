# 005 — Reject unsafe job URLs before they reach an href

- **Created:** 2026-11-28
- **Status:** implemented
- **Commit:** (filled in when it lands)
- **Follow-up:** (none)

---

## Layer 1 — Behavior

### Change

Add a scheme-validating `safeUrl()` helper and use it at the four places a URL
is interpolated into an `href`. Separately, drop a saved-job record during
`?saved=` import when it carries a URL that is not `http(s)`, so hostile URLs
never reach `localStorage`.

### Why

A URL whose scheme is `javascript:` executes script when the user clicks the
link. `esc()` cannot prevent this — there is no character in
`javascript:alert(1)` for it to escape. Two independent ways in:

1. **Job APIs.** `renderJob()` interpolates `j.url` raw from third-party
   scraper and API responses.
2. **Backup links (worse).** `importSavedJobsFromURL()` decodes a `?saved=`
   query parameter into saved-job records and writes them to `localStorage`
   with no validation of any field. An attacker who gets a user to open one
   crafted link gets a persistent, clickable `javascript:` URL rendered in
   that user's saved-jobs list on every subsequent visit. This path is fully
   attacker-controlled and needs no upstream compromise.

### Before

**The four `href` interpolation sites**, all confirmed by reading the code:

| Site | Code today | Data source | State |
|---|---|---|---|
| `jobfinder-ui.js:557` | `href="${j.url}"` | third-party job APIs | fully raw — attribute breakout *and* scheme |
| `jobfinder-ui.js:779` | `href="${c.url}"` | `COACH_PICKS_*` in `jobfinder-data.js` | raw, hardcoded data |
| `jobfinder-ui.js:1794` | `href="${buildSearchUrl(c, kw)}"` | roster in `jobfinder-data.js`; keyword already `encodeURIComponent`'d at `jobfinder-ui.js:785` | raw, hardcoded data |
| `jobfinder-storage.js:373` | `href="${esc(j.url)}"` | `localStorage` | `esc()` stops breakout, not scheme |

All four are defects. `jobfinder-storage.js:373` escapes its URL but does not
validate the scheme, so it is the fourth bug rather than a pattern the others
can be brought in line with.

**The import path:**

- `unpackSavedJob()` (`jobfinder-storage.js:181`) sets `url: unfoldUrl(o.u)` at
  line 186 with no validation.
- `unfoldUrl()` (`jobfinder-storage.js:166`) returns the remainder verbatim for
  the `0` prefix token, so `0|javascript:alert(1)` yields
  `javascript:alert(1)`.
- The import loop (`jobfinder-storage.js:242-250`) guards only on
  `if(!rec.url && !rec.title) continue;` at line 245.
- `importSavedJobsFromURL()` runs unconditionally on load at
  `jobfinder-storage.js:509`.

**Existing escape helper:** `esc()` is a global function declaration at
`jobfinder-ui.js:1880`. `jobfinder-storage.js` already depends on it
(`:56`, `:370`, `:373`) via the script order in `index.html:1027-1029`
(`core` → `ui` → `storage`).

**A saved job may legitimately have no URL.** `toggleSaveJob()` stores
`url: j.url || ''` at `jobfinder-storage.js:294`, and `renderSavedJobs()`
already branches on it at `jobfinder-storage.js:372-374`, rendering a
non-clickable `<span class="sj-title">` when the URL is empty.

### After

- `parseHttpUrl()`, `isSafeUrl()` and `safeUrl()` are defined next to `esc()`
  in `jobfinder-ui.js`. A URL that parses as absolute `http:` or `https:` is
  returned escaped; everything else yields `'#'`.
- All four `href` sites call `safeUrl()`. Sites 557 and 373 are the fixes;
  sites 779 and 1794 are hardening — their data is hardcoded today, and
  wrapping them means there is one rule with no exceptions to remember.
- `importSavedJobsFromURL()` discards an incoming record whose URL is present
  but not `http(s)`. A record with an **empty** URL keeps today's behavior and
  falls through to the existing line-245 guard, so legitimately URL-less saved
  jobs still import.
- Records already poisoned in `localStorage` from before this change render as
  inert text, because the render-side fix at `jobfinder-storage.js:373`
  neutralizes them without needing a migration.

### Non-goals

- **`toggleSaveJob()` (`jobfinder-storage.js:294`)** also stores a raw `j.url`
  from search results. The render-side fix covers it on display. Validating
  that write path is a separate change.
- **CSV export (`jobfinder-storage.js:402`)** writes `j.url` into a
  spreadsheet cell. CSV formula injection is a different vulnerability class
  and is not addressed here.
- **The other `innerHTML` assignments** in both files (status lines, counters,
  breakdowns) are not audited by this change.
- **The implicit dependency** of `jobfinder-storage.js` on globals defined in
  `jobfinder-ui.js` is recorded here as existing debt. This change relies on
  it exactly as the current code does and does not refactor it.
- **No test harness is introduced.** The repo has none, and building one is
  scheduled separately. Verification here is by hand, and the conditions below
  are written so a future suite can codify them directly.

### Done when

Helper behavior:

- `safeUrl('https://boards.greenhouse.io/acme/jobs/1')` →
  `'https://boards.greenhouse.io/acme/jobs/1'`
- `safeUrl('http://example.com/x')` → `'http://example.com/x'`
- `safeUrl('javascript:alert(1)')` → `'#'`
- `safeUrl('JaVaScRiPt:alert(1)')` → `'#'`
- `safeUrl('data:text/html,<script>alert(1)</script>')` → `'#'`
- `safeUrl('vbscript:msgbox(1)')` → `'#'`
- `safeUrl('" onmouseover="alert(1)')` → `'#'`
- `safeUrl('admin/delete')` → `'#'` — relative strings are rejected, not
  resolved against our own origin
- `safeUrl('')` → `'#'`
- `safeUrl(undefined)` → `'#'`
- `safeUrl(null)` → `'#'`
- `safeUrl('https://x.test/a?b=1&c=2')` returns a string containing `&amp;`,
  not a bare `&`
- `isSafeUrl('https://x.test/')` → `true`; `isSafeUrl('javascript:alert(1)')`
  → `false`; `isSafeUrl('')` → `false`

Import behavior:

- `unpackSavedJob({t:'X', c:'Y', u:'0|javascript:alert(1)'}).url` →
  `'javascript:alert(1)'` — `unpackSavedJob` itself is unchanged; the drop
  happens in the import loop
- After importing a `?saved=` payload containing
  `[{t:'Evil', c:'Co', u:'0|javascript:alert(1)'}]`, `savedJobs()` contains no
  record with title `'Evil'`
- After importing a payload containing
  `[{t:'Good', c:'Co', u:'1|acme/jobs/1'}]`, `savedJobs()` contains a record
  whose `url` is `'https://boards.greenhouse.io/acme/jobs/1'`
- After importing a payload containing `[{t:'NoUrl', c:'Co', u:'0|'}]`,
  `savedJobs()` contains a record with title `'NoUrl'` and `url === ''` —
  URL-less saved jobs are not collateral damage
- Importing a payload of one hostile and one good record adds exactly 1, and
  the status message reports `1`

Render behavior:

- `renderJob({title:'T', company:'C', location:'L', url:'javascript:alert(1)'},
  '', '')` returns a string containing `href="#"` and not containing
  `javascript:`
- `renderJob` with `url:'https://boards.greenhouse.io/acme/jobs/1'` returns a
  string containing that URL in the `href`
- With a poisoned record written directly into `localStorage` under the
  saved-jobs key, `renderSavedJobs()` produces `<span class="sj-title">` and no
  `<a>` element whose `href` begins with `javascript:`

No regression in roster links:

- For every entry in `DIRECT_EMPLOYERS` and `COACH_PICKS_*` in
  `jobfinder-data.js`, `safeUrl(url)` round-trips to a URL that still resolves
  to the same employer page — checked by comparing `safeUrl(u)` against `u`
  for all entries and inspecting every difference. `new URL().href` normalizes
  (for example `https://careers.oracle.com` gains a trailing slash), so exact
  string equality is not the bar; an unchanged destination is.

### Conditions that cannot be phrased as `f(input) → output`

- **"Clicking the link no longer executes script."** The payoff is a browser
  click, not a return value. Verified by hand in the browser with the
  reproduction in Layer 2.
- **`savedAt` in `unpackSavedJob()`** is `new Date().toISOString()` (line 189),
  a direct clock read, so a record built by it is never byte-comparable. All
  conditions above therefore assert on specific fields, never whole-object
  equality.

---

## Layer 2 — Implementation

### Touch points

| File | Function / line | Change |
|---|---|---|
| `jobfinder-ui.js` | next to `esc()` at `:1880` | **add** `parseHttpUrl()`, `isSafeUrl()`, `safeUrl()` |
| `jobfinder-ui.js` | `renderJob()`, `:557` | `href="${j.url}"` → `href="${safeUrl(j.url)}"` |
| `jobfinder-ui.js` | `renderCoachPicks()`, `:779` | `href="${c.url}"` → `href="${safeUrl(c.url)}"` |
| `jobfinder-ui.js` | `:1794` (inside the `selectedDirect` map) | `href="${buildSearchUrl(c, kw)}"` → `href="${safeUrl(buildSearchUrl(c, kw))}"` |
| `jobfinder-storage.js` | `renderSavedJobs()`, `:373` | `href="${esc(j.url)}"` → `href="${safeUrl(j.url)}"` |
| `jobfinder-storage.js` | `importSavedJobsFromURL()`, loop at `:242-250` | add the unsafe-URL drop |
| `sw.js` | `CACHE_VERSION`, `:15` | bump, so cached copies of the vulnerable scripts are retired |

### Approach

**1. The helper, added beside `esc()` in `jobfinder-ui.js`.**

```js
// Only http(s) belongs in an href. A `javascript:` or `data:` URL executes on
// click and esc() cannot stop it — there is no character in it to escape.
// No base is passed to `new URL`, so a relative string such as "admin/delete"
// throws instead of resolving against our own origin and masquerading as an
// employer link. Every URL we handle, from APIs and from the roster, is
// absolute.
function parseHttpUrl(u){
  try {
    const p = new URL(String(u == null ? '' : u));
    return (p.protocol === 'https:' || p.protocol === 'http:') ? p : null;
  } catch(e){ return null; }
}
function isSafeUrl(u){ return parseHttpUrl(u) !== null; }
function safeUrl(u){ const p = parseHttpUrl(u); return p ? esc(p.href) : '#'; }
```

Three functions rather than one because the import path needs the boolean
without the HTML escaping, and sharing `parseHttpUrl` keeps one definition of
"safe" rather than two that can drift. `String(u == null ? '' : u)` keeps
`undefined` from becoming the literal string `"undefined"`.

`esc(p.href)` stays on the output even though a parsed `href` rarely contains a
quote — it costs nothing and means no site has to reason about whether this
particular URL is quote-free.

**`safeUrl()` is for HTML context only; `isSafeUrl()` is for everything else.**
`safeUrl()` returns HTML-escaped text, so a URL containing `&` comes back
carrying `&amp;`. That is correct — and required — inside an attribute in an
HTML string, because the parser decodes it back to `&`. It is wrong anywhere
the browser does no HTML decoding: `el.href = safeUrl(u)`,
`window.open(safeUrl(u))` and `fetch(safeUrl(u))` all break on the literal
`&amp;`. Those callers check with `isSafeUrl(u)` and then use the original,
unmodified URL. All four sites in this change interpolate into HTML strings, so
all four use `safeUrl()`; the import guard is a decision rather than output, so
it uses `isSafeUrl()`. The distinction is recorded in a comment above the
helpers so the next caller does not have to rediscover it.

**2. The four call sites.** Mechanical substitution per the table above. At
`:1794`, `safeUrl()` wraps the *result* of `buildSearchUrl()`, so the
`{q}` placeholder is already substituted before validation.

**3. The import drop,** in the loop at `jobfinder-storage.js:242-250`:

```js
    const rec = unpackSavedJob(o);
    // A URL that is present but not http(s) means a crafted backup link, not
    // a real backup — drop the whole record. An EMPTY url is normal (see
    // toggleSaveJob) and falls through to the title guard below.
    if(rec.url && !isSafeUrl(rec.url)) continue;
    if(!rec.url && !rec.title) continue;
```

`unpackSavedJob()` itself is left alone. The record it builds stays a faithful
decode of the payload; the policy decision about whether to keep it lives in
the importer, next to the other guards. This also keeps `rec.id` meaningful —
`jobId()` (`:120`) hashes `j.url` when present, so blanking the URL inside
`unpackSavedJob` would have silently changed the id basis.

The `added` counter is untouched, so a dropped record is simply not counted and
the existing status message at `:254-256` reports the true number restored. No
new copy.

### Side effects

- **`localStorage` shape: unchanged.** No key, field, or value format moves.
  Records already stored are read and written exactly as before. This spec
  exists because `CLAUDE.md` requires one for any change to
  `jobfinder-storage.js`, not because the stored shape moves.
- **Existing poisoned records stay in `localStorage`** and are neutralized at
  render time only. Deliberate: a migration that rewrites stored records is a
  larger change with its own failure modes, and the render fix is what protects
  users who are already affected. Flagged for the write-path follow-up.
- **`?saved=` links sent before this change still work.** Folding tokens and
  field names are untouched, so old links import identically — unless they
  carry a non-`http(s)` URL, which is the intent.
- **URL normalization is now applied to every rendered link.**
  `new URL().href` can alter a URL's text (trailing slash on a bare origin,
  percent-encoding of stray characters) while preserving its destination. This
  reaches the roster links at `:779` and `:1794`, which were previously emitted
  byte-for-byte. Covered by the roster round-trip condition in Layer 1.
- **`jobfinder-storage.js` gains a second dependency on a `jobfinder-ui.js`
  global** (`safeUrl`/`isSafeUrl` alongside `esc`). Same direction and same
  load-order assumption as today, so no new ordering constraint — but it does
  deepen the coupling noted in the non-goals.
- **The service worker caches both changed files.** `jobfinder-ui.js` and
  `jobfinder-storage.js` are both listed in `APP_SHELL` (`sw.js:16-25`). The
  worker is network-first, so an online user always receives the patched
  scripts — but an offline user would keep executing the vulnerable
  `jobfinder-ui.js` out of the old cache. Since `activate` deletes every cache
  whose key is not the current `CACHE_VERSION` (`sw.js:37-45`), bumping that
  constant is what actually retires the vulnerable copy. A security fix should
  not depend on the user being online, so the bump is part of this change
  rather than deferred.
- **`target="_blank"` with `href="#"`.** A rejected URL at `:557` opens a blank
  tab on click instead of doing nothing. Mildly odd, harmless, and only reached
  by data that is hostile or broken.

### Risks

**Silent:**

- *A legitimate employer URL is rejected and becomes `'#'`.* A dead link looks
  like a styling bug, not a security control, and nobody reports it. Most
  likely cause would be a scheme-relative URL (`//host/path`), which
  `new URL()` rejects without a base. Detected by the roster round-trip check
  and by grepping API fixtures for URLs that do not start with `http`.
- *URL normalization changes a search URL's meaning* on a job board that is
  strict about encoding. Detected by the same roster check — every difference
  gets looked at, not just counted.
- *A valid saved job is dropped on import.* Guarded by the explicit
  `rec.url &&` condition and by the `NoUrl` case in the Layer 1 conditions.
  Without that guard this change would quietly delete every URL-less saved job
  a user restores.

**Loud:**

- *`safeUrl` is not defined when `jobfinder-storage.js` runs.* Would throw a
  `ReferenceError` on first render of the saved-jobs list. Impossible under
  the current `index.html` order, and obvious in the console if that order ever
  changes.

### Reproduction, for verification by hand

Before the change, in the browser console on the live page:

```js
// 1. Build a hostile backup link, the way an attacker would.
const payload = btoa(unescape(encodeURIComponent(JSON.stringify(
  [{t:'Evil', c:'Co', u:'0|javascript:alert(document.domain)'}]
)))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
location.search = '?saved=' + payload;
// 2. Open the saved-jobs list and click "Evil" → alert fires.

// 3. Independently, poison the render path directly:
renderJob({title:'T', company:'C', location:'L', url:'javascript:alert(1)'}, '', '')
  .includes('javascript:');   // → true before, false after
```

After the change: step 2 shows no `Evil` row at all, and step 3 returns
`false`. Then re-run step 1's import, reload, and confirm a record poisoned
into `localStorage` by hand still renders as plain text with no anchor.

### What was actually checked

The repo has no test suite, so the conditions were checked by loading the real
source files under `node` with DOM and `localStorage` stubs, concatenated in
the `index.html` order (`data` → `core` → `ui` → `storage`) so they share one
top-level scope as they do in the browser. The assertions ran against the
shipped `renderJob()`, `renderCoachPicks()`, `renderSavedJobs()`,
`unpackSavedJob()` and `buildSearchUrl()`, not against copies.

| Condition group | How checked | Result |
|---|---|---|
| `safeUrl` / `isSafeUrl` behavior (16 conditions) | extracted helper block, direct assertions | 16/16 pass |
| Import drop, `unpackSavedJob` decode, URL-less survival (16 conditions) | pure functions from `jobfinder-storage.js`; the loop body was re-run verbatim and the shipped source asserted to still contain each guard line | 16/16 pass |
| `renderJob`, `renderCoachPicks`, `renderSavedJobs` (14 conditions) | real functions, full source loaded under stubs | 14/14 pass |
| Roster round-trip | `safeUrl()` over all 129 roster URLs — 40 `MANUAL_COMPANIES` entries plus their `searchUrl` via `buildSearchUrl(c, 'data analyst')`, plus 49 coach picks | 0 rejected; 95 identical; 34 changed, every one of them a trailing slash added to a bare origin (`https://careers.oracle.com` → `.../`), which is the same request. No path, query or fragment altered anywhere — Oracle's `#en/...?keyword=` fragment and IBM's pre-encoded `%5B0%5D` both came back byte-identical. |
| `node --check` on all four scripts | syntax | clean |

Beyond the listed conditions, `safeUrl` was also confirmed to reject
`//evil.test/x` (scheme-relative), `' javascript:alert(1)'` (leading space),
`'java\nscript:alert(1)'` (embedded newline), `file:///etc/passwd`, and a
non-string object.

**Not covered by the above:**

- **Site `jobfinder-ui.js:1794`** sits inside `search()`, which needs live
  network fan-out, so its output was not rendered in the harness. The
  substitution is verified by inspection, and its data path is covered — every
  `MANUAL_COMPANIES` URL and `buildSearchUrl()` result passed the round-trip.
- **The click-through itself** — that a `javascript:` URL no longer executes in
  a real browser, and that `&amp;` in an `href` resolves back to `&`. Both are
  HTML parser behavior rather than anything this code controls, and both need a
  browser. The reproduction above is the manual check.
- **The service-worker bump** retiring a stale cache — needs a real deploy and
  a returning offline client.
