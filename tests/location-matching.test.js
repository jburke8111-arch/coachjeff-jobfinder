/* Location matching — jobfinder-ui.js
 *
 * locationMatches() decides whether a job's location text satisfies what the
 * user typed. It runs in four places: the main filter (:949), the post-result
 * filter (:1385), the score bonus (:210) and the "why this job?" reasons
 * (:542). A wrong verdict is silent — the list renders either way, it is just
 * the wrong list.
 *
 * This is where the "129 non-TX jobs in a Texas search" bug lived, and where
 * the "dallas, tx rejects Dallas, Texas" bug lived. Both fixes are carve-outs
 * recorded only in comments; the cases below are those comments turned into
 * assertions.
 *
 * All three functions are pure: a job's location string and the typed input
 * go in, a boolean comes out. No stubs, no DOM, nothing to flake.
 *
 * One `todo` test records a crash found while writing this file: an empty
 * array of locations throws rather than meaning "anywhere". It does not fail
 * the suite; the bug is described on the test itself.
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./harness.js');

const app = loadApp();

/** Runs a [jobLocation, typedInput, expected] table through locationMatches. */
function table(rows){
  for (const [locText, input, expected] of rows){
    assert.equal(
      app.locationMatches(locText, input), expected,
      `${JSON.stringify(input)} vs ${JSON.stringify(locText)}: ` +
      `expected ${expected}, got ${app.locationMatches(locText, input)}`
    );
  }
}

/* ------------------------------------------------- splitLocations ------- */

test('splitLocations() — one value or several', async t => {

  await t.test('a lone city+state stays whole', () => {
    // The comma in "Dallas, TX" must never be read as a separator. Chips join
    // with " ; " precisely to sidestep it.
    assert.deepEqual(app.splitLocations('dallas, tx'), ['dallas, tx']);
    assert.deepEqual(app.splitLocations('new york, ny'), ['new york, ny']);
  });

  await t.test('semicolons separate, and only semicolons', () => {
    assert.deepEqual(app.splitLocations('denver, co ; dallas, tx'),
                     ['denver, co', 'dallas, tx']);
    assert.deepEqual(app.splitLocations('a;b;c'), ['a', 'b', 'c']);
  });

  await t.test('an array is used as given', () => {
    assert.deepEqual(app.splitLocations(['denver, co', 'dallas, tx']),
                     ['denver, co', 'dallas, tx']);
  });

  await t.test('blank segments and surrounding space are dropped', () => {
    assert.deepEqual(app.splitLocations('  dallas, tx  '), ['dallas, tx']);
    assert.deepEqual(app.splitLocations('dallas, tx ; ; austin, tx'),
                     ['dallas, tx', 'austin, tx']);
    assert.deepEqual(app.splitLocations('a;;b'), ['a', 'b']);
    assert.deepEqual(app.splitLocations(' ; '), []);
    assert.deepEqual(app.splitLocations(['x', '', 'y']), ['x', 'y']);
  });

  await t.test('empty input gives an empty list', () => {
    assert.deepEqual(app.splitLocations(''), []);
    assert.deepEqual(app.splitLocations(null), []);
    assert.deepEqual(app.splitLocations(undefined), []);
    assert.deepEqual(app.splitLocations([]), []);
  });
});

/* ------------------------------------------- city + state was typed ----- */

