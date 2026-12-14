# 007 — Fix three false gates in the title taxonomy

- **Created:** 2026-12-14
- **Status:** implemented
- **Commit:** (filled in when it lands)
- **Follow-up:** (none)

---

## Layer 1 — Behavior

### Change

Fix three defects in the title-matching regexes that decide which jobs a new
grad is shown:

1. Remove the bare clinical abbreviations `\bapp\b`, `\bnp\b` and `\bcns\b`
   from `ADVANCED_CRED_RX`, and `\bNP\b` from `oracle.js`'s own
   `EXPERIENCED_NURSE_RX`. They match ordinary English words, so software jobs
   are hidden as advanced-practice clinical roles.
2. Apply the existing staff-nurse exemption inside `experiencedPenalty()`, so
   it agrees with `isSeniorTitle()`.
3. Fix the `housekeep` stem, which is defeated by its own trailing `\b`, in all
   four copies of `SUBDEGREE_TITLE_RX` that carry the bug.

### Why

All three were found by reading the regexes while writing
`tests/title-taxonomy.test.js`, not by a failing test, and all three are
silent: the results list still renders, it is simply missing jobs or holding
jobs a new grad cannot get. Each is carried in that file as a `todo` test
asserting the intended behaviour.

Defects 1 and 3 are user-visible today. Defect 2 is dormant — see its **Before**
row — and is fixed as a latent trap, not a live bug.

### Before

All rows observed by running the real functions through `tests/harness.js`.

**Defect 1 — `ADVANCED_CRED_RX`, `jobfinder-data.js:273`**

The regex encodes "advanced practice provider" as `\bapp\b`, "nurse
practitioner" as `\bnp\b`, "clinical nurse specialist" as `\bcns\b`. Each
spelled-out phrase is *also* already in the same regex, so the abbreviations
add nothing those phrases do not already catch — while matching ordinary
English:

| Title | `isSeniorTitle()` today | Effect |
|---|---|---|
| `Mobile App Developer` | `true` | hidden |
| `App Developer` | `true` | hidden |
| `iOS App Engineer` | `true` | hidden |
| `Web App Intern` | `true` | hidden |
| `NP Analyst` | `true` | hidden |
| `CNS Engineer` | `true` | hidden |
| `Application Developer` | `false` | correct — no `\b` after "App" |

`isSeniorTitle()` reads the regex at `jobfinder-data.js:332`. A `true` hides
the job at `jobfinder-ui.js:940` and `jobfinder-ui.js:1356` unless "Show
experienced jobs" is ticked, and labels it `Experienced role` in the CSV at
`jobfinder-export.js:35`.

The same token class appears independently in `oracle.js:131`:

```js
const EXPERIENCED_NURSE_RX = /\b(charge nurse|...|nurse practitioner|\bNP\b|\bCRNA\b)\b/i;
```

Used at `oracle.js:137`, where a match returns `false` from `isEarlyCareer()`.
Observed: `NP Analyst` → `true`, `NP Engineer` → `true`, `New Product Analyst`
→ `false`. `nurse practitioner` is already spelled out in the same regex.

**Defect 2 — staff-nurse exemption, `jobfinder-data.js:336`**

`isSeniorTitle()` exempts staff nurses at `jobfinder-data.js:324`, because
`SENIOR_RX` matches the bare word `staff` and a staff nurse is a floor RN.
`experiencedPenalty()` has its own independent `/staff/` branch at
`jobfinder-data.js:339` with no such exemption:

| Title | `isSeniorTitle()` | `experiencedPenalty()` |
|---|---|---|
| `Staff Nurse` | `false` | `70` |
| `Staff RN` | `false` | `70` |
| `Staff Nurse II` | `true` | `70` (correct) |

**This is dormant.** The sole caller is `jobfinder-ui.js:224`:

```js
if(isSeniorTitle(title)) s -= experiencedPenalty(title);
```

