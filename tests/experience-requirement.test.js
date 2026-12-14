/* experienceRequirement() — netlify/functions/_lib/experience.js
 *
 * "How many years does this posting actually require?" The answer feeds
 * minYears, which drives beyondEarlyCareer() and experienceTier() on the
 * client — so a wrong number here hides a reachable job or surfaces an
 * unreachable one, silently.
 *
 * This file was written to make a move safe (spec 009). The parser lived in
 * four copies: checkjobs.js, ashby.js, greenhouse.js and lever.js. Every
 * expected value in `CASES` below was captured by RUNNING ALL FOUR COPIES
 * before any of them was deleted, and all four agreed on all 30 inputs. So
 * these are not assertions about what the code should do in the abstract —
 * they are a recording of what it did before the merge.
 *
 * The cases are organised by the distinction the code makes, each drawn from
 * a comment in the parser itself.
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const exp = require('../netlify/functions/_lib/experience.js');
const { experienceRequirement } = exp;

/** [label, input, { minYears, preferred }] — captured pre-merge. */
const CASES = [
  // --- nothing to read
  ['empty string',                   '',        { minYears: 0, preferred: false }],
  ['null',                           null,      { minYears: 0, preferred: false }],
  ['undefined',                      undefined, { minYears: 0, preferred: false }],
  ['a non-string',                   12345,     { minYears: 0, preferred: false }],

  // --- single values
  ['plain "3+ years"',               'Requires 3+ years of experience.',            { minYears: 3, preferred: false }],
  ['"minimum 3 years"',              'Minimum 3 years of relevant experience.',     { minYears: 3, preferred: false }],
  ['"at least 5 years"',             'You have at least 5 years of experience.',     { minYears: 5, preferred: false }],
  ['"1 year" singular',              '1 year of experience required.',              { minYears: 1, preferred: false }],

  // --- ranges take the LOW end
  ['range with a hyphen',            'We are looking for 2-4 years of experience.',  { minYears: 2, preferred: false }],
  ['range with "to"',                'Looking for 2 to 4 years of experience.',      { minYears: 2, preferred: false }],
  ['range with an en-dash',          'Looking for 2–4 years of experience.',    { minYears: 2, preferred: false }],
  ['range with an em-dash',          'Looking for 2—4 years of experience.',    { minYears: 2, preferred: false }],

  // --- spelled-out numbers
  ['"at least three years"',         'You bring at least three years of experience.', { minYears: 3, preferred: false }],
  ['"ten years"',                    'Requires ten years of experience.',             { minYears: 10, preferred: false }],

  // --- softening, per binding match
  ['"preferred" on the requirement', '3+ years of experience preferred.',             { minYears: 3, preferred: true }],
  ['"nice-to-have"',                 '2 years of Python is a nice-to-have.',          { minYears: 2, preferred: true }],
  ['softener on a DIFFERENT clause', '3 years of experience required. Master’s degree preferred.',
                                                                                      { minYears: 3, preferred: false }],
  ['bullets keep softeners apart',   '• 3 years required\n• Master’s preferred',
                                                                                      { minYears: 3, preferred: false }],

  // --- company-age boilerplate is not a requirement
  ['"serving customers for 20 years"', 'We have been serving customers for 20 years. Entry level role.',
                                                                                      { minYears: 0, preferred: false }],
  ['"founded 30 years ago"',         'Founded 30 years ago. No experience required.', { minYears: 0, preferred: false }],
  ['"in business for 25 years"',     'A leader in business for 25 years. New grad welcome.',
                                                                                      { minYears: 0, preferred: false }],
  ['"per year" is noise',            'Salary reviewed per year. 2 years experience required.',
                                                                                      { minYears: 2, preferred: false }],
  ['"18 years old" is noise',        'Must be 18 years old.',                         { minYears: 0, preferred: false }],

  // --- the 15-year cap
  ['exactly 15 counts',              'Requires 15 years of experience.',              { minYears: 15, preferred: false }],
  ['16 is discarded entirely',       'Requires 16 years of experience.',              { minYears: 0, preferred: false }],
  ['"20+ years" is discarded',       'Requires 20+ years of experience.',             { minYears: 0, preferred: false }],

  // --- several figures
  ['highest figure wins',            '2 years of SQL and 5 years of Python required.', { minYears: 5, preferred: false }],
  ['a range plus a single value',    '2-4 years required, plus 6 years leading teams.', { minYears: 6, preferred: false }],

  // --- misc
  ['"0 years" reads as none',        '0 years of experience required.',               { minYears: 0, preferred: false }],
  ['markup around the figure',       '<li>Minimum of 4 years of experience</li>',     { minYears: 4, preferred: false }],
];

