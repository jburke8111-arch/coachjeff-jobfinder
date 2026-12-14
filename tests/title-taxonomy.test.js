/* Title taxonomy — jobfinder-data.js
 *
 * isSeniorTitle() and isSubDegreeRole() are GATES, not score adjustments: a
 * true from either hides the job (isSeniorTitle unless "Show experienced jobs"
 * is ticked; isSubDegreeRole at every level). A wrong verdict here does not
 * throw and does not look broken — the results list is simply missing jobs, or
 * holding jobs a new grad cannot get.
 *
 * The regexes behind them are long word lists, so exemptions were added by
 * hand after specific titles came out wrong. Every title below is a case the
 * source comments already name, or a near neighbour that must land on the
 * other side of the same carve-out. The exemptions were held together by those
 * comments alone until this file existed.
 *
 * Three defects were found while writing this file and fixed under
 * specs/007-fix-title-taxonomy-false-gates.md. Their cases are the suites
 * marked "spec 007" below; the comment on each records what was wrong, which
 * is what stops the regex being "simplified" back.
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./harness.js');

const app = loadApp();

/** Runs a [title, expected] table through one predicate. */
function table(fn, rows){
  for (const [title, expected] of rows){
    assert.equal(
      fn(title), expected,
      `${JSON.stringify(title)}: expected ${expected}, got ${fn(title)}`
    );
  }
}

const senior = t => app.isSeniorTitle(t);
const subDegree = t => app.isSubDegreeRole({ title: t });
const entry = t => app.hasEntrySignal(t);

/* ------------------------------------------------- isSeniorTitle: gate --- */

test('isSeniorTitle() — the gate that hides jobs', async t => {

  await t.test('plain senior titles are gated', () => {
    table(senior, [
      ['Senior Software Engineer', true],
      ['Sr. Data Analyst',         true],
      ['Principal Scientist',      true],
      ['Lead Designer',            true],
      ['Director of Engineering',  true],
      ['VP of Sales',              true],
      ['Chief of Staff',           true],
      ['Head of Product',          true],
      ['Mid-Level Developer',      true],
      ['Experienced Accountant',   true],
    ]);
  });

  await t.test('roman-numeral and level markers are gated', () => {
    // SENIOR_RX carries \bii\b, iii, iv, \bv\b, level [2-9], l[2-9].
    table(senior, [
      ['Software Engineer II',  true],
      ['Software Engineer III', true],
      ['Accountant IV',         true],
      ['Engineer L3',           true],
      ['Analyst Level 2',       true],
      ['Software Engineer I',   false],   // I is not a seniority marker
      ['Software Engineer',     false],
    ]);
  });

  await t.test('ordinary early-career titles pass the gate', () => {
    table(senior, [
      ['Software Engineer',          false],
      ['New Grad Software Engineer', false],
      ['Junior Analyst',             false],
      ['Data Analyst',               false],
      ['Entry-Level Accountant',     false],
      ['Business Analyst',           false],
      ['Project Coordinator',        false],
      ['Intern',                     false],
    ]);
  });

  await t.test('"Staff Nurse" is a floor RN, not a senior role', () => {
    // SENIOR_RX matches the bare word "staff". A staff nurse is the opposite
    // of senior, so isSeniorTitle exempts it — but only when no real
    // seniority marker is also present. RN II/III must stay gated.
    table(senior, [
      ['Staff Nurse',          false],
      ['Staff RN',             false],
      ['Staff Nurse II',       true],
      ['Staff Nurse III',      true],
      ['Senior Staff Nurse',   true],
      ['Staff Nurse - Charge', true],
      ['Staff Nurse Manager',  true],
      ['Staff Engineer',       true],   // exemption is nurse-only
    ]);
  });

  await t.test('"Associate Product Manager" is a new-grad job, not a manager', () => {
    // MANAGER_SENIOR_RX matches any "manager". MANAGER_EXEMPT_RX
    // carves out the genuine new-grad manager titles.
    table(senior, [
      ['Associate Product Manager',     false],
      ['Associate Program Manager',     false],
      ['Associate Project Manager',     false],
      ['Associate Manager',             false],
      ['APM',                           false],
      ['Assistant Manager',             false],
      ['Manager Trainee',               false],
      ['Management Trainee',            false],
      ['Management Development Program', false],
      ['Product Manager',               true],
      ['Engineering Manager',           true],
      ['Program Manager',               true],
      ['Operations Mgr',                true],
    ]);
  });

  await t.test('advanced-practice clinical roles are gated', () => {
    // ADVANCED_CRED_RX: graduate degree plus specialty licensure, so beyond
    // new-grad reach. Deliberately does NOT match bare nurse / RN titles,
    // which can be genuine new-grad roles.
    table(senior, [
      ['Nurse Practitioner',        true],
      ['APRN',                      true],
      ['CRNA',                      true],
      ['Physician Assistant',       true],
      ['Nurse Anesthetist',         true],
      ['Clinical Nurse Specialist', true],
      ['RN First Assistant',        true],
      ['Registered Nurse',          false],
      ['Nurse',                     false],
      ['Nurse Resident',            false],
    ]);
  });

  await t.test('clinical abbreviations that are also English words — spec 007', () => {
    // ADVANCED_CRED_RX abbreviated "advanced practice provider" as \bapp\b,
    // "nurse practitioner" as \bnp\b, "clinical nurse specialist" as \bcns\b.
    // All three are ordinary English, so software jobs were gated as
    // advanced-practice clinical roles. The abbreviations were removed; every
    // credential they stood for is still spelled out in the same regex.
    table(senior, [
      ['Mobile App Developer',      false],
      ['App Developer',             false],
      ['iOS App Engineer',          false],
      ['Web App Intern',            false],
      ['NP Analyst',                false],
      ['CNS Engineer',              false],
      ['Application Developer',     false],
      // the spelled-out forms must still gate
      ['Advanced Practice Provider', true],
      ['Nurse Practitioner',         true],
      ['Clinical Nurse Specialist',  true],
    ]);
  });

  await t.test('empty and missing input do not throw', () => {
    table(senior, [['', false], [null, false], [undefined, false]]);
  });
});

