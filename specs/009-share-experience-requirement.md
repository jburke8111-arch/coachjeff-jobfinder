# 009 — One copy of experienceRequirement, in _lib/

- **Created:** 2026-12-14
- **Status:** implemented
- **Commit:** (filled in when it lands)
- **Follow-up:** (none)

---

## Layer 1 — Behavior

### Change

Move `experienceRequirement()` and the seven symbols it depends on into
`netlify/functions/_lib/experience.js`, the way `urlsafe.js` already holds the
shared URL-safety code. Import it in the three functions that call it. Delete
the fourth copy, in `greenhouse.js`, which nothing calls.

No behaviour changes. This is a move, and the test added alongside is what
proves it was one.

### Why

The same eight symbols are copy-pasted into four scraper files. Fix a bug in
one and three keep it. `checkjobs.js:19-30` carries a hand-written comment
asking the next person to keep the copies in sync; the comment has no way to
fail when they drift.

The repo already solved this exact problem once, for URL safety, in
`_lib/urlsafe.js` — `checkjobs.js:337` and `ats-detect.js:88` both say "one
copy lives in `_lib/urlsafe.js` so the two cannot drift". This applies that
answer to the second-largest duplication in the tree.

### Before

**The closure is eight symbols, not one function**, all in each of
`checkjobs.js`, `ashby.js`, `greenhouse.js` and `lever.js`:

| Symbol | Role |
|---|---|
| `SOFT_RX` | "preferred / a plus / nice-to-have" wording |
| `NON_REQ_CONTEXT_RX` | company-age boilerplate that must not set a requirement |
| `WORD_NUM` | spelled-out one…ten |
| `matchSentence()` | isolate the clause a match sits in |
| `isSoftened()` | `SOFT_RX` over that clause |
| `inNonReqContext()` | `NON_REQ_CONTEXT_RX` over that clause |
| `considerYears()` | fold one figure into the running max |
| `experienceRequirement()` | the entry point |

**All eight are identical in all four files.** Compared symbol by symbol with
comments and whitespace stripped; every one hashes the same across the four.
The merge is therefore behaviour-preserving by construction, not by inspection.

**Only three copies are live:**

| File | `experienceRequirement()` called | Note |
|---|---|---|
| `checkjobs.js` | `:509` | `const exp = (desc && trusted) ? experienceRequirement(desc) : null;` |
| `ashby.js` | `:282` | |
| `lever.js` | `:305` | |
| `greenhouse.js` | never | dead |

`greenhouse.js:513-520` explains the dead copy: *"greenhouse.js deliberately
leaves minYears undefined; checkjobs fills it in."* It sets
`minYears: undefined` at `:499` on purpose. Its `descriptionText()` at `:280`
is also uncalled, and its comment at `:274-279` is the only thing in the file
that mentions `matchSentence()` — in prose, not code.

**One live symbol escapes the closure.** `checkjobs.js:261` uses `SOFT_RX` in
the eligibility scan, outside `experienceRequirement`. The shared module must
export it.

**Module systems.** All four holders are ESM (`export default`).
`_lib/urlsafe.js` is CommonJS. `checkjobs.js:343` already does
`import { safeFetchUrl } from './_lib/urlsafe.js'`, and
`tests/eligibility.test.js` imports `checkjobs.js` through that path and
passes — so ESM importing a CommonJS `_lib` module is established here and
works under both Netlify's bundler and plain `node --test`.

### After

`netlify/functions/_lib/experience.js` holds the only copy.
`checkjobs.js`, `ashby.js` and `lever.js` import from it. `greenhouse.js`
carries none of it.

For any input, `experienceRequirement(text)` returns what it returns today.
That is the whole behavioural claim, and condition 1 is how it is checked.

### Non-goals

- **Not changing what `experienceRequirement` computes.** Not the 15-year cap
  at `considerYears`, not the sentence-boundary rule, not `SOFT_RX`. A move
  only.
- **Not merging the other duplications.** `SUBDEGREE_TITLE_RX` still has five
  copies (spec 007 non-goals), and `isSubDegreeRole` has its own in `phenom.js`
  and `mcloud.js`. Different lists, different risk, separate work.
- **Not converting any function to or from ESM.**
- **Not removing the sync comment at `checkjobs.js:19-30` wholesale** — it is
  rewritten to point at `_lib/`, because the reason the code is shared is worth
  keeping.
- **Not touching `greenhouse.js`'s live paths.** Only its dead region goes.

### Done when

1. For a shared table of description texts, `experienceRequirement()` from
   `_lib/experience.js` returns output identical to each of the four current
   copies. The table is built from the four copies' own captured output
   **before** the move, so this compares post-merge behaviour against
   pre-merge behaviour rather than against itself.
2. `require('netlify/functions/_lib/experience.js')` exposes
   `experienceRequirement`, `SOFT_RX`, `NON_REQ_CONTEXT_RX`, `WORD_NUM`,
   `matchSentence`, `isSoftened`, `inNonReqContext` and `considerYears`.
3. `import`ing `checkjobs.js`, `ashby.js` and `lever.js` each succeeds and each
   still exposes a default export; `checkjobs.js` still exposes
   `scanEligibility`.
4. `grep -c experienceRequirement netlify/functions/greenhouse.js` is 0, and
   `greenhouse.js` still parses and still exposes a default export.
5. No file under `netlify/functions/` except `_lib/experience.js` declares
   `function experienceRequirement`.