test('a city+state search requires only the city', async t => {

  await t.test('every way a board spells the state is accepted', () => {
    // The bug: "dallas, tx" collapsed into one rigid "dallas tx" token and
    // rejected "Dallas, Texas", "Dallas", etc. — killing almost every
    // legitimate result. The state is corroboration, not a requirement,
    // because boards disagree on TX / Texas / omitting it entirely.
    table([
      ['Dallas, TX',                         'dallas, tx', true],
      ['Dallas, Texas',                      'dallas, tx', true],
      ['Dallas',                             'dallas, tx', true],
      ['Dallas, TX, United States',          'dallas, tx', true],
      ['Dallas, TX, United States of America','dallas, tx', true],
      ['DALLAS, tx',                         'dallas, tx', true],
    ]);
  });

  await t.test('a space instead of a comma parses the same', () => {
    table([
      ['Dallas, TX',    'dallas texas', true],
      ['Dallas, Texas', 'dallas texas', true],
      ['Dallas, TX',    'dallas tx',    true],
    ]);
  });

  await t.test('a different city in the same state does not match', () => {
    // The city is the hard requirement. Relaxing the state must not relax this.
    table([
      ['Houston, TX', 'dallas, tx', false],
      ['Austin, TX',  'dallas, tx', false],
      ['Denver, CO',  'dallas, tx', false],
    ]);
  });

  await t.test('a multi-word city survives the city/state split', () => {
    table([
      ['New York, NY',   'new york, ny',    true],
      ['San Antonio, TX','san antonio, tx', true],
      ['Houston, TX',    'san antonio, tx', false],
    ]);
  });
});

/* -------------------------------------------------- state-only search --- */

test('a state-only search', async t => {

  await t.test('matches any alias of that state', () => {
    table([
      ['Austin, TX',    'texas', true],
      ['Austin, Texas', 'texas', true],
      ['Austin, TX',    'tx',    true],
      ['Miami, FL',     'florida', true],
      ['Portland, OR',  'oregon',  true],
    ]);
  });

  await t.test('does not match another state', () => {
    table([
      ['Toledo, Ohio', 'texas',   false],
      ['Boston, MA',   'maine',   false],
      ['Seattle, WA',  'dc',      false],
      ['Miami, FL',    'georgia', false],
    ]);
  });

  await t.test('a country suffix is not a remote signal — the 129-job bug', () => {
    // THE regression this file exists for. Many feeds append "United States of
    // America" to an ordinary on-site location. Treating that country suffix as
    // a remote signal surfaced every out-of-state job on every state search:
    // 129 non-TX jobs leaked into one "texas" search, all ending in
    // "united states of america". REMOTE_SIGNAL_RX must never match a bare
    // country name.
    table([
      ['Toledo, Ohio, United States of America', 'texas', false],
      ['Toledo, Ohio, United States',            'texas', false],
      ['Columbus, OH, USA',                      'texas', false],
      ['Chicago, IL, United States of America',  'texas', false],
    ]);
    assert.equal(app.REMOTE_SIGNAL_RX.test('united states of america'), false);
    assert.equal(app.REMOTE_SIGNAL_RX.test('usa'), false);
    assert.equal(app.REMOTE_SIGNAL_RX.test('united states'), false);
  });

  await t.test('a genuinely remote role surfaces on a state search', () => {
    // Deliberate: a student in Texas can take a remote role, so hiding it
    // would be the wrong kind of correct.
    table([
      ['Remote',              'texas', true],
      ['Remote, United States','texas', true],
      ['Work From Home',      'texas', true],
      ['Nationwide',          'texas', true],
      ['Telecommute',         'texas', true],
      ['Virtual',             'texas', true],
      ['Anywhere in the US',  'texas', true],
      ['Remote - US',         'texas', true],   // normalised to "remote united states"
    ]);
  });
});

/* ------------------------------------------------ multi-location (OR) --- */

test('several locations are OR, not AND', async t => {

  await t.test('a job matching any chosen location is kept', () => {
    table([
      ['Dallas, TX', 'denver, co ; dallas, tx', true],
      ['Denver, CO', 'denver, co ; dallas, tx', true],
      ['Miami, FL',  'denver, co ; dallas, tx', false],
    ]);
  });

  await t.test('an array of locations behaves the same', () => {
    table([
      ['Dallas, TX', ['denver, co', 'dallas, tx'], true],
      ['Denver, CO', ['denver, co', 'dallas, tx'], true],
      ['Miami, FL',  ['denver, co', 'dallas, tx'], false],
    ]);
  });

  await t.test('mixing a state and a city works', () => {
    table([
      ['Austin, TX',  'texas ; denver, co', true],
      ['Denver, CO',  'texas ; denver, co', true],
      ['Boulder, CO', 'texas ; denver, co', false],
    ]);
  });

  await t.test('one location routes through the single matcher', () => {
    // locationMatches delegates to locationMatchesOne for a single value and
    // only fans out above one. Both paths must agree on the same input.
    for (const [loc, input] of [['Dallas, TX', 'dallas, tx'], ['Austin, TX', 'texas']]){
      assert.equal(app.locationMatches(loc, input),
                   app.locationMatchesOne(loc, input), `${input} vs ${loc}`);
    }
  });
});

