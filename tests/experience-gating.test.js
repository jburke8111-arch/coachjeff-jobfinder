/* Experience gating — jobfinder-ui.js
 *
 * beyondEarlyCareer() is a gate: a true hides the job at jobfinder-ui.js:940
 * and :1368 unless "Show experienced jobs" is ticked. experienceTier() is the
 * label the student reads instead of a raw number.
 *
 * Both read only j.minYears and j.yearsPreferred, which a source sets after
 * scanning a description. Both are pure and cheap to pin, and the thresholds
 * they encode come from the Early-Career Experience Equivalency Guide rather
 * than from code, so a drifted number stays plausible and silent.
 *
 * The rule that matters most: a source that did not scan gets SILENCE, never a
 * guess. minYears undefined means "we did not read the description", not
 * "zero years required".
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./harness.js');

const app = loadApp();

const job = (minYears, yearsPreferred) => ({ minYears, yearsPreferred });
const beyond = (y, p) => app.beyondEarlyCareer(job(y, p));
const tier = (y, p) => app.experienceTier(job(y, p));
const label = (y, p) => { const t = tier(y, p); return t && t.label; };

/* ------------------------------------------------ unscanned = silence -- */

test('an unscanned posting gets silence, not a guess', async t => {

  await t.test('beyondEarlyCareer() never gates on a missing number', () => {
    // Sources that don't read the description leave minYears undefined. Those
    // roles are still gated by title; they must not be gated by a years value
    // nobody measured.
    assert.equal(app.beyondEarlyCareer({}), false);
    assert.equal(beyond(undefined, false), false);
    assert.equal(beyond(null, false), false);
    assert.equal(beyond(0, false), false);
    assert.equal(beyond(undefined, true), false);
  });

  await t.test('experienceTier() returns null, not a zero-years tier', () => {
    // null is what the render path checks for. A tier object here would show
    // the student a confident label built from no evidence.
    assert.equal(app.experienceTier({}), null);
    assert.equal(tier(undefined, false), null);
    assert.equal(tier(null, false), null);
    assert.equal(tier(0, false), null);
    assert.equal(tier(0, true), null);
  });

  await t.test('unparseable input is treated as unscanned', () => {
    assert.equal(app.beyondEarlyCareer({ minYears: 'abc' }), false);
    assert.equal(app.experienceTier({ minYears: 'abc' }), null);
  });
});

/* ------------------------------------------------- the gate threshold -- */

test('beyondEarlyCareer() — the 3+/4+ cutoff', async t => {

  await t.test('3+ years REQUIRED is out of reach', () => {
    // The guide's 3-5yr row reads "usually not genuinely entry-level unless
    // listed as preferred rather than required", so 3 required is the line.
    assert.equal(beyond(1, false), false);
    assert.equal(beyond(2, false), false);
    assert.equal(beyond(3, false), true);
    assert.equal(beyond(4, false), true);
    assert.equal(beyond(10, false), true);
  });

  await t.test('"preferred" moves the line to 4+', () => {
    // Softness buys exactly one year, no more.
    assert.equal(beyond(2, true), false);
    assert.equal(beyond(3, true), false);
    assert.equal(beyond(4, true), true);
    assert.equal(beyond(5, true), true);
  });

  await t.test('the preferred line sits exactly one year above the required one', () => {
    // Phrased as the relationship rather than two constants, so a future
    // retune cannot drift them apart without failing here.
    for (let y = 1; y <= 12; y++){
      assert.equal(beyond(y, true), beyond(y - 1, false), `${y} preferred vs ${y - 1} required`);
    }
  });

  await t.test('a numeric string from a feed still gates', () => {
    assert.equal(app.beyondEarlyCareer({ minYears: '3' }), true);
    assert.equal(app.beyondEarlyCareer({ minYears: '2' }), false);
  });
});

/* --------------------------------------------------------- the tiers --- */