6. `tests/eligibility.test.js` still passes — it exercises
   `scanEligibility`, which shares `SOFT_RX` with the moved closure.
7. `npm test` exits 0 with `fail 0` and `todo 0`.

---

## Layer 2 — Implementation

### Touch points

| # | File | Change |
|---|---|---|
| 1 | `netlify/functions/_lib/experience.js` | **new.** The eight symbols, moved verbatim, plus `module.exports`. |
| 2 | `netlify/functions/checkjobs.js` | delete the eight; add an import; rewrite the sync comment at :19-30 |
| 3 | `netlify/functions/ashby.js` | delete the eight; add an import |
| 4 | `netlify/functions/lever.js` | delete the eight; add an import |
| 5 | `netlify/functions/greenhouse.js` | delete the eight **and** the dead `descriptionText()` and its comment; no import |
| 6 | `tests/experience-requirement.test.js` | **new.** The parity table and the export-shape assertions. |
| 7 | `tests/README.md` | mark item 4 done |

### Approach

**1 — the new module.** CommonJS, matching `_lib/urlsafe.js`, so a CommonJS
test can `require()` it and an ESM function can name-import it. Both directions
were prototyped against a stub before this spec was written, and both work
under plain node.

The eight symbols are **copied verbatim from `checkjobs.js`**, which holds the
most complete comments of the four. Their bodies are not retyped and not
reformatted: the parity test in condition 1 is what catches a slip, but the
cheapest way to pass it is not to introduce one.

Footer:

```js
module.exports = {
  experienceRequirement,
  SOFT_RX, NON_REQ_CONTEXT_RX, WORD_NUM,
  matchSentence, isSoftened, inNonReqContext, considerYears,
};
```

All eight are exported, not just the entry point: `checkjobs.js:261` needs
`SOFT_RX` directly, and exporting the helpers is what lets the test assert on
`matchSentence` and `considerYears` rather than only on the function that
wraps them.

**2-4 — the three live consumers.** Delete the eight declarations; add beside
the existing `_lib` import, or at the top of the former block:

```js
import { experienceRequirement, SOFT_RX } from './_lib/experience.js';
```

`ashby.js` and `lever.js` need only those two names. `checkjobs.js` needs the
same two — `SOFT_RX` for `:261` — and nothing else.

Rewrite `checkjobs.js:19-30`. It currently asks the reader to keep four copies
in sync by hand; it should instead say the copy lives in `_lib/experience.js`
and why, in the same shape as the `urlsafe.js` note at `:337`.

**5 — greenhouse.js.** Delete the eight, plus `descriptionText()` at `:280` and
the comment at `:274-279` that explains it. No import: nothing in the file
calls any of it. Keep `cleanText()` — it is live at `:393` and `:463`.

Leave the explanation at `:513-520` alone. It is the reason the deletion is
correct, and a later reader needs it.

**6 — the test.** Two parts.

*Parity.* Capture each of the four copies' output over a shared input table
**before** deleting anything, write it into the test as expected values, then
assert the shared module reproduces it. Build the table from the real
distinctions the code makes, drawn from its own comments:

- ranges — `"2-4 years"`, `"2 to 4 years"`, en-dash and em-dash forms → the low end
- single values — `"3+ years"`, `"minimum 3 years"`, `"at least 5 years"`
- spelled-out — `"at least three years"`
- softening — `"3 years required. Master's preferred."` must **not** soften the 3
- company-age noise — `"serving customers for 20 years"` → 0
- the 15-year cap — `"20+ years"` → 0
- empty, null, non-string

*Shape.* Conditions 2, 3 and 4: the module exports all eight, each consumer
still imports and still has a default export, and greenhouse no longer mentions
the symbol. The consumer checks are what catch a broken import path, which is
the one way this change can take a live function offline.

### Side effects

- **Four Netlify functions redeploy.** All four change.
- **No behavioural change to any endpoint.** Same inputs, same
  `{ minYears, preferred }`, same gating downstream.
- **`greenhouse.js` gets smaller** by roughly 60 lines of dead code.
- **No stored data, no cached responses, no client file is touched.**
  `jobfinder-*.js` do not use any of these symbols.
- **A new import edge at bundle time.** Netlify already bundles
  `_lib/urlsafe.js` into two functions this way, so the mechanism is proven in
  this repo.

### Risks

**A wrong import path takes a live function offline silently.** The real
danger, and the same one spec 007 named. Every source fails soft (`return []`,
a documented invariant), so a function that fails to load shows a shorter list
and no error. Mitigation: condition 3 imports all three consumers in the test
suite, so a broken path fails `npm test` rather than production.

**Deleting from `greenhouse.js` could remove something live.** Mitigated by
grep — `experienceRequirement` and `descriptionText` each appear exactly once
in the file, at their own declarations — and by condition 4, which re-checks
after the edit. `cleanText()` is live and stays.

**A transcription slip during the move.** The symbols are moved, not retyped,
and condition 1 compares against output captured from the pre-merge copies. The
one way to defeat that check is to build the expected table from the new module
instead of the old copies, which would make it assert nothing. Capture first,
delete second.

**`SOFT_RX` is now shared with the eligibility scan.** It always was, inside
`checkjobs.js`; the difference is that tuning it for one now visibly affects
the other. That visibility is the point, but it means a future `SOFT_RX` change
needs `tests/eligibility.test.js` consulted as well — condition 6.
