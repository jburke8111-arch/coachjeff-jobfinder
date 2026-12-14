# Writing tests here

## What exists

- `tests/harness.js` — loads the real page scripts under node. The plumbing is
  done; new tests are cheap.
- `tests/safe-url.test.js` — 32 tests, `node:test` style.
- `tests/title-taxonomy.test.js` — 22 tests + 3 `todo`, `node:test` style.
- `tests/eligibility.test.js` — 25 checks, its own counter, `process.exit(1)`
  on failure.
- `npm test` → `node --test "tests/*.test.js"`. Nothing runs it automatically.

## How the harness works

The app has no module system. `index.html` loads four scripts in a fixed order
into one shared scope. `harness.js` concatenates them, evaluates them as one
function body, and returns every top-level name it declared:

```js
const { loadApp } = require('./harness.js');
const app = loadApp();
app.safeUrl('javascript:alert(1)');   // → '#'
```

Three things to know:

1. Loading runs each file's top-level code. DOM and `localStorage` are stubbed —
   dumb stubs, just enough shape to load.
2. `jobfinder-init.js` is not loaded. It only wires event handlers.
3. To check what a render function paints, pass a fake element:
   ```js
   const list = makeEl('div');
   const app = loadApp({ elements: { savedJobsList: list } });
   app.renderSavedJobs();
   list.innerHTML;
   ```

`netlify/functions/` is separate — it does not go through the harness. See
"Testing a function" below.

## Rules

**One style: `node:test`.** `import { test } from 'node:test'` plus
`node:assert/strict`. `eligibility.test.js` predates this and uses its own
counter. It works, but it reports as a single file, so individual failures do
not show up by name. Convert it when you next touch it; do not copy it.

**Table-driven where the input is a list.** Titles, locations, and CSV cells
are all "many inputs, one function". Write the table, loop it, name each row
with its input. One `test()` per behaviour, not per row, unless a row needs its
own explanation.

**Test behaviour, not line numbers.** Name the function, not the line. Files
here move constantly.

**Pure functions first.** Anything that takes strings and returns a value needs
no stubs and cannot flake. That is most of what matters here.

**Every test states the bug it guards.** A one-line comment with the real case:
`// "dallas, tx" used to reject "Dallas, Texas"`. The regexes in this codebase
are full of carve-outs added after a specific failure. A test with no stated
case gets deleted by the next person who finds it inconvenient.

**A spec is required** for anything under `netlify/functions/`, and for changes
to `jobfinder-storage.js` or to scoring in `jobfinder-core.js` /
`jobfinder-ui.js`. Adding a test file is not such a change. Editing a source
file to make it testable is. See `CLAUDE.md`.

## Testing a function in netlify/functions/

Most functions export only `exports.handler` (CommonJS), so their helpers are
unreachable from a test. `checkjobs.js` is the exception and the pattern to
copy: it is ESM and adds `export { scanEligibility }` at the bottom, which is
what `eligibility.test.js` imports.

Exporting a helper from a function file is a source change to a scraper, so it
needs a spec.

Note `package.json` has no `"type"`, so node reparses the ESM test file and
warns. Harmless; fix it alongside the first real ESM work.

## What to write, highest value first

### 1. The title taxonomy — `jobfinder-data.js` — done
`tests/title-taxonomy.test.js` — 22 tests over `isSeniorTitle`,
`isSubDegreeRole`, `hasEntrySignal` and `experiencedPenalty`, every title taken
from a carve-out the source comments already name. It found three live bugs;
they are carried in that file as `todo` tests asserting the intended behaviour,
each with the bug in a comment above it. Fixing any of them needs a spec.

<details><summary>Original brief</summary>

### The title taxonomy — `jobfinder-data.js`
`isSeniorTitle` (320), `hasEntrySignal` (344), `isSubDegreeRole` (300),
`experiencedPenalty`, backed by `SENIOR_RX`, `MANAGER_EXEMPT_RX`,
`ADVANCED_CRED_RX`, `SUBDEGREE_TITLE_RX` and friends.

Pure, and a gate: `isSeniorTitle` decides what is hidden, not just what scores
low. The regexes are long and carry hand-added exemptions — "Staff Nurse" is
not senior, "Associate Product Manager" is not a manager. Nothing checks those
exemptions. One table: title → expected verdict. Include every exemption named
in a comment.

</details>
### 2. Location matching — `jobfinder-ui.js`
`locationMatches` (989), `splitLocations` (1002), `locationMatchesOne` (1011).

Pure. This is where the "non-TX jobs in a Texas search" bug lived, and the
comments record the fix: a city+state search requires only the city, because
boards disagree on "TX" / "Texas" / nothing. Cover: bare state, city+state with
both comma and space, `;`-joined multi-location, array input, remote/nationwide
on a state search, and the country-name case the comment warns must not match.

### 3. Experience gating — `jobfinder-ui.js`
`beyondEarlyCareer` (~435) and `experienceTier` (441).

Short, pure, and decisive: `beyondEarlyCareer` is the 3+/4+-years cutoff, and
both must return nothing when `minYears` is absent — a source that did not scan
gets silence, never a guess. Cheap to pin: `{minYears, yearsPreferred}` → tier
label, including `null` and `0`.

### 4. `experienceRequirement` drift
Copied into `ashby.js` (122), `checkjobs.js` (77), `greenhouse.js` (227),
`lever.js` (85). All four are functionally identical today; two have their
comments stripped, so a hash comparison will not tell you that. Fix a bug in
one and three keep it.

Two options. The test-only version asserts all four produce identical output
across a shared input table — no source change, no spec. The real fix moves it
to `netlify/functions/_lib/`, the way `urlsafe.js` already did for URL safety —
that needs a spec. Write the drift test first either way; it is what proves the
merge was safe.

### 5. `scoreJob` — `jobfinder-ui.js:182-271`
~90 lines, returns a number, decides what looks like a good match. Full of
patches added after something went wrong, like half credit for ambiguous titles
so unverified roles stop earning a high-priority badge.

Do not assert exact scores; they will churn. Assert ordering — this job
outranks that one — and the specific carve-outs: scanned vs unscanned titles
get different credit.

### 6. `jobId` dedupe — `jobfinder-storage.js:120`
Two sources returning the same posting must collapse to one id.

### 7. CSV escaping — `jobfinder-storage.js:395-408`
The `cell` escaper doubles quotes and wraps on `/[",\n]/`. Cover commas,
embedded quotes, newlines, and `null` fields. A lone `\r` is not in that class —
decide whether that is a bug before writing the test for it.

### 8. Backup-link round trip — `jobfinder-storage.js`
`buildSavedJobsLink` (209) with `packSavedJob` (175), `foldUrl` (160) and
`b64urlEncode` (200). Importing a link is tested; creating one is not. Assert
build → import returns the jobs you put in, and that a folded URL unfolds to
exactly the original.

### 9. One contract test per source
One recorded upstream response per function, asserting the normalized shape:
`{title, company, location, url, posted, ats}`. Needs the export change from
"Testing a function" above, so it needs a spec.

### 10. Run tests automatically
No CI exists — no `.github/`. Nothing stops a broken commit. A workflow that
runs `npm test` on push is config, so no spec.