The guard is false for `Staff Nurse`, so the 70 is never subtracted and no
user sees a wrong score today. The defect is that the two functions disagree
about the same title: any future caller that uses `experiencedPenalty()`
without the `isSeniorTitle()` guard silently buries every staff-nurse role.

**Defect 3 — `housekeep` stem**

Each copy ends its alternation `\b(...|housekeep)\b`. The token is written as a
stem, but the trailing boundary means only the bare word `housekeep` matches:

| Title | matches | |
|---|---|---|
| `Housekeeping` | `false` | the real title |
| `Housekeeper` | `false` | the real title |
| `Housekeeping Aide` | `false` | the real title |
| `housekeep` | `true` | not a job title |
| `Environmental Services` | `true` | neighbouring token, written in full, works |

Present and broken in four copies:

| File | Line | Constant |
|---|---|---|
| `jobfinder-data.js` | 282 | `SUBDEGREE_TITLE_RX` |
| `netlify/functions/phenom.js` | 71 | `SUBDEGREE_TITLE` |
| `netlify/functions/mcloud.js` | 43 | `SUBDEGREE_TITLE` |
| `netlify/functions/workday.js` | 164 | `SUBDEGREE_TITLE_RX` |

`netlify/functions/oracle.js:108` builds the same list with
`[...].join("|")` and no wrapping `\b`, so its `housekeep` stem already works.
It is correct and is not touched.

### After

| Title | `isSeniorTitle()` | was |
|---|---|---|
| `Mobile App Developer` | `false` | `true` |
| `App Developer` | `false` | `true` |
| `iOS App Engineer` | `false` | `true` |
| `Web App Intern` | `false` | `true` |
| `NP Analyst` | `false` | `true` |
| `CNS Engineer` | `false` | `true` |
| `Nurse Practitioner` | `true` | unchanged |
| `Clinical Nurse Specialist` | `true` | unchanged |
| `APRN` / `CRNA` / `Physician Assistant` | `true` | unchanged |

`experiencedPenalty('Staff Nurse')` and `experiencedPenalty('Staff RN')`
return `0`. `experiencedPenalty('Staff Nurse II')` stays `70`.
`experiencedPenalty('Staff Engineer')` stays `70` — the exemption is nurse-only.

`isSubDegreeRole()` returns `true` for `Housekeeping`, `Housekeeper` and
`Housekeeping Aide`, in the client and in `phenom`, `mcloud` and `workday`.

The three `todo` tests in `tests/title-taxonomy.test.js` pass and lose their
`todo` marker.

### Non-goals

- **Not merging the five `SUBDEGREE_TITLE_RX` copies into
  `netlify/functions/_lib/`.** Same debt as `experienceRequirement`; already on
  the backlog. Merging it here would bury a four-line bug fix inside a
  cross-file refactor.
- **Not auditing the remaining abbreviation tokens.** `\baprn\b`, `\bcrna\b`,
  `\bcnm\b`, `\brnfa\b`, `\bcma\b`, `\bpct\b`, `\bhha\b`, `\bevs\b`, `\bmlt\b`,
  `\bcota\b`, `\bpta\b` are left alone. Only the three confirmed to collide
  with English are removed.
- **Not auditing the rest of the alternation lists for the same trailing-`\b`
  stem shape.** Only `housekeep` is confirmed broken and fixed. A full audit is
  worth doing and is noted as follow-up, not done here.
- **Not changing how the gates are wired.** `jobfinder-ui.js:224`, `:940` and
  `:1356` keep their current structure; only what the regexes match changes.
- **Not reconciling the scrapers' divergent taxonomies.** `phenom.js:75` and
  `mcloud.js` have their own `SENIOR_TITLE` with a bare `staff` and no
  staff-nurse exemption at all. That is a different defect with a different
  blast radius.

### Done when

Each condition is a `todo` test in `tests/title-taxonomy.test.js` today; the
work is done when it passes with the marker removed.

