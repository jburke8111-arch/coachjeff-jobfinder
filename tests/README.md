# Writing tests here

## What exists

- `tests/harness.js` — loads the real page scripts under node. The plumbing is
  done; new tests are cheap.
- `tests/safe-url.test.js` — 32 tests, `node:test` style.
- `tests/title-taxonomy.test.js` — 34 tests, `node:test` style.
- `tests/location-matching.test.js` — 42 tests, `node:test` style.
- `tests/experience-gating.test.js` — 23 tests, `node:test` style.
- `tests/experience-requirement.test.js` — 37 tests, `node:test` style.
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

Done items keep their place in the ranking, so the order still reads as the
argument it was. Each links the file that closed it.

### 1. The title taxonomy — `jobfinder-data.js` — ✅ done

`tests/title-taxonomy.test.js`. 34 tests over `isSeniorTitle`,
`isSubDegreeRole`, `hasEntrySignal` and `experiencedPenalty` — every title a
carve-out the source comments already name. Found three live bugs, all fixed
under `specs/007-fix-title-taxonomy-false-gates.md`.

### 2. Location matching — `jobfinder-ui.js` — ✅ done

`tests/location-matching.test.js`. 40 tests over `locationMatches`,
`splitLocations`, `locationMatchesOne`, `normalizeLocationText` and
`isStateSearch`, including both historic bugs: the country suffix that leaked
129 non-TX jobs into a Texas search, and `"dallas, tx"` rejecting
`"Dallas, Texas"`.

Found one crash — an empty array of locations throws instead of meaning
"anywhere" — carried as a `todo` test. Four arguable behaviours are pinned
under "known limitations" rather than changed, so altering one takes a spec.
Two stale comments in `jobfinder-ui.js` were corrected: they described a
comma-splitting rule the code has never had.

### 3. Experience gating — `jobfinder-ui.js` — ✅ done

`tests/experience-gating.test.js`. 23 tests over `beyondEarlyCareer`,
`experienceTier` and the `EXPERIENCE_TIERS` table. The thresholds come from the
Early-Career Experience Equivalency Guide rather than from code, so a drifted
number stays plausible and silent — the boundaries are now pinned as
relationships (`y preferred === y-1 required`) rather than as constants, so a
retune cannot drift the two apart unnoticed.

Found two things, both pinned rather than changed: the `from: 0` tier row
("Reachable with strong projects") is unreachable despite being commented as
the catch-all, and a negative `minYears` throws. Neither is reachable from real
data — every `minYears` is `parseInt` over `\d{1,2}` — so neither got a spec.

It also records a duplication worth a spec of its own: the gate threshold
`(preferred ? 4 : 3)` is inlined at `jobfinder-ui.js:268`, and a second,
different threshold `(preferred ? 3 : 2)` at `:533`, `:558` and
`jobfinder-export.js:39`, with a bare `3` at `:359`. The two thresholds are
deliberate — gating versus badging — but nothing names them.

### 4. `experienceRequirement` drift — ✅ done

Merged into `netlify/functions/_lib/experience.js` under
`specs/009-share-experience-requirement.md`, the way `urlsafe.js` had already
done it for URL safety. `tests/experience-requirement.test.js` — 37 tests.

Bigger than the entry point: the closure is eight symbols
(`experienceRequirement`, `considerYears`, `isSoftened`, `inNonReqContext`,
`matchSentence`, `SOFT_RX`, `NON_REQ_CONTEXT_RX`, `WORD_NUM`), and all eight
were byte-identical in all four files. `greenhouse.js`'s copy turned out to be
dead — it deliberately leaves `minYears` undefined and lets `checkjobs` scan —
so it was deleted rather than rewired, along with its dead `descriptionText()`.

Every expected value in that test was captured by running all four copies
**before** any was deleted, so it compares post-merge behaviour against
pre-merge behaviour rather than against itself. That ordering is the only thing
that makes a parity test worth writing; do the same for the next merge.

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

### 10. Run tests automatically — ✅ done

`.github/workflows/tests.yml`. Runs `npm test` on every push and pull request,
on Node 22 and 24. Config, so no spec.

No install step: `package.json` declares no dependencies and there is no
lockfile, so `npm ci` would fail for want of one.

**Node 20 is excluded on purpose.** `node --test` did not accept glob patterns
before Node 21, and the `test` script passes `"tests/*.test.js"` quoted. The
quoting is deliberate — a bare `node --test tests/` tries to load the directory
as a module and dies, and an unquoted glob depends on the shell. If you widen
the matrix, change the script first.

Verified against a clean clone of the branch before the workflow was committed:
168 tests, 168 pass, so nothing in the suite depends on an untracked file.