test('experienceRequirement() — behaviour recorded before the merge', async t => {
  for (const [label, input, expected] of CASES){
    await t.test(label, () => {
      assert.deepEqual(experienceRequirement(input), expected);
    });
  }
});

/* --------------------------------------------------- the move itself --- */

test('the shared module replaces four copies — spec 009', async t => {

  await t.test('it exports the whole closure, not just the entry point', () => {
    // SOFT_RX because checkjobs.js reads it directly in the eligibility scan,
    // outside the years parsing. The helpers so a future test can assert on
    // them individually.
    for (const name of ['experienceRequirement', 'SOFT_RX', 'NON_REQ_CONTEXT_RX',
                        'WORD_NUM', 'matchSentence', 'isSoftened',
                        'inNonReqContext', 'considerYears']){
      assert.ok(name in exp, `_lib/experience.js does not export ${name}`);
    }
    assert.equal(typeof exp.experienceRequirement, 'function');
    assert.ok(exp.SOFT_RX instanceof RegExp);
    assert.ok(exp.NON_REQ_CONTEXT_RX instanceof RegExp);
    assert.equal(exp.WORD_NUM.three, 3);
  });

  await t.test('no function outside _lib declares its own copy', async () => {
    // The whole point of the move. A new copy pasted into a scraper fails here.
    const fs = require('node:fs');
    const path = require('node:path');
    const dir = path.join(__dirname, '..', 'netlify', 'functions');
    for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.js'))){
      const src = fs.readFileSync(path.join(dir, f), 'utf8');
      assert.ok(!/^function experienceRequirement\(/m.test(src),
        `${f} declares its own experienceRequirement`);
      assert.ok(!/^function matchSentence\(/m.test(src),
        `${f} declares its own matchSentence`);
    }
  });

  await t.test('every consumer still loads and still has a handler', async () => {
    // The one way this change breaks production: a wrong import path. Every
    // source fails soft (return [] / status 200), so a function that cannot
    // load shows a shorter list and no error anywhere. This is the assertion
    // that turns that into a test failure instead.
    for (const f of ['checkjobs.js', 'ashby.js', 'lever.js', 'greenhouse.js']){
      const mod = await import('../netlify/functions/' + f);
      assert.equal(typeof mod.default, 'function', `${f} lost its default export`);
    }
  });

  await t.test('checkjobs still exports scanEligibility', async () => {
    // It shares SOFT_RX with the moved closure, so the import has to serve both.
    const mod = await import('../netlify/functions/checkjobs.js');
    assert.equal(typeof mod.scanEligibility, 'function');
  });

  await t.test('greenhouse carries none of it — its copy was dead', async () => {
    // greenhouse.js:513 deliberately leaves minYears undefined and lets
    // checkjobs fill it in, so it never called its copy. Deleted rather than
    // rewired; it imports nothing from _lib/experience.js.
    const fs = require('node:fs');
    const path = require('node:path');
    const src = fs.readFileSync(path.join(__dirname, '..', 'netlify', 'functions', 'greenhouse.js'), 'utf8');
    assert.ok(!src.includes('experienceRequirement'), 'greenhouse.js still mentions experienceRequirement');
    assert.ok(!src.includes('_lib/experience.js'), 'greenhouse.js imports a parser it does not use');
  });
});