/* ----------------------------------------------------- plain city term -- */

test('a plain city or free-text term', async t => {

  await t.test('matches the city anywhere in the location text', () => {
    table([
      ['Dallas, TX',               'dallas', true],
      ['Dallas, Texas, USA',       'dallas', true],
      ['Greater Dallas Area',      'dallas', true],
      ['Houston, TX',              'dallas', false],
    ]);
  });

  await t.test('a remote posting does not satisfy a city search', () => {
    // A bare "Remote" names no city, so it cannot match one. Only a remote
    // posting that also names the city does.
    table([
      ['Remote',          'dallas', false],
      ['Remote - US',     'dallas', false],
      ['Anywhere in the US','dallas', false],
      ['Remote, Dallas',  'dallas', true],
    ]);
  });

  await t.test('a term that appears nowhere does not match', () => {
    table([['Dallas, TX', 'zzzz', false], ['Dallas, TX', 'paris', false]]);
  });
});

/* ------------------------------------------------- Saint / Mount ------- */

test('Saint and Mount spellings collapse to one', async t => {

  await t.test('St. / St / Saint are interchangeable both ways', () => {
    // Phenom health systems spell "Saint Louis" out; users type "St. Louis".
    // Both the typed input and the job text pass through the same normaliser.
    table([
      ['Saint Louis, MO', 'st. louis',   true],
      ['Saint Louis, MO', 'st louis',    true],
      ['St. Louis, MO',   'saint louis', true],
      ['St Louis, MO',    'saint louis', true],
    ]);
  });

  await t.test('Mt. and Ste. too', () => {
    table([
      ['Mount Vernon, NY',    'mt vernon',     true],
      ['Mt. Vernon, NY',      'mount vernon',  true],
      ['Sainte Genevieve, MO','ste genevieve', true],
    ]);
  });

  await t.test('a trailing "st" is not a Saint', () => {
    // The rule only fires before a letter, so "1st" and "Ernst" are untouched.
    assert.equal(app.normalizeLocationText('1st Avenue'), '1st avenue');
    assert.equal(app.normalizeLocationText('Ernst'), 'ernst');
  });
});

/* ------------------------------------------------------- empty input --- */

test('empty input matches everything', async t => {

  await t.test('no typed location filters nothing out', () => {
    // locationMatchesOne returns true when the parse yields no terms. This is
    // what makes an empty location box mean "anywhere" rather than "nothing".
    table([
      ['Dallas, TX', '',        true],
      ['Dallas, TX', null,      true],
      ['Dallas, TX', undefined, true],
      ['Dallas, TX', '   ',     true],
    ]);
  });

  await t.test('an empty array of locations throws — see the todo below', { todo: true }, () => {
    // locationMatches advertises array input (jobfinder-ui.js:971), and an
    // empty array is the natural "no locations chosen" value. It throws:
    //
    //   splitLocations([])  -> []
    //   list.length <= 1    -> locationMatchesOne(locText, list[0] || input)
    //   list[0] is undefined -> falls back to `input`, which is the ARRAY
    //   normalizeLocationText([]) -> ([] || '').toLowerCase is not a function
    //
    // Both call sites guard with `if(loc && ...)` (:949, :1385), which does
    // NOT protect: [] is truthy. Dormant only because `loc` is read from an
    // input element's .value and is always a string today. A throw here aborts
    // the whole filter loop rather than mis-filtering one job.
    //
    // Expected: an empty list means "anywhere", exactly like ''.
    table([
      ['Dallas, TX', [],         true],
      ['Dallas, TX', ['', ''],   true],
      ['Dallas, TX', [null],     true],
    ]);
  });

  await t.test('a job with no location text matches nothing specific', () => {
    table([
      ['',   'dallas, tx', false],
      [null, 'texas',      false],
      [undefined, 'dallas', false],
    ]);
  });
});