1. `isSeniorTitle('Mobile App Developer') === false`, and likewise for
   `'App Developer'`, `'iOS App Engineer'`, `'Web App Intern'`, `'NP Analyst'`,
   `'CNS Engineer'`.
2. `isSeniorTitle('Nurse Practitioner') === true`, and likewise for `'APRN'`,
   `'CRNA'`, `'Physician Assistant'`, `'Nurse Anesthetist'`,
   `'Clinical Nurse Specialist'`, `'RN First Assistant'` — unchanged.
3. `isSeniorTitle('Registered Nurse') === false` and
   `isSeniorTitle('Nurse') === false` — unchanged.
4. `experiencedPenalty('Staff Nurse') === 0` and
   `experiencedPenalty('Staff RN') === 0`.
5. `experiencedPenalty('Staff Nurse II') === 70` and
   `experiencedPenalty('Staff Engineer') === 70` — unchanged.
6. `isSubDegreeRole({title:'Housekeeping'}) === true`, and likewise for
   `'Housekeeper'` and `'Housekeeping Aide'`.
7. `isSubDegreeRole({title:'Environmental Services'}) === true` — unchanged.
8. For `phenom.js`, `mcloud.js` and `workday.js`, that file's sub-degree title
   regex matches `'Housekeeping'`, `'Housekeeper'` and `'Housekeeping Aide'`.
   **Phrased against the regex, not the function**, because those files export
   only `exports.handler` and their helpers are unreachable from a test — see
   `tests/README.md`. A test asserting this must either read the constant out
   of the file's source text or the file must export it; deciding which is a
   Layer 2 question.
9. `npm test` exits 0 with `fail 0` and `todo 0`.

---

## Layer 2 — Implementation

### Touch points

| # | File | Symbol / line | Change |
|---|---|---|---|
| 1 | `jobfinder-data.js` | `ADVANCED_CRED_RX` :273 | drop `\bapp\b`, `\bnp\b`, `\bcns\b` |
| 2 | `netlify/functions/oracle.js` | `EXPERIENCED_NURSE_RX` :131 | drop `\bNP\b` |
| 3 | `jobfinder-data.js` | `experiencedPenalty()` :336 | apply the staff-nurse exemption |
| 4 | `jobfinder-data.js` | `SUBDEGREE_TITLE_RX` :282 | `housekeep` → `housekeep(ing\|ers?)?` |
| 5 | `netlify/functions/phenom.js` | `SUBDEGREE_TITLE` :71 | same stem fix |
| 6 | `netlify/functions/mcloud.js` | `SUBDEGREE_TITLE` :43 | same stem fix |
| 7 | `netlify/functions/workday.js` | `SUBDEGREE_TITLE_RX` :164 | same stem fix |
| 8 | `netlify/functions/phenom.js` | end of file | `exports.SUBDEGREE_TITLE = SUBDEGREE_TITLE;` |
| 9 | `netlify/functions/mcloud.js` | end of file | `exports.SUBDEGREE_TITLE = SUBDEGREE_TITLE;` |
| 10 | `netlify/functions/workday.js` | end of file | `exports.SUBDEGREE_TITLE_RX = SUBDEGREE_TITLE_RX;` |
| 11 | `jobfinder-data.js` | `isSeniorTitle()` :322-325 | hoist the exemption to a named constant |
| 12 | `tests/title-taxonomy.test.js` | three `todo` tests | drop the markers, move into the suites |
| 13 | `tests/title-taxonomy.test.js` | new suite | scraper regex parity for `housekeep` |

### Approach

**1 — `ADVANCED_CRED_RX` (`jobfinder-data.js:273`).** Delete the three
alternatives `\bapp\b|`, `\bnp\b|` and `\bcns\b|`. Nothing else in the
alternation changes. Every credential they stood for is already spelled out in
the same regex (`advanced practice provider`, `nurse practitioner`,
`clinical nurse specialist`), so no clinical title stops matching. Extend the
comment above it, which currently explains what each abbreviation means, to
record why the three bare ones were removed — otherwise the next person adds
them back.

