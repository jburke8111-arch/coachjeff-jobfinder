// Offline tests for scanEligibility() in netlify/functions/checkjobs.js (spec 004).
// Run with:  node tests/eligibility.test.js
//
// Each positive case is a short excerpt of qualification language from a real
// posting reviewed on 2026-12-02. Negatives cover the phrasings that must NOT
// raise a flag ("preferred", bachelor's alternatives, open-ended majors).

import assert from 'node:assert/strict';
import { scanEligibility } from '../netlify/functions/checkjobs.js';

let passed = 0, failed = 0;
function check(name, raw, expect){
  const got = scanEligibility(raw);
  try {
    for(const [k, v] of Object.entries(expect)){
      assert.deepEqual(got[k], v, `${k}: expected ${JSON.stringify(v)}, got ${JSON.stringify(got[k])}`);
    }
    passed++;
  } catch(e){
    failed++;
    console.log(`FAIL  ${name}\n      ${e.message}`);
  }
}

// ---- Positives (one per row of the spec's "Why" table, plus extras) ---------

check('Robinhood ERM: master\'s only + grad window, open majors',
  '<p>What you bring</p><ul><li>Currently enrolled in a full-time master’s program in Business, Economics, Data Analytics, Data Science, or a related field, with an expected graduation date in Winter 2027 or Spring 2028</li><li>Strong quantitative and analytical skills</li></ul>',
  { degreeOnly: "Master's", gradWindow: 'Winter 2027 or Spring 2028', majors: null });

check('Robinhood Treasury: master\'s only (Greenhouse entity-escaped HTML)',
  '&lt;p&gt;What you bring&lt;/p&gt;&lt;ul&gt;&lt;li&gt;You&amp;rsquo;re currently pursuing a master&amp;rsquo;s degree in Finance, Economics, Business, Financial Engineering, or a related field&lt;/li&gt;&lt;/ul&gt;',
  { degreeOnly: "Master's", majors: null });

check('Fannie Mae: spring 2028 graduation',
  'Pursuing a Bachelor\'s or Master\'s degree with an expected graduation date of Spring 2028.',
  { degreeOnly: null, gradWindow: 'Spring 2028' });

check('Appian PM: closed list of majors, bachelor\'s allowed',
  'Basic Qualifications. Education: Currently pursuing a Bachelor’s or Master’s degree in Computer Science or Computer Engineering with a strong academic record.',
  { degreeOnly: null, majors: ['Computer Science', 'Computer Engineering'] });

check('Constellation: open majors, required minimum GPA',
  "<li>Currently pursuing a Bachelor's or Master's program in Mathematics, Physics, Engineering, or related field.</li><li>Minimum GPA: 2.8 Cumulative / 3.0 Major</li>",
  { majors: null, gpaMin: 2.8 });

check('T. Rowe Price Procurement: required GPA, grad range, not the 4.0 scale',
  "<ul><li>Full time student pursuing a bachelor’s degree with an expected graduation date of December 2027 – May/June 2029.</li><li>Cumulative grade point average of at least 3.2 on a 4.0 scale.</li></ul>",
  { gpaMin: 3.2, gradWindow: 'December 2027 – May/June 2029', degreeOnly: null });

check('Pinterest: remote role that must be near SF or NYC',
  '<p>This role will need to be in the office for in-person collaboration 1-3 times per week and therefore needs to be within a commutable distance of San Francisco or NYC.</p><p>#LI-HYBRID</p>',
  { mustLiveNear: 'San Francisco or NYC', mentionsRemote: true });

check('Navy Federal: December 2027 or later',
  'To qualify for this position, applicants must be currently enrolled in a degree program at an accredited college or university and have an anticipated graduation date of December 2027 or later.',
  { gradWindow: 'December 2027 or later', degreeOnly: null });

check('Capital One: complete degree by August 2028 or earlier',
  'Currently pursuing a Bachelor\'s degree or higher, with an expectation that you will complete your most recent full-time degree program by August 2028 or earlier.',
  { gradWindow: 'by August 2028 or earlier', degreeOnly: null });

check('PhD only',
  '<li>Currently enrolled in a PhD program in Statistics, Economics, or a related quantitative field</li>',
  { degreeOnly: 'PhD' });

check('Class of',
  'Open to undergraduate students in the Class of 2028.',
  { gradWindow: 'Class of 2028' });

// ---- Negatives --------------------------------------------------------------

check("Master's preferred -> no degree flag",
  "<li>Bachelor's degree required; Master's degree preferred.</li>",
  { degreeOnly: null });

check("Bachelor's or Master's -> no degree flag",
  "Currently enrolled in a Bachelor's or Master's degree program.",
  { degreeOnly: null });

check('Recent graduate of a graduate program -> no degree flag',
  'Currently enrolled in, or a recent graduate of, an undergraduate or graduate program in business, public policy, information systems, data analytics, or a related field.',
  { degreeOnly: null, majors: null });

check('Computer Science or related field -> no majors flag',
  "Pursuing a bachelor's degree in Computer Science or related field.",
  { majors: null });

check('All majors -> no majors flag',
  'Open to all majors. Pursuing a bachelor\'s degree in any major.',
  { majors: null });

check('GPA preferred -> no GPA flag',
  '<li>Preferred minimum of 3.0 GPA on a 4.0 scale.</li>',
  { gpaMin: null });

check('Plain remote role -> no live-near flag',
  'This is a fully remote role within the United States.',
  { mustLiveNear: null, mentionsRemote: true });

check('Company history years are not a GPA or window',
  'Founded in 1995, we have served clients for 30 years. Recent graduates are welcome to apply.',
  { gpaMin: null, gradWindow: null, degreeOnly: null });

check('State-eligibility rule is not a place to live near',
  'While the position is Remote Eligible, you must live in a state where Airbnb, Inc. has a registered entity.',
  { mustLiveNear: null, mentionsRemote: true });

check("Current master's student",
  "Current master’s student (or recently graduated within the last year) in a top engineering or business school.",
  { degreeOnly: "Master's" });

check('Graduate by: keeps the word "by"',
  "<li>Currently enrolled in a degree program working toward a Bachelor's or Master's in Computer Science or a related technical field</li><li>On track to graduate by June 2029</li>",
  { gradWindow: 'by June 2029', degreeOnly: null, majors: null });

check("Master's degree in a long list with 'related discipline' -> master's flag, no majors",
  "Currently pursuing a Master’s degree in Business Analytics, Data Science, Finance, Computer Science, Information Systems, Engineering, or a related discipline.",
  { degreeOnly: "Master's", majors: null });

check("Undergraduate or graduate -> no degree flag",
  "Currently pursuing an undergraduate or graduate degree in Data Science, Statistics, or another quantitative field.",
  { degreeOnly: null, majors: null });

check('Empty text',
  '',
  { degreeOnly: null, gradWindow: null, majors: null, gpaMin: null, mustLiveNear: null });

console.log(`\n${passed} passed, ${failed} failed`);
if(failed) process.exit(1);