/* ----------------------------------------------------- isStateSearch --- */

test('isStateSearch() — is the whole input just a state?', async t => {

  await t.test('a bare state name or abbreviation', () => {
    for (const q of ['texas', 'tx', 'TEXAS', 'new york', 'ny', 'dc', 'washington dc']){
      assert.equal(app.isStateSearch(q), true, q);
    }
  });

  await t.test('a city, a city+state, or nothing is not a state search', () => {
    for (const q of ['dallas', 'dallas, tx', 'remote', '', null]){
      assert.equal(app.isStateSearch(q), false, JSON.stringify(q));
    }
  });
});

/* ------------------------------------------- pinned, not endorsed ------ */
/* Behaviours found while writing this file that are arguably wrong but were
   not changed. Pinned so that changing one is a deliberate act with a spec,
   not an accident. Each says what the alternative would be. */

test('known limitations — pinned so a change is deliberate', async t => {

  await t.test('"washington" returns District of Columbia jobs', () => {
    // STATE_ALIASES maps "washington" to ["wa","washington"] and DC's alias
    // list contains "washington dc". A state search checks aliases with a
    // substring test for anything over two characters, so "washington" is
    // found inside "washington dc" and a DC job satisfies a Washington-state
    // search. Genuinely ambiguous input, so returning both is defensible —
    // but it is a side effect of substring matching, not a decision anyone
    // recorded. Narrowing it would mean matching state tokens positionally.
    table([
      ['Washington, DC',  'washington', true],
      ['Seattle, WA',     'washington', true],
      ['Washington, DC',  'dc',         true],
      ['Seattle, WA',     'dc',         false],
    ]);
  });

  await t.test('a two-letter alias matches as a loose token', () => {
    // A state search tests two-letter aliases with (^|\s)xx(\s|$) against the
    // whole normalised location. "LA, CA" contains a standalone "la", so a
    // Louisiana search matches a Los Angeles job. Narrow — it needs the board
    // to abbreviate the city itself — but real.
    table([
      ['LA, CA',           'louisiana', true],   // wrong, pinned
      ['Los Angeles, CA',  'louisiana', false],  // the common spelling is fine
      ['Baton Rouge, LA',  'louisiana', true],   // the intended match
    ]);
  });

  await t.test('comma-joined locations are NOT split', () => {
    // jobfinder-ui.js:971 says several locations arrive "as a comma-joined
    // string", and splitLocations' own comment describes splitting on a comma
    // when a segment parses as a complete location. Neither is true: the code
    // splits on ";" only. The code is right and the comments are stale —
    // jobfinder-ui.js:148 joins chips with " ; ". Pinned so nobody "restores"
    // comma splitting and breaks a lone "Dallas, TX".
    assert.deepEqual(app.splitLocations('denver, co, dallas, tx'),
                     ['denver, co, dallas, tx']);
    table([
      ['Dallas, TX', 'denver, co, dallas, tx', false],
      ['Denver, CO', 'denver, co, dallas, tx', false],
    ]);
  });

  await t.test('DC carries a comma-bearing alias that can never match', () => {
    // STATE_ALIASES["district of columbia"] includes the literal
    // "washington, dc". Every location string is normalised through
    // normalizeLocationText first, which strips punctuation, so no input can
    // ever contain that comma. Dead entry; harmless because "washington dc"
    // is in the same list and does the work.
    assert.ok(app.STATE_ALIASES['district of columbia'].includes('washington, dc'));
    assert.equal(app.normalizeLocationText('Washington, DC'), 'washington dc');
  });
});