/* ---------------------------------------------- isSubDegreeRole: gate --- */

test('isSubDegreeRole() — dropped at every level', async t => {

  await t.test('sub-bachelor credentials are dropped', () => {
    table(subDegree, [
      ['LPN',                           true],
      ['Licensed Vocational Nurse',     true],
      ['Certified Nursing Assistant',   true],
      ['Patient Care Technician',       true],
      ['Medical Assistant',             true],
      ['Phlebotomist',                  true],
      ['Pharmacy Technician',           true],
      ['EMT',                           true],
      ['Surgical Technologist',         true],
      ['Dental Assistant',              true],
      ['Home Health Aide',              true],
      ['Dietary Aide',                  true],
      ['Nurse Extern',                  true],
      ['Caregiver',                     true],
    ]);
  });

  await t.test('nurse roles that require prior RN years are dropped', () => {
    // EXPERIENCED_NURSE_RX. The mid-title alternatives catch "charge" sitting
    // between words; adjacency keeps billing-sense "charge" from matching.
    table(subDegree, [
      ['Charge Nurse',                                  true],
      ['Charge RN',                                     true],
      ['Registered Nurse - Charge - Behavioral Health', true],
      ['Nursing Supervisor',                            true],
      ['Nurse Manager',                                 true],
      ['Travel RN',                                     true],
      ['Sexual Assault Nurse Examiner',                 true],
      ['Charge Capture Specialist',                     false],  // billing, no nurse token
      ['Charge Account Analyst',                        false],
    ]);
  });

  await t.test('bachelor-level and non-clinical titles are kept', () => {
    table(subDegree, [
      ['Registered Nurse',       false],
      ['Nurse Resident',         false],
      ['New Grad RN',            false],
      ['Software Engineer',      false],
      ['Data Analyst',           false],
      ['Associate Analyst',      false],   // "associate" is deliberately absent
      ['Medical Science Liaison', false],
    ]);
  });

  await t.test('the housekeep stem matches real titles — spec 007', () => {
    // The list ended \b(...|housekeep)\b. Written as a stem, but the trailing
    // word boundary meant only the bare word "housekeep" matched; none of the
    // real titles did. Now housekeep(ing|ers?)? — the \b and every neighbouring
    // token are unchanged, because dropping the \b would turn all ~70 of them
    // into prefix matches.
    table(subDegree, [
      ['Housekeeping',            true],
      ['Housekeeper',             true],
      ['Housekeepers',            true],
      ['Housekeeping Aide',       true],
      ['Housekeeping Supervisor', true],
      ['Environmental Services',  true],   // neighbour, unchanged
      ['Caregiver',               true],   // neighbour, unchanged
      ['House',                   false],  // the stem must not over-reach
      ['Housing Coordinator',     false],
    ]);
  });

  await t.test('a missing job object does not throw', () => {
    assert.equal(app.isSubDegreeRole({}), false);
    assert.equal(app.isSubDegreeRole(null), false);
    assert.equal(app.isSubDegreeRole(undefined), false);
  });
});

