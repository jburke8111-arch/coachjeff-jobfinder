/* netlify/functions/_lib/experience.js — "how many years does this posting
 * actually require?", shared by every function that scans a description.
 *
 * Moved here from four copies (spec 009). experienceRequirement() and the seven
 * symbols below it were copy-pasted into checkjobs.js, ashby.js, greenhouse.js
 * and lever.js; the copies were verified byte-identical before the move, and
 * checkjobs.js carried a comment asking the next person to keep them in sync by
 * hand. One copy means that comment can stop being a request. Same reasoning as
 * _lib/urlsafe.js, which did this for URL safety first.
 *
 * CommonJS, like urlsafe.js: the three callers are ESM and name-import it, and
 * a CommonJS test can require() it. Both work under Netlify's bundler and
 * plain node.
 *
 * SOFT_RX is exported because checkjobs.js reads it directly in the
 * eligibility scan (checkjobs.js:261), outside the years parsing. The rest of
 * the helpers are exported so tests can assert on them individually rather
 * than only through experienceRequirement().
 *
 * Covered by tests/experience-requirement.test.js.
 */

'use strict';

const SOFT_RX = /\b(preferred|preferable|a plus|nice[- ]to[- ]have|desired|ideally|bonus|would be great|not required)\b/;

// Sentences describing company age / tenure / durations that are NOT a
// candidate experience requirement. A "N years" inside one of these must never
// set minYears. This is the single biggest source of false "senior" mis-tiers:
// "serving customers for 20 years" on an entry-level role would otherwise
// report a 20-year requirement and bury the job in the caution tier.
const NON_REQ_CONTEXT_RX = /\b(in business|founded|established|since \d{4}|for (over |more than )?\d+ years,|years in (business|operation|the (industry|market))|year history|years of combined|years running|anniversary|our (\d+|history)|track record spanning|serving (customers|clients)|over the (past|last)|in the past|ago\b|warranty|lease|term of|per year|years old|age of|years of age)\b/;

// Spelled-out small numbers, so "at least three years" is caught, not read as 0.
const WORD_NUM = { one:1, two:2, three:3, four:4, five:5, six:6, seven:7, eight:8, nine:9, ten:10 };

// Isolate the sentence/clause a match sits in (not a blind char window), so a
// softener attached to a DIFFERENT requirement in the same paragraph ("3 years
// required. Master's preferred.") doesn't wrongly soften this one.
function matchSentence(haystack, index, matchLen){
  const before = haystack.slice(0, index);
  const after  = haystack.slice(index + matchLen);
  const sentStart = Math.max(before.lastIndexOf('. '), before.lastIndexOf('\n'),
                             before.lastIndexOf('; '), before.lastIndexOf('\u2022'));
  const relEnd = after.search(/[.\n;\u2022]/);
  const sentEnd = relEnd === -1 ? haystack.length : index + matchLen + relEnd;
  return haystack.slice(Math.max(0, sentStart + 1), sentEnd);
}

function isSoftened(haystack, index, matchLen){
  return SOFT_RX.test(matchSentence(haystack, index, matchLen));
}

function inNonReqContext(haystack, index, matchLen){
  return NON_REQ_CONTEXT_RX.test(matchSentence(haystack, index, matchLen));
}

// Fold one candidate "N years" figure into the running max, unless it's noise
// (out of range, or sitting in company-age boilerplate). Tracks whether the
// figure that SET the max was softened — that binding-requirement softness is
// what the tier label reads, per the Early-Career Experience Equivalency Guide.
function considerYears(original, n, index, matchLen, state){
  if(n <= 0 || n > 15) return;                       // 0 = none; >15 = "20 years in business" noise
  if(inNonReqContext(original, index, matchLen)) return;
  if(n > state.max){ state.max = n; state.soft = isSoftened(original, index, matchLen); }
}

// Returns { minYears, preferred }. See the guide note above for why `preferred`
// is tracked per-binding-match rather than "does the word appear anywhere".
function experienceRequirement(text){
  if(!text) return { minYears: 0, preferred: false };
  const original = String(text).toLowerCase();
  let t = original;
  const state = { max: 0, soft: false };

  // Spelled-out numbers: scan the ORIGINAL so offsets line up for context checks.
  const spelled = /\b(one|two|three|four|five|six|seven|eight|nine|ten)\s*\+?\s*years?\b/g;
  let sm;
  while((sm = spelled.exec(original)) !== null){
    considerYears(original, WORD_NUM[sm[1]], sm.index, sm[0].length, state);
  }

  // Ranges FIRST: "2-4 years", "2 to 4 years", "2\u20134 years" -> the low end (2).
  // Each match is blanked so the single-value pass below can't re-match the
  // range's tail ("4 years") and overstate the requirement.
  const range = /\b(\d{1,2})\s*(?:-|\u2013|\u2014|to)\s*\d{1,2}\s*\+?\s*years?\b/g;
  t = t.replace(range, (full, low, offset) => {
    considerYears(original, parseInt(low, 10), offset, full.length, state);
    return " ".repeat(full.length);   // keep offsets aligned for the pass below
  });

  // Single values: "3+ years", "minimum 3 years", "at least 5 years".
  const single = /\b(?:minimum(?: of)?\s*|at least\s*)?(\d{1,2})\s*\+?\s*years?\b/g;
  let m;
  while((m = single.exec(t)) !== null){
    considerYears(original, parseInt(m[1], 10), m.index, m[0].length, state);
  }

  return { minYears: state.max, preferred: state.max > 0 && state.soft };
}

module.exports = {
  experienceRequirement,
  SOFT_RX, NON_REQ_CONTEXT_RX, WORD_NUM,
  matchSentence, isSoftened, inNonReqContext, considerYears,
};