test('experienceTier() — the label a student reads', async t => {

  await t.test('each required-years value lands in its stated row', () => {
    assert.equal(label(1, false), 'Defensible with internships');
    assert.equal(label(2, false), 'Possible — not automatic');
    assert.equal(label(3, false), 'Proceed with caution');
    assert.equal(label(5, false), 'Proceed with caution');
    assert.equal(label(6, false), 'Not an entry-level role');
    assert.equal(label(20, false), 'Not an entry-level role');
  });

  await t.test('"preferred" softens the ask by exactly one year', () => {
    // Same relationship as the gate, applied to tiering.
    for (let y = 2; y <= 12; y++){
      assert.equal(label(y, true), label(y - 1, false), `${y} preferred vs ${y - 1} required`);
    }
  });

  await t.test('softening has a floor of one year', () => {
    // Math.max(1, y - 1): a "1+ year preferred" role cannot soften into row 0.
    assert.equal(label(1, true), 'Defensible with internships');
    assert.equal(label(1, false), 'Defensible with internships');
  });

  await t.test('above the guide\'s range the answer is plainly no', () => {
    // There is no honest framing to give a graduating senior for a 7-year
    // requirement, so the top row says so rather than hedging.
    const t6 = tier(6, false);
    assert.equal(t6.label, 'Not an entry-level role');
    assert.equal(t6.cls, 'tier-out');
    assert.match(t6.note, /beyond the range/);
  });

  await t.test('the tier carries a class and a note for every row', () => {
    for (let y = 1; y <= 10; y++){
      for (const p of [false, true]){
        const r = tier(y, p);
        assert.ok(r.label && r.cls && r.note, `${y}/${p} is missing a field`);
        assert.match(r.cls, /^tier-/);
      }
    }
  });

  await t.test('yrsText reports the STATED years, not the softened ones', () => {
    // The softening is a tiering device. Showing "2+ yrs" for a posting that
    // says 3 would misquote the employer.
    assert.equal(tier(1, false).yrsText, '1+ yr');
    assert.equal(tier(2, false).yrsText, '2+ yrs');
    assert.equal(tier(3, true).yrsText,  '3+ yrs preferred');
    assert.equal(tier(1, true).yrsText,  '1+ yr preferred');
    assert.equal(tier(10, false).yrsText, '10+ yrs');
  });
});

/* ----------------------------------------- the two functions agree ----- */

test('the gate and the tier tell the same story', async t => {

  await t.test('anything the gate hides is labelled caution or worse', () => {
    // The invariant that keeps the badge from contradicting the filter: a role
    // the gate calls out of reach must never be labelled reachable.
    const soft = new Set(['Defensible with internships', 'Possible — not automatic']);
    for (let y = 1; y <= 15; y++){
      for (const p of [false, true]){
        if (app.beyondEarlyCareer(job(y, p))){
          assert.ok(!soft.has(label(y, p)),
            `${y}${p ? ' preferred' : ''} is gated but labelled "${label(y, p)}"`);
        }
      }
    }
  });

  await t.test('both are silent on the same inputs', () => {
    for (const y of [undefined, null, 0, 'abc']){
      assert.equal(app.beyondEarlyCareer({ minYears: y }), false, String(y));
      assert.equal(app.experienceTier({ minYears: y }), null, String(y));
    }
  });
});

/* ------------------------------------------- pinned, not endorsed ------ */

test('known limitations — pinned so a change is deliberate', async t => {

  await t.test('the from:0 tier row is unreachable', () => {
    // EXPERIENCE_TIERS ends with { from: 0, label: 'Reachable with strong
    // projects' }, and the comment above the table calls the last row "the
    // open-ended catch-all". It catches nothing:
    //
    //   y === 0 returns null before the table is consulted
    //   y >= 1  gives effective >= 1, so the from:1 row always wins
    //
    // So that label and its note never render. Harmless today — a 0-years
    // posting is "unscanned" by design — but it is dead config carrying a
    // carefully written student-facing note.
    assert.equal(app.EXPERIENCE_TIERS[app.EXPERIENCE_TIERS.length - 1].from, 0);
    const reachable = new Set();
    for (let y = 1; y <= 50; y++){
      for (const p of [false, true]) reachable.add(label(y, p));
    }
    assert.equal(reachable.has('Reachable with strong projects'), false);
  });

  await t.test('a negative minYears throws', () => {
    // effective < 0 matches no row, so `tier` is undefined and `.label`
    // throws. Unreachable from any real source: every minYears comes from
    // parseInt over \d{1,2} in experienceRequirement (checkjobs.js:77 and its
    // three copies), so the value is always 0-99. Pinned because the from:0
    // row is what a catch-all would have been, and fixing that row is what
    // would fix this too.
    assert.throws(() => app.experienceTier({ minYears: -2 }), TypeError);
    assert.equal(app.beyondEarlyCareer({ minYears: -2 }), false);
  });

  await t.test('the gate threshold is duplicated inline in six places', () => {
    // beyondEarlyCareer encodes (preferred ? 4 : 3). jobfinder-ui.js:268 says
    // the same thing inline. A SECOND, different threshold — (preferred ? 3 :
    // 2) — is inlined at :533, :558 and jobfinder-export.js:39, and :359 uses
    // a bare 3. The two thresholds are deliberate (gating vs badging) but
    // nothing names them, so a retune of one is easy to apply to the wrong
    // set. This test pins the function's own line; the inline copies are
    // unreachable from a test until they are named.
    assert.equal(beyond(3, false), true);
    assert.equal(beyond(2, false), false);
    assert.equal(beyond(4, true),  true);
    assert.equal(beyond(3, true),  false);
  });
});