**2 — `oracle.js:131`.** Delete `\bNP\b|`. `nurse practitioner` is already in
the same alternation. `\bCRNA\b` stays: it collides with no English word.

**3 — `experiencedPenalty()` (`jobfinder-data.js:336`).** Its second branch is

```js
if(/\b(senior|sr\.?|staff|principal|lead|manager|architect|supervisor)\b/i.test(t) && !MANAGER_EXEMPT_RX.test(t)) return 70;
```

Add the staff-nurse exemption as a second negative condition, mirroring how
`MANAGER_EXEMPT_RX` is already applied in the same branch. Do **not** restructure
the function to call `isSeniorTitle()` — the two read overlapping but different
word sets, and routing one through the other changes the penalty for titles no
condition in this spec names.

**11 — hoist the exemption.** The staff-nurse test is currently two inline
regex literals inside `isSeniorTitle()` (`jobfinder-data.js:324`). Change 3
needs the same test in a second function, and a copy-pasted regex pair is how
this class of bug got here. Lift it to a named helper beside the other
constants:

```js
// "Staff Nurse" is a floor/bedside RN title; the word "staff" here means the
// opposite of senior. Shared by isSeniorTitle() and experiencedPenalty() —
// they disagreed about these titles until spec 007.
const STAFF_NURSE_RX = /\bstaff (nurse|rn)\b/i;
const STAFF_NURSE_NOT_EXEMPT_RX = /\b(ii|iii|iv|senior|sr\.?|lead|charge|manager|director|supervisor)\b/i;
function isStaffNurseTitle(t){
  return STAFF_NURSE_RX.test(t) && !STAFF_NURSE_NOT_EXEMPT_RX.test(t);
}
```

Both call sites then read `isStaffNurseTitle(t)`. The regex bodies are moved
verbatim from `jobfinder-data.js:324`, not retyped — `isSeniorTitle()`'s
behaviour must not shift, and conditions 2, 3 and 5 pin that.

**4-7 — the `housekeep` stem.** Replace the token `housekeep` with
`housekeep(ing|ers?)?` in each of the four regexes. This keeps the trailing `\b`
and the shape of every neighbouring token, and matches exactly the three real
titles. Rejected alternative: dropping the trailing `\b` from the whole
alternation, which would make every other token in a ~70-entry list a prefix
match — `cna` would match `cnac`, `orderly` would match `orderlys`. The blast
radius of the one-token fix is one token.

`oracle.js:108` is not touched: it has no wrapping `\b`, so its bare
`housekeep` stem already matches. Leaving the five copies textually different
is accepted here; merging them is a stated non-goal.

**8-10 — scraper exports.** Append to each file, after the existing
`exports.handler`:

```js
/* Exported for tests/title-taxonomy.test.js (spec 007). Property assignment
   on `exports`, never `module.exports = {...}` — that replaces the object
   `exports.handler` was set on and the function goes dead with no error. */
exports.SUBDEGREE_TITLE_RX = SUBDEGREE_TITLE_RX;
```

Using each file's own constant name: `SUBDEGREE_TITLE` in `phenom.js:71` and
`mcloud.js:43`, `SUBDEGREE_TITLE_RX` in `workday.js:164`. (Amended during
implementation: the table first recorded `mcloud.js` as `_RX`; it is not.) All three are
CommonJS with `exports.handler` set (`phenom.js:243`, `mcloud.js:222`,
`workday.js:47`), and all three were confirmed to `require()` cleanly with no
top-level side effects, returning `{ handler }`. Netlify v1 dispatches on
`exports.handler` and ignores other properties.

