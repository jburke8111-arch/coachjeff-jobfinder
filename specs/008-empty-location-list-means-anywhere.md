# 008 — An empty location list means "anywhere", not a crash

- **Created:** 2026-12-14
- **Status:** implemented
- **Commit:** (filled in when it lands)
- **Follow-up:** (none)

---

## Layer 1 — Behavior

### Change

`locationMatches()` throws when handed an empty array of locations. Make it
return `true` — "nothing chosen" already means "anywhere" for every other empty
value.

### Why

A throw inside `locationMatches()` aborts the whole filter loop, so the search
renders nothing rather than mis-filing one job. Array input is advertised at
`jobfinder-ui.js:970-974`, and an empty array is the natural value for "no
locations chosen".

Dormant today: `loc` is read from an input element's `.value`
(`jobfinder-ui.js:1077`) and is always a string. The reason it is worth fixing
now rather than noting is that the guard which looks like it protects does not —
see **Before**. Found while writing `tests/location-matching.test.js` (commit
`71a2fbf`), which carries it as a `todo` test.

### Before

`jobfinder-ui.js:995-999`:

```js
function locationMatches(locText, input){
  const list = splitLocations(input);
  if(list.length <= 1) return locationMatchesOne(locText, list[0] || input);
  return list.some(one => locationMatchesOne(locText, one));
}
```

With `input = []`:

1. `splitLocations([])` → `[]`
2. `list.length <= 1` is true
3. `list[0]` is `undefined`, so `|| input` falls back to **the array itself**
4. `normalizeLocationText([])` → `([] || '').toLowerCase` — `[]` is truthy, so
   the `|| ''` default never fires and `.toLowerCase` is not a function

Observed, via `tests/harness.js`:

| `input` | result |
|---|---|
| `[]` | `TypeError: (s \|\| "").toLowerCase is not a function` |
| `['', '']` | same |
| `[null]` | same |
| `''`, `null`, `undefined`, `'   '`, `' ; '` | `true` |

Both call sites guard with `if(loc && ...)` — `jobfinder-ui.js:949` and
`jobfinder-ui.js:1385`. **The guard does not protect: `[]` is truthy in
JavaScript.** A string path is safe only because `''` is falsy.

### After

`locationMatches(locText, [])` returns `true`, matching what `''` already does.
Same for `['', '']` and `[null]`, which `splitLocations()` also reduces to an
empty list. No other input changes.

### Non-goals

- **Not hardening `normalizeLocationText()`** with a `String(s)` coercion. That
  would stop the throw while leaving `locationMatches()` comparing a job's
  location against the literal text `""` — a wrong answer in place of a loud
  one.
- **Not changing the `if(loc && ...)` guards** at the two call sites. They are
  correct for the string input they actually receive; the fix belongs in the
  function that advertises array support.
- **Not changing `splitLocations()`.** Returning `[]` for an empty value is
  right and is pinned by `tests/location-matching.test.js`.
- **Not touching the four pinned "known limitations"** in that test file.

### Done when

1. `locationMatches('Dallas, TX', [])` → `true`
2. `locationMatches('Dallas, TX', ['', ''])` → `true`
3. `locationMatches('Dallas, TX', [null])` → `true`
4. Every other row of `tests/location-matching.test.js` is unchanged: 40
   passing tests stay passing, and the `todo` marker is removed from
   `an empty array of locations throws`.
5. `npm test` exits 0 with `fail 0` and `todo 0`.

---

## Layer 2 — Implementation

### Touch points

| # | File | Symbol | Change |
|---|---|---|---|
| 1 | `jobfinder-ui.js` | `locationMatches()` :995 | return `true` on an empty list; drop the `\|\| input` fallback |
| 2 | `tests/location-matching.test.js` | the `todo` test | drop the marker, fold into the empty-input suite |

### Approach

Replace the body:

```js
function locationMatches(locText, input){
  const list = splitLocations(input);
  // Nothing chosen means anywhere — the same answer '' has always given. Stated
  // outright rather than emerging from a `list[0] || input` fallback, which fed
  // the raw array back into the matcher and threw (spec 008).
  if(!list.length) return true;
  if(list.length === 1) return locationMatchesOne(locText, list[0]);
  return list.some(one => locationMatchesOne(locText, one));
}
```

Three branches instead of two, and no fallback: each branch now gets a value
`splitLocations()` produced, never the caller's raw input.

Verified before writing this spec by running the proposed body against the real
`splitLocations()` and `locationMatchesOne()` over the 19 inputs in
`tests/location-matching.test.js`: 3 differences, all three the crashes, no
other result moved.

### Side effects

None observable today — the crash is unreachable from the UI, and no
string input changes answer. The `'' → true` path now returns from the new
first branch instead of falling through `locationMatchesOne(locText, '')`; both
produce `true`, and conditions 4 and 5 pin the rest.

### Risks

**Low.** One pure function, no stored data, no network, no shared state.

The one way to get this wrong is returning `false` for the empty list instead
of `true` — that reads as "no locations chosen matches nothing" and would empty
every result set for a user with no location typed. Condition 1 catches it, and
the existing `empty input matches everything` suite covers the string half.
