# 006 — Close the open proxy in ats-detect and refuse private-address fetches

- **Created:** 2026-11-30
- **Status:** implemented
- **Commit:** (filled in when it lands)
- **Amended:** 2026-11-30 — the "no shared module" non-goal below was reversed
  before this spec was committed. See *Amendment 1*.

---

## Layer 1 — Behavior

### Change

`ats-detect` stops answering requests that do not carry a fixed token and do
not come from this site. Both `ats-detect` and `checkjobs` refuse URLs that are
not `http(s)` and refuse hosts that are literally a private or loopback
address.

### Why

[`netlify/functions/ats-detect.js:34-47`](../netlify/functions/ats-detect.js#L34)
fetches any URL from `?url=` with no gate of any kind. The cost that is real
today is not data theft — the function returns only a company key, a matched
substring and a link — it is that anyone who finds the endpoint gets a free
HTTP client billed to this Netlify account, with requests that appear to come
from this site. Automated scanners are what find endpoints like this, and they
find them by fuzzing common parameter names.

[`netlify/functions/checkjobs.js:283`](../netlify/functions/checkjobs.js#L283)
has the same fetch-anything shape on a URL taken from the POST body. It is
called by the public search page, so it cannot be gated; it gets the URL
checks only.

**Two things this spec deliberately does not treat as serious**, having been
talked out of them:

- *Redirects to a private address.* A tell only matches if the fetched text
  contains an ATS domain such as `oraclecloud.com`. Nothing served by a
  metadata or intranet address contains one, so the function returns
  `{key:null}` and the reply carries nothing back. Hop-by-hop checking buys
  almost nothing for its complexity.
- *DNS resolution of hostnames to private addresses.* Same reasoning, plus it
  adds a lookup to every call and a silent failure mode on the `checkjobs`
  path, which runs up to 60 fetches per request.

The honest limit of this change is stated under Risks: the token lives in a
public repo and is a bot deterrent, not a lock.

### Before

**`ats-detect`** — no authentication; reachable by anyone at
`/.netlify/functions/ats-detect`.

- [`:34-37`](../netlify/functions/ats-detect.js#L34) — reads `qs.url`, rejects
  only the empty string. The scheme test is
  `if(!/^https?:\/\//i.test(url)) url = 'https://' + url`, so a non-`http`
  scheme is **rewritten rather than refused**: `file:///etc/passwd` becomes the
  nonsense `https://file:///etc/passwd`. It fails at `fetch` by accident, not
  by design.
- [`:39-47`](../netlify/functions/ats-detect.js#L39) — `fetch` with
  `redirect:'follow'`.
- [`:53`](../netlify/functions/ats-detect.js#L53) — `await resp.text()`, no
  size limit.
- [`:82-88`](../netlify/functions/ats-detect.js#L82) — `json()` stamps
  `Cache-Control: public, max-age=600` on **every** response, including the
  400.
- [`ats-tools.html:409`](../ats-tools.html#L409) — the only caller, sends no
  token.

**`checkjobs`**

- [`:221`](../netlify/functions/checkjobs.js#L221) — `const url = job.url || ''`
  from the request body.
- [`:283-287`](../netlify/functions/checkjobs.js#L283) — the fallback branch:
  `fetch(url)`, then `await r.text()`.
- The Greenhouse, Lever and Workday branches at
  [`:226`](../netlify/functions/checkjobs.js#L226),
  [`:238`](../netlify/functions/checkjobs.js#L238) and
  [`:260`](../netlify/functions/checkjobs.js#L260) build URLs from hardcoded
  hostnames and are not attacker-controlled.

### After

**`ats-detect`** answers only when both hold:

- `?k=` equals the constant `PROBE_TOKEN` in the file.
- The `Referer` header's origin is this site: exact host
  `coachjeff-jobfinder.netlify.app`, or a host ending
  `--coachjeff-jobfinder.netlify.app` (Netlify deploy previews and branch
  deploys), or `localhost` / `127.0.0.1` on any port (`netlify dev`).

Either failing gives `403 {key:null, error:'forbidden'}` with
`Cache-Control: no-store`. Both failures return the same body — the response
does not say which check failed.

Then:

- A URL whose scheme is anything but `http`/`https` gives
  `400 {key:null, error:'bad url'}`, no rewriting. A bare host such as
  `careers.dell.com` still gets `https://` prepended, since that is how the
  tool is typed into.
- A URL whose host is a private, loopback, link-local or unspecified address
  literal gives the same `400`, and no fetch is issued.
- The response body is read up to 1 MB and truncated there.
- Success responses keep `public, max-age=600`. All rejections get `no-store`.
- `FINGERPRINTS`, `findSampleUrl` and the returned shape are untouched.

**`checkjobs`** — the fallback fetch at `:283` is preceded by the same two URL
checks. A refused URL yields `{text:'', trusted:false}`, which is already the
function's failure value, so the fail-soft invariant holds and one bad job URL
still cannot abort a search. No body cap, no redirect change, no DNS lookup:
**description scanning behaves exactly as it does today for every real job
URL.** The three API branches are untouched, as is `trusted` semantics.

**`ats-tools.html`** — the probe call appends `&k=<token>`. A `403` shows
"probe refused — token or referer mismatch". Nothing to paste, no prompt; from
the operator's side Probe works as before. Detect (the browser-side URL match)
is unaffected.

### Non-goals

- **No rate limiting.** Netlify Functions are per-invocation; an in-process
  counter resets constantly and would look like a limit without being one.
- **No hostname allowlist on `checkjobs`.** The fallback scrape must work
  against whatever host a job URL points at; an allowlist would silently stop
  description scanning for unlisted sources.
- ~~**No shared module for the URL checks.**~~ **Reversed — see Amendment 1.**
  The checks live in one file, `netlify/functions/_lib/urlsafe.js`, used by
  both functions.
- **No redirect or DNS checking**, for the reasons in Why.
- **`netlify.toml`, CORS normalization, and the `checkjobs` 405 guard** are
  separate pieces of work.
- **No change to what `ats-detect` detects.**

### Done when

`isPrivateHost` and `normalizeProbeUrl` are small pure functions exported from
`netlify/functions/_lib/urlsafe.js`. ~~Conditions 1-11 are asserted against
both copies~~ — after Amendment 1 there is only one copy, so each condition is
asserted once.

1. `isPrivateHost('127.0.0.1') → true`
2. `isPrivateHost('localhost') → true`, `isPrivateHost('::1') → true`
3. `isPrivateHost('169.254.169.254') → true`
4. `isPrivateHost('10.0.0.5') → true`, `isPrivateHost('192.168.1.1') → true`
5. `isPrivateHost('172.16.0.1') → true`, `isPrivateHost('172.31.255.1') → true`,
   `isPrivateHost('172.32.0.1') → false`
6. `isPrivateHost('0.0.0.0') → true`
7. `isPrivateHost('careers.dell.com') → false`,
   `isPrivateHost('93.184.216.34') → false`
8. `normalizeProbeUrl('careers.dell.com') → 'https://careers.dell.com'`
9. `normalizeProbeUrl('file:///etc/passwd') → null`,
   `normalizeProbeUrl('javascript:alert(1)') → null`,
   `normalizeProbeUrl('gopher://x/') → null`
10. `normalizeProbeUrl('http://example.com/x') → 'http://example.com/x'`
11. `normalizeProbeUrl('') → null`, `normalizeProbeUrl(null) → null`
12. `isOwnReferer('https://coachjeff-jobfinder.netlify.app/ats-tools.html') → true`
13. `isOwnReferer('https://deploy-preview-7--coachjeff-jobfinder.netlify.app/x') → true`
14. `isOwnReferer('http://localhost:8888/ats-tools.html') → true`
15. `isOwnReferer('https://evil.com/x') → false`,
    `isOwnReferer('https://coachjeff-jobfinder.netlify.app.evil.com/x') → false`,
    `isOwnReferer('') → false`, `isOwnReferer(undefined) → false`

Against the handler:

16. `handler({queryStringParameters:{url:'https://example.com'}, headers:{}})`
    → `statusCode: 403`, `{key:null, error:'forbidden'}`, and the header
    `Cache-Control: no-store`.
17. Correct `k` but a foreign `referer` → `403`, same body.
18. Correct `k` and own `referer`, with a stubbed `fetch` returning a body
    containing `myworkdayjobs.com` → `200 {key:'workday', ...}` and
    `Cache-Control: public, max-age=600`.
19. Correct `k` and own `referer`, `url:'http://127.0.0.1:8080/x'` → `400`, and
    the stubbed `fetch` is never called.
20. In `checkjobs.js`, `fetchDescription({url:'http://169.254.169.254/x', ats:'other'})`
    → `{text:'', trusted:false}`, with no fetch issued.
21. In `checkjobs.js`, `fetchDescription({ats:'gh', board:'acme', id:'1', url:'https://boards.greenhouse.io/acme/jobs/1'})`
    with a stubbed `fetch` → unchanged, `trusted:true`.

**No test suite covers `netlify/functions/*` yet** — `test/harness.js` loads
the browser scripts only — so these are checked by hand in this change and
become tests when that coverage lands.

Conditions 1-15 call a small function with a string and compare the answer, so
they convert directly.

Conditions 16-21 need a **stub**: a fake `fetch` that returns a canned page
instead of going out to the network. Two reasons. The test can hand the code
exactly the HTML it wants to check against, and it can assert that *no request
went out at all* for a refused URL — which is the actual point of 19 and 20,
since a blocked URL and a failed one look identical from the outside.

Not expressible as `f(input) → output`:

- *A real careers URL is still detected end to end.* Checked by hand through
  `netlify dev` against two live careers pages.
- *The probe still works from the deployed page.* Checked by hand after deploy.

**Fixture location:** the repo keeps no test data for functions. This spec
proposes `test/fixtures/` for saved upstream responses once that coverage
exists. None are needed here; every condition takes a literal input.

---

## Amendment 1 — the URL checks are shared, not duplicated

**Date:** 2026-11-30, before this spec was committed.

**What this spec originally said.** A non-goal ruled out a shared module:
`ats-detect.js` is an old-style CommonJS function and `checkjobs.js` is a
new-style ESM one, so sharing was assumed to mean fighting module interop for
twelve lines of logic. The two copies were to be kept honest by asserting the
same condition table against each, and "the two copies drift" was accepted as
a standing silent risk.

**Why that was wrong.** The premise was never tested, and it is false. A
CommonJS helper is loadable by **both** styles — the old-style functions
`require` it, the new-style ones `import` it. Verified empirically with one
throwaway function of each style loading one shared helper under `netlify dev`:
both returned the helper's result. Also verified that a file in
`netlify/functions/_lib/` is not published as an endpoint (404 for both
`/.netlify/functions/_lib/urlsafe` and `/_lib/urlsafe.js`).

**What changed.** `isPrivateHost` and `normalizeProbeUrl` now exist once, in
`netlify/functions/_lib/urlsafe.js`, together with a new `safeFetchUrl()` that
runs both checks and returns the normalized URL or `null` — which is all either
caller actually wanted.

**Why amend rather than write spec 007.** Nothing here had been committed, so
there was no record to falsify. What changed is a non-goal whose stated
justification turned out to be factually wrong; leaving it in place would have
left the repo carrying a false claim as a design decision. The security
behavior this spec describes is unchanged — every "Done when" condition still
holds, re-verified after the refactor.

**What this retires.** The drift risk is now structurally impossible rather
than watched: there is one copy, so there is nothing to diverge. The "two
copies of `isPrivateHost` drift" row in Risks is struck through accordingly,
and conditions 1-11 need only be asserted once.

**What it does not decide.** Unifying the two function styles repo-wide (8 old,
6 new) is a separate question and is deliberately left alone. Those files are
live job sources that fail soft by design, so a botched rewrite returns an
empty list and is indistinguishable from a quiet day. That work belongs after
per-source contract tests exist, not before.

---

## Layer 2 — Implementation

### Touch points

**New: `netlify/functions/_lib/urlsafe.js`** (CommonJS — the form both function
styles can load). Exports `isPrivateHost`, `normalizeProbeUrl`, `safeFetchUrl`
and `PRIVATE_IPV4_RX`. Shared code, not an endpoint: Netlify does not publish
files under `_lib/`. Added by Amendment 1.

**`netlify/functions/ats-detect.js`**

1. Add `const PROBE_TOKEN = '15ab39b33525fb49';` below `FINGERPRINTS`, with a
   comment saying plainly what it is and is not: a bot deterrent, visible in a
   public repo, rotate by editing both files. The same comment records what was
   deliberately skipped — no rate limiting, no redirect or DNS checking — and
   points at this spec, so the next reader of that file does not re-open it.
2. Add `isOwnReferer(ref)` and a case-insensitive `headerLookup(headers, name)`.
   `require` the URL checks from `_lib/urlsafe.js` rather than defining them
   here (Amendment 1).
3. At the top of `exports.handler`, before reading `url`: check
   `qs.k === PROBE_TOKEN` and
   `isOwnReferer(headerLookup(event.headers,'referer'))`. Either false →
   `json(403, {key:null, error:'forbidden'}, 'no-store')`. Use the
   case-insensitive lookup rather than trusting that Netlify lowercases keys.
4. Replace lines 36-37 with `safeFetchUrl(qs.url)`; `null` →
   `json(400, {key:null, error:'bad url'}, 'no-store')`. One call covers both a
   refused scheme and a private address, since both get the same answer.
5. Give `json()` an optional third parameter `cache`, defaulting to
   `'public, max-age=600'`, so the success path is byte-identical to today.
6. Cap the body read at line 53 with a `readCapped()` helper.

   *As built:* a streaming reader is the live path and cancels the stream once
   the cap is hit, so the download really does stop early; a
   `(await resp.text()).slice(0, max)` fallback triggers only when `resp.body`
   has no `getReader`. Both branches were verified, the streaming one against a
   3-chunk `ReadableStream` whose fingerprint sits past 1 MB.

**`netlify/functions/checkjobs.js`** (v2, ESM)

7. `import { safeFetchUrl } from './_lib/urlsafe.js'` (Amendment 1 — this
   replaces the second copy of the helpers the spec originally called for).
8. In `fetchDescription`, immediately before the fallback fetch at
   [`:283`](../netlify/functions/checkjobs.js#L283):
   `const safe = safeFetchUrl(url);` and
   `if(!safe) return {text:'', trusted:false};` Fetch `safe`, not `url`. Leave
   `withTimeout(…, 7000)` and `await r.text()` as they are. The Greenhouse,
   Lever and Workday branches are untouched.

**`ats-tools.html`**

9. At [`:409`](../ats-tools.html#L409), append `'&k=' + PROBE_TOKEN` to the
   probe URL, with the token in one `const` near the call so rotation is a
   two-file, two-line edit.
10. After the fetch, `if(r.status === 403)` show "probe refused — token or
    referer mismatch" and return before parsing JSON.

**Amended during implementation —** `showVerdict()` at
[`ats-tools.html:337`](../ats-tools.html#L337) gains an `opts.error` branch.
Touch point 10 assumed a message could just be shown, but `showVerdict` had no
path for one: called with `null` it renders "No known ATS detected", which on a
403 is a lie — the probe never ran. The new branch renders "Probe unavailable"
plus the reason, clears the coordinates panel and disables the tester. It is
additive; every existing call is unaffected.

### Side effects

- **Nothing changes for the operator.** No prompt, no paste; Probe works as
  before, including from a phone.
- **`checkjobs` description coverage is unchanged** for public job URLs. The
  only URLs that now yield no description are private-address literals and
  non-`http(s)` schemes, neither of which appears in real job data. No body
  cap, so no truncation.
- **Deploy previews keep working** because of the `--…netlify.app` suffix rule.
  A custom domain added later would need adding to `isOwnReferer`, or the probe
  silently 403s on it.
- **`Referrer-Policy`.** Whenever security response headers are added to this
  site, if `Referrer-Policy` lands as `no-referrer` the browser stops sending
  `Referer` and **the operator's own Probe button starts returning 403.**
  `strict-origin-when-cross-origin` (the browser default) and `same-origin`
  both work. The `isOwnReferer` helper carries a comment saying so, since that
  is the file someone will be looking at when it breaks.
- **Caching.** Success keeps `max-age=600`; 403 and 400 become `no-store`,
  which is new. The existing 400 was being cached for ten minutes.
- **No stored-data change.** `jobfinder-storage.js` and localStorage are
  untouched.
- **A new shared directory.** `netlify/functions/_lib/` is now the place for
  code shared between functions. Anything added there must stay loadable by
  both module styles, which in practice means CommonJS.

### Risks

| Risk | How it shows | Detection |
| --- | --- | --- |
| **The token is public.** It is committed to a public repo and sent in a URL, so anyone who reads the source can use the endpoint, with a forged `Referer` if needed. | Netlify invocations stay elevated after this ships. | The usage graph. This is the accepted limit of the chosen approach; the answer if it happens is a later spec — move the probe client-side and delete the function. Nothing here would need undoing. |
| **`Referrer-Policy` set to `no-referrer` later** breaks the operator's own probe. | Probe 403s on every URL, immediately after an unrelated headers change. | Loud but easy to misattribute. Mitigated by the comment on `isOwnReferer`, which is part of this change. |
| ~~**The two copies of `isPrivateHost` drift.**~~ | — | **Retired by Amendment 1.** There is one copy, in `_lib/urlsafe.js`, so there is nothing to drift. |
| **Streaming body cap unsupported in the runtime.** | `ats-detect` 500s on every call. | Loud, caught by `netlify dev`. The `slice` fallback is documented in touch point 6. |
| **Header casing.** If `event.headers` is not lowercased by some runtime or local proxy and the lookup is case-sensitive, every probe 403s. | Loud and immediate. | A case-insensitive lookup is specified; conditions 16-18 exercise it. |
| **Over-refusing a real careers host.** | A 400 on a URL the operator knows is fine. | Loud, single-user tool. The refused ranges are all reserved and non-routable, so a false positive means an unusual network, not an unusual company. |
| **`_lib/` gets routed or bundled differently** by a future Netlify change. | An unexpected endpoint exists, or both functions 500 on load. | Loud. Verified today: the helper loads from both styles, and `/_lib/urlsafe` 404s. Worth re-checking after a Netlify CLI major upgrade. |