**12-13 — tests.** Remove `{ todo: true }` from the three tests at
`tests/title-taxonomy.test.js:289`, `:303` and `:311` and move each into the
suite for the function it covers, so a regression reads as a named failure
rather than a loose top-level test. Each keeps its comment explaining the bug —
that is what stops the regex being "simplified" back.

Add one suite covering condition 8:

```js
const scrapers = [
  ['phenom',  require('../netlify/functions/phenom.js'),  'SUBDEGREE_TITLE'],
  ['mcloud',  require('../netlify/functions/mcloud.js'),  'SUBDEGREE_TITLE'],
  ['workday', require('../netlify/functions/workday.js'), 'SUBDEGREE_TITLE_RX'],
];
```

For each: assert the export exists and is a `RegExp` (so a rename or a
clobbered `module.exports` fails loudly rather than skipping), then run the
three housekeeping titles through it. Also assert each module still exposes a
callable `handler` — that is the one assertion that catches the
`module.exports` clobber this spec warns about, and it costs one line.

### Side effects

- **Jobs appear that were hidden before.** Any posting whose title contains
  `App`, `NP` or `CNS` as a word now reaches the early-career list. That is the
  fix, and it means result counts rise for affected searches.
- **Housekeeping jobs disappear from four sources.** They were visible, wrongly.
  Counts fall for searches that were surfacing them.
- **CSV export labels change.** `jobfinder-export.js:35` reads `isSeniorTitle()`,
  so `Mobile App Developer` stops being labelled `Experienced role`. No column
  or header changes.
- **No stored data changes.** Nothing here touches `localStorage`,
  `jobfinder-storage.js`, or any persisted shape. A saved job keeps its record;
  only how a *result* is classified at render time changes.
- **No cached upstream responses are invalidated.** The scraper changes are to
  filtering applied after a response is parsed, not to any request.
- **Three Netlify functions are redeployed.** `phenom`, `mcloud` and `workday`
  change, so they ship on the next deploy. `oracle` too.
- **`"Show experienced jobs"` is unaffected.** It still reveals everything
  `isSeniorTitle()` gates; the set is smaller by six title shapes.

### Risks

**A clobbered `module.exports` takes a live source offline silently.** The
single most dangerous change here. `exports.handler` is already assigned in all
three files; `module.exports = {...}` after it discards the handler. Netlify
returns a 500 or a missing-handler error, and because every source fails soft
(`return []`, documented as an invariant), **the site shows a shorter list and
no error at all.** Mitigation: property assignment only, plus the `handler`
assertion in change 13, which fails in `npm test` before a deploy.

**Dropping `\bnp\b` lets genuinely abbreviated clinical titles through.** A
posting titled `NP - Cardiology` is no longer gated. Accepted: this spec fails
open toward showing a job rather than hiding one, and the spelled-out forms
still catch the common case. Detected only by a user reporting a clinical role
in their results.

**`housekeep(ing|ers?)?` could still miss a real title.** `Housekeeping
Supervisor` matches the stem but is caught anyway; `Room Attendant` or
`Custodian` were never in the list and still are not. This fixes the token, not
the list's coverage.

**The hoist in change 11 is the one change that can move behaviour not under
test.** Moving two regexes out of `isSeniorTitle()` is mechanical, but if the
bodies are retyped rather than moved, `isSeniorTitle()` shifts for staff-nurse
titles. Conditions 2, 3 and 5 plus the existing `"Staff Nurse" is a floor RN`
suite pin it. Diff the regex literals character by character.

**The scraper regexes stay four separate copies.** The next edit to one still
does not reach the others. This spec fixes the instances; the duplication is a
stated non-goal and remains open.

**What no condition here covers.** `phenom.js:75` and `mcloud.js` have their own
`SENIOR_TITLE` with a bare `staff` and no staff-nurse exemption, so those two
sources still drop staff nurses outright. Out of scope, named in the non-goals,
and worth its own spec.
