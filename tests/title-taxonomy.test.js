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
 * Tests marked `todo` assert the behaviour the code intends but does not have.
 * They do not fail the suite; each passes once its bug is fixed. The bug is
 * described in a comment on the test itself. All three touch scoring or
 * gating, so each needs a spec before it is fixed.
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

  await t.test('empty input returns no penalty', () => {
    assert.equal(app.experiencedPenalty(''),   0);
    assert.equal(app.experiencedPenalty(null), 0);
  });
});

/* ------------------------------------------------------------- todo ----- */
/* Bugs found while writing the tests above. Each asserts intended behaviour,
   so it will pass once fixed. Scoring changes need a spec (CLAUDE.md), so
   these stay red-but-not-failing until that spec is written. */

test('ADVANCED_CRED_RX \\bapp\\b hides software jobs', { todo: true }, () => {
  // "advanced practice provider" is abbreviated APP in the regex. The token
  // matches the English word "App", so mobile/web app roles are gated as
  // advanced-practice clinical roles. \bnp\b and \bcns\b misfire the same way.
  table(senior, [
    ['Mobile App Developer', false],
    ['App Developer',        false],
    ['iOS App Engineer',     false],
    ['Web App Intern',       false],
    ['NP Analyst',           false],
    ['CNS Engineer',         false],
  ]);
});

test('the staff-nurse carve-out is missing from experiencedPenalty', { todo: true }, () => {
  // isSeniorTitle exempts "Staff Nurse", so the role is not hidden — but
  // experiencedPenalty's own /staff/ branch still charges it 70, which buries
  // it anyway. The carve-out only covers half the pipeline.
  assert.equal(app.experiencedPenalty('Staff Nurse'), 0);
  assert.equal(app.experiencedPenalty('Staff RN'),    0);
});

test('SUBDEGREE_TITLE_RX "housekeep" stem is defeated by its own \\b', { todo: true }, () => {
  // The list ends \b(...|housekeep)\b — written as a stem, but the trailing
  // word boundary means only the bare word "housekeep" matches. The real
  // titles do not.
  table(subDegree, [
    ['Housekeeping',      true],
    ['Housekeeper',       true],
    ['Housekeeping Aide', true],
  ]);
});