/* -------------------------------------------- hasEntrySignal: scoring --- */

test('hasEntrySignal() — early-career signal', async t => {

  await t.test('explicit early-career wording is a signal', () => {
    table(entry, [
      ['Intern',                      true],
      ['Summer Analyst',              true],
      ['Co-op Engineer',              true],
      ['New Grad Software Engineer',  true],
      ['University Graduate Program', true],
      ['Rotational Analyst',          true],
      ['Early Career Consultant',     true],
      ['Entry-Level Accountant',      true],
      ['Junior Developer',            true],
      ['Jr. Designer',                true],
      ['Associate Engineer',          true],
      ['Associate I',                 true],
    ]);
  });

  await t.test('realistic grad titles without the wording are a signal', () => {
    // REALISTIC_GRAD_RX: the V3 widening for titles that omit "new grad".
    table(entry, [
      ['Business Analyst',      true],
      ['Project Coordinator',   true],
      ['Operations Associate',  true],
      ['Sales Development Rep', true],
      ['IT Support',            true],
      ['Marketing Coordinator', true],
    ]);
  });

  await t.test('titles with no early signal return false', () => {
    table(entry, [
      ['Software Engineer',        false],
      ['Senior Software Engineer', false],
      ['Director of Engineering',  false],
      ['Registered Nurse',         false],
      ['',                         false],
      [null,                       false],
    ]);
  });
});

/* -------------------------------------------- experiencedPenalty: rank --- */

test('experiencedPenalty() — score knock-down', async t => {

  await t.test('penalty rises with seniority', () => {
    const p = app.experiencedPenalty;
    assert.equal(p('Director of Engineering'), 100);
    assert.equal(p('VP of Sales'),             100);
    assert.equal(p('Senior Engineer'),          70);
    assert.equal(p('Principal Scientist'),      70);
    assert.equal(p('Software Engineer II'),     45);
    assert.equal(p('Software Engineer'),         0);
    assert.equal(p('New Grad Engineer'),         0);
  });

  await t.test('exempt manager titles take no penalty', () => {
    assert.equal(app.experiencedPenalty('Associate Product Manager'), 0);
    assert.equal(app.experiencedPenalty('Management Trainee'),        0);
    assert.equal(app.experiencedPenalty('Engineering Manager'),      70);
  });

  await t.test('ordering holds between tiers', () => {
    const p = app.experiencedPenalty;
    assert.ok(p('VP of Sales')          > p('Senior Engineer'));
    assert.ok(p('Senior Engineer')      > p('Engineer II'));
    assert.ok(p('Engineer II')          > p('Engineer'));
  });

  await t.test('staff nurses are exempt here too — spec 007', () => {
    // isSeniorTitle exempted "Staff Nurse"; this function's own /staff/ branch
    // did not, so the two disagreed about the same title. The role survived
    // the gate and would have been buried by score the moment any caller used
    // this without the isSeniorTitle guard. One shared isStaffNurseTitle() now.
    assert.equal(app.experiencedPenalty('Staff Nurse'), 0);
    assert.equal(app.experiencedPenalty('Staff RN'),    0);
    // a real seniority marker alongside "staff" is still charged
    assert.equal(app.experiencedPenalty('Staff Nurse II'),     70);
    assert.equal(app.experiencedPenalty('Senior Staff Nurse'), 70);
    // the exemption is nurse-only
    assert.equal(app.experiencedPenalty('Staff Engineer'), 70);
  });

  await t.test('the two functions agree about staff nurses — spec 007', () => {
    // The invariant the bug broke: an exempt title is neither gated nor penalised.
    for (const t of ['Staff Nurse', 'Staff RN']){
      assert.equal(app.isSeniorTitle(t),      false, t);
      assert.equal(app.experiencedPenalty(t), 0,     t);
    }
  });

  await t.test('empty input returns no penalty', () => {
    assert.equal(app.experiencedPenalty(''),   0);
    assert.equal(app.experiencedPenalty(null), 0);
  });
});

/* ------------------------------------------- the scraper copies --------- */
/* SUBDEGREE_TITLE_RX is copy-pasted into five files. Merging them is backlog,
   not this spec, so the housekeep fix had to land in each — and nothing but
   this suite keeps the four copies agreeing. The regexes are reached through
   an added `exports.<name>`; see tests/README.md for why a scraper usually
   cannot be tested at all. */

const SCRAPERS = [
  ['phenom',  require('../netlify/functions/phenom.js'),  'SUBDEGREE_TITLE'],
  ['mcloud',  require('../netlify/functions/mcloud.js'),  'SUBDEGREE_TITLE'],
  ['workday', require('../netlify/functions/workday.js'), 'SUBDEGREE_TITLE_RX'],
];

test('scraper sub-degree regexes — spec 007', async t => {

  for (const [name, mod, key] of SCRAPERS){

    await t.test(`${name}.js still exports a callable handler`, () => {
      // The one assertion that catches a clobbered module.exports. Writing
      // `module.exports = {...}` after `exports.handler` discards the handler,
      // and because every source fails soft (return [] / status 200) the site
      // would just show a shorter list with no error anywhere.
      assert.equal(typeof mod.handler, 'function', `${name}.js lost its handler`);
    });

    await t.test(`${name}.js ${key} matches real housekeeping titles`, () => {
      const rx = mod[key];
      assert.ok(rx instanceof RegExp, `${name}.js does not export ${key} as a RegExp`);
      for (const title of ['Housekeeping', 'Housekeeper', 'Housekeepers', 'Housekeeping Aide']){
        assert.equal(rx.test(title), true, `${name}.js: ${title} should be sub-degree`);
      }
      assert.equal(rx.test('House'), false, `${name}.js: the stem over-reaches`);
    });
  }

  await t.test('all four copies agree with the client on these titles', () => {
    // The duplication itself is the risk: a fix applied to one copy and not the
    // others is exactly how this bug survived. Compare, do not merge.
    const titles = ['Housekeeping', 'Housekeeper', 'Housekeepers', 'Housekeeping Aide',
                    'Environmental Services', 'Caregiver', 'House'];
    for (const title of titles){
      const want = app.SUBDEGREE_TITLE_RX.test(title);
      for (const [name, mod, key] of SCRAPERS){
        assert.equal(
          mod[key].test(title), want,
          `${name}.js disagrees with jobfinder-data.js about ${JSON.stringify(title)}`
        );
      }
    }
  });
});
