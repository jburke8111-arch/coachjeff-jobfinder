


// DROP: clear non-degree / hourly / physical-labor signals.
const DROP_RX = [
  /\bhigh school diploma\b/i,
  /\bg\.?e\.?d\.?\b/i,
  /\bno (college )?degree (is )?required\b/i,
  /\bno degree needed\b/i,
  /\blift (up to )?\d{1,3}\s*(lbs?|pounds)\b/i,
  /\bmust be able to lift\b/i,
  /\bstand (and walk|for (the )?duration|for (long|extended))\b/i,
  /\bon your feet\b/i,
  /\b(1st|2nd|3rd|first|second|third)\s*shift\b/i,
  /\bovernight shift\b/i,
  /\brotating shifts?\b/i,
  /\bvalid (unrestricted )?driver'?s license\b/i,
];

// FLAG: borderline — an experience gate that a new grad may not clear, but the
// role could still be worth showing with a warning.
//
// NOTE: this is now a BACKSTOP, not the primary signal. experienceRequirement()
// above extracts an actual number, which the client turns into a tier label.
// These patterns still run because they catch the wordy gates that carry no
// number ("proven track record"), and because they apply to untrusted scraped
// text where a number can't be trusted. The numeric patterns start at 2 rather
// than 3 to match the parser — the old floor of 3 meant a "2-4 years" posting
// (the Scrunch AI Search Analyst case) came back 'ok' with no warning at all.
const FLAG_RX = [
  /\b([2-9]|1[0-9])\+?\s*years?\b/i,               // "2+ years", "5 years"
  /\bminimum (of )?([2-9]|1[0-9])\s*years?\b/i,     // "minimum of 3 years"
  /\b([2-9]|1[0-9])\s*[-–]\s*\d+\s*years?\b/i,      // "2-4 years", "3-5 years"
  /\bproven track record\b/i,
  /\bextensive experience\b/i,
];

function scanDescription(text){
  if(!text) return 'ok';
  const t = String(text);
  for(const rx of DROP_RX){ if(rx.test(t)) return 'drop'; }
  for(const rx of FLAG_RX){ if(rx.test(t)) return 'flag'; }
  return 'ok';
}

// Sponsorship signals. NO_SPONSOR (red) beats AVAILABLE (green) beats unknown,
// because an explicit "we do not sponsor" is the decisive fact for a candidate.
const NO_SPONSOR_RX = [
  /\bno (visa |work )?sponsorship\b/i,
  /\bwithout sponsorship\b/i,
  /\b(are |is )?not (able|willing) to sponsor\b/i,
  /\bdo(es)? not (offer|provide) sponsorship\b/i,
  /\bsponsorship is not (available|offered|provided)\b/i,
  /\bunable to (provide|offer|support)\b[^.]*\bsponsor(ship)?\b/i,
  /\bunable to sponsor\b/i,
  /\bmust be (a )?(us|u\.s\.) (citizen|person)\b/i,
  /\bcitizenship (is )?required\b/i,
  /\bmust be authorized to work[^.]*without\b/i,
  /\bno (current or future )?(visa )?sponsorship\b/i,
  // "may not be able to ... support (future) H-1B sponsorship" and kin. The
  // Roblox/Greenhouse boilerplate reads "the Company may not be able to employ
  // candidates ... or support future H-1B sponsorship at this time." The verb
  // ("employ", "support") and the sponsorship noun sit ~15 words apart — AND an
  // abbreviation ("certain U.S. visa categories") sits between them, so a
  // no-period gap ([^.]*) stops dead at the period in "U.S." and never reaches
  // "sponsorship" (the exact way this bug slipped through). Use a bounded
  // character gap instead: it spans abbreviation dots but caps at ~200 chars so
  // it can't reach across into an unrelated later sentence. Non-greedy so it
  // takes the nearest "sponsorship", not one two paragraphs down.
  /\bmay not be able to\b[\s\S]{0,200}?\bsponsor(ship)?\b/i,
  /\bnot be able to\b[\s\S]{0,200}?\b(support|offer|provide)\b[\s\S]{0,80}?\bsponsor(ship)?\b/i,
  /\bnot (currently )?(support|offer|provide)(ing)?\b[\s\S]{0,80}?\bsponsor(ship)?\b/i,
  /\bcannot (support|offer|provide|sponsor)\b[\s\S]{0,80}?\bsponsor(ship)?\b/i,
  /\bnot (be )?eligible for\b[\s\S]{0,80}?\bsponsor(ship)?\b/i,
];
// A bare acronym is NOT evidence of an offer. "we do not support H-1B
// sponsorship" and "this role is not eligible for OPT" both contain the
// acronym while saying the opposite — that false 🟢 is exactly what sent a
// visa-needing student to apply at a company that won't sponsor. So every
// pattern here must carry its OWN affirmative signal (an offer verb, or the
// acronym paired with a sponsor/offer/welcome word nearby). NO_SPONSOR_RX is
// still checked first and wins, so an explicit "no" always beats these.
const AVAILABLE_RX = [
  /\bvisa sponsorship (is )?(available|offered|provided)\b/i,
  /\bsponsorship (is )?(available|offered|provided)\b/i,
  /\b(we )?will(ing)?(\s+to)? sponsor\b/i,
  /\bwe sponsor\b/i,
  /\bhappy to sponsor\b/i,
  /\boffer (visa )?sponsorship\b/i,
  /\bprovide (visa )?sponsorship\b/i,
  /\bsponsor(ship)?\b[^.]{0,40}\b(available|offered|provided|welcome)\b/i,
  // Acronyms only when an offer/welcome/eligible word sits within ~40 chars in
  // the same sentence — "H-1B candidates welcome", "eligible for OPT/CPT",
  // "sponsor H-1B visas". The bare mention alone no longer qualifies.
  /\bh-?1b\b[^.]{0,40}\b(welcome|eligible|available|sponsor|offer|provide)/i,
  /\b(welcome|eligible|sponsor|offer|provide)[^.]{0,40}\bh-?1b\b/i,
  /\b(opt|cpt)\b[^.]{0,40}\b(welcome|eligible|accepted|sponsor)/i,
  /\b(welcome|eligible|accept|sponsor)[^.]{0,40}\b(opt|cpt)\b/i,
];

function scanSponsorship(text){
  if(!text) return 'unknown';
  const t = String(text);
  for(const rx of NO_SPONSOR_RX){ if(rx.test(t)) return 'none'; }
  for(const rx of AVAILABLE_RX){ if(rx.test(t)) return 'available'; }
  return 'unknown';
}

// ---- Eligibility scan (spec 004) --------------------------------------------
//
// Reads the posting for eligibility rules the title can't show: a master's /
// PhD / MBA-only requirement, a graduation-date window, a required list of
// majors, a required minimum GPA, and a "must live near" clause on a remote or
// hybrid role. The browser shows each as a FLAG on the card — nothing is ever
// hidden on the strength of these patterns.
//
// Runs only on trusted (structured-API) text, for the same reason
// experienceRequirement() does: scraped page text carries other listings and
// footers whose "Master's" or "3.0" would be guesses, not this job's rules.
//
// Works sentence by sentence on a lightly re-structured copy of the raw HTML
// (list items and paragraphs become sentence breaks) so a "preferred" on one
// bullet can't soften the requirement on the next.

const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const TERM  = `(?:(?:${MONTH}(?:\\s*\\/\\s*${MONTH})?|spring|summer|fall|autumn|winter)\\.?\\s*(?:of\\s+)?20\\d\\d|20\\d\\d)`;
const RANGE = `${TERM}(?:\\s*(?:-|–|—|to|through|thru|and|or)\\s*${TERM})?(?:\\s+or\\s+(?:later|earlier|after|before|sooner))?`;
const GRAD_AFTER_RX  = new RegExp(`\\bgraduat(?:e|es|ed|ion|ing)\\b(?:\\s+(?:date|dates|year))?(?:\\s+(?:is|must be|should be))?\\s*(of|in|on|between|by|from|during|no later than|before|after)?\\s*:?\\s*(${RANGE})`, 'i');
const GRAD_CLASS_RX  = /\bclass of (20\d\d)\b/i;
const GRAD_BEFORE_RX = new RegExp(`\\b(${TERM})\\s+(?:graduates|grads|graduation)\\b`, 'i');
const COMPLETE_BY_RX = new RegExp(`\\b(?:complet\\w*|finish\\w*)\\b[^.]{0,80}?\\bby\\s+(${TERM}(?:\\s+or\\s+(?:earlier|sooner|before))?)`, 'i');

const ADV_DEGREE_RX = /\b(master'?s|masters|graduate|ph\.?\s?d|doctoral|doctorate|mba)\b[^.]{0,40}?\b(program|degree|student|candidate)/i;
const ENROLL_RX     = /\b(enrolled|pursuing|current(?:ly)?|candidate|must be|working toward|in the process of)\b/i;
const BACHELOR_RX   = /\b(bachelor'?s?|undergrad(?:uate)?s?|b\.?\s?[as]\.?(?=\s|,|$)|associate'?s)\b/i;

const MAJOR_LEAD_RX = /\b(?:degree|major(?:ing)?|program|studies|concentration)\s+in\s+([^.;:]{3,220})/i;
const MAJOR_OPEN_RX = /\b(related|relevant|similar|equivalent|comparable|other (?:\w+ )?(?:field|discipline|area)s?|any (?:major|field|discipline)|all majors|quantitative|technical (?:field|discipline)|etc)\b/i;

const GPA_RX        = /\b(gpa|grade point average|g\.p\.a\.?)\b/i;
const GPA_NUM_RX    = /\b([1-3]\.\d{1,2}|4\.0{1,2})\b/g;

const LIVE_NEAR_RX  = /\b(?:commut(?:able|ing) distance|within commuting|must (?:live|reside|be located|be based)\s+(?:within|in|near)|local to|reside within)\b[^.]{0,20}?\b(?:of|to|from|in|near)?\s*([A-Z][^.;:]{2,80})/;
const REMOTE_RX     = /\b(remote|hybrid|work from home|wfh)\b/i;

// Decode the entities job boards use and turn block-level HTML into sentence
// breaks, then strip the rest. Greenhouse ships its HTML entity-escaped, so
// decode before stripping.
function eligibilityText(raw){
  let s = String(raw || '');
  for(let i = 0; i < 2; i++){
    s = s.replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"')
         .replace(/&#0?39;|&#x27;|&apos;|&rsquo;|&lsquo;/gi, "'").replace(/&nbsp;|&#160;/gi, ' ')
         .replace(/&amp;/gi, '&').replace(/&ndash;/gi, '–').replace(/&mdash;/gi, '—');
  }
  return s
    .replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<\/(li|p|div|h[1-6]|tr|ul|ol)>|<br\s*\/?>/gi, '. ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[‘’]/g, "'")
    .replace(/[•▪●◦]/g, '. ')
    .replace(/\s+/g, ' ')
    .replace(/(\.\s*){2,}/g, '. ')
    .trim();
}

function eligibilitySentences(raw){
  return eligibilityText(raw).split(/(?<=[.!?;])\s+|\n+/).map(x => x.trim()).filter(Boolean);
}

function tidy(s){
  return String(s).replace(/\s+/g, ' ').replace(/[\s,;:.]+$/, '').trim();
}

// Returns { degreeOnly, gradWindow, majors, gpaMin, mustLiveNear, mentionsRemote },
// each null/false when not found. Pure function of the text, so it's unit-tested
// in tests/eligibility.test.js.
function scanEligibility(raw){
  const out = { degreeOnly: null, gradWindow: null, majors: null, gpaMin: null, mustLiveNear: null, mentionsRemote: false };
  if(!raw) return out;
  const sentences = eligibilitySentences(raw);
  out.mentionsRemote = REMOTE_RX.test(sentences.join(' '));

  for(const s of sentences){
    const soft = SOFT_RX.test(s.toLowerCase());

    // Master's / PhD / MBA only: an advanced program the candidate must be in,
    // with no bachelor's/undergraduate alternative offered in the same sentence.
    if(!out.degreeOnly && !soft){
      const m = s.match(ADV_DEGREE_RX);
      if(m && ENROLL_RX.test(s) && !BACHELOR_RX.test(s)
         && !/\b(graduate of|recent graduate|graduates? (?:who|with)|graduate degree or (?:equivalent|higher))\b/i.test(s)){
        const k = m[1].toLowerCase();
        out.degreeOnly = /ph|doct/.test(k) ? 'PhD' : (k === 'mba' ? 'MBA' : "Master's");
      }
    }

    // Graduation window.
    if(!out.gradWindow && !soft){
      let m = s.match(GRAD_AFTER_RX);
      // Keep a limiting preposition so "graduate by June 2029" isn't shown as "June 2029".
      if(m) out.gradWindow = (/^(by|no later than|before|after)$/i.test(m[1] || '') ? m[1].toLowerCase() + ' ' : '') + tidy(m[2]);
      else if((m = s.match(COMPLETE_BY_RX))) out.gradWindow = 'by ' + tidy(m[1]);
      else if((m = s.match(GRAD_CLASS_RX))) out.gradWindow = 'Class of ' + m[1];
      else if((m = s.match(GRAD_BEFORE_RX)) && /\b(graduat\w*|student|candidate)\b/i.test(s)) out.gradWindow = tidy(m[1]);
    }

    // Required majors: only a closed list. "…or a related field" is open, so skip.
    if(!out.majors && !soft){
      const m = s.match(MAJOR_LEAD_RX);
      if(m && /\b(degree|major|enrolled|pursuing|student)\b/i.test(s)){
        let list = m[1].split(/\s+(?:with|and (?:a|an|have|has|be|must)|who|that|from an?|at an?|to |by |preferred|required)\b/i)[0];
        if(!MAJOR_OPEN_RX.test(list)){
          const items = list.split(/\s*(?:,|\/|\bor\b|\band\b)\s*/i)
            .map(x => tidy(x.replace(/^(a|an|the|either)\s+/i, '')))
            .filter(x => x.length >= 3 && x.length <= 40 && /^[A-Z]/.test(x) && !/\b(degree|program|field)\b/i.test(x));
          if(items.length) out.majors = items;
        }
      }
    }

    // Required minimum GPA (never the "4.0" of "on a 4.0 scale").
    if(out.gpaMin == null && !soft && GPA_RX.test(s)){
      const nums = (s.match(GPA_NUM_RX) || []).map(Number).filter(n => n >= 2 && n < 4);
      if(nums.length) out.gpaMin = nums[0];
    }

    // "Must live near X".
    if(!out.mustLiveNear){
      const m = s.match(LIVE_NEAR_RX);
      // "must live in a state where <Company> has an entity" is a state-eligibility
      // rule, not a place to live near — skip it rather than report "<Company>".
      if(m && !/\b(?:a|any|one of (?:the|our)?|an eligible|eligible)\s+(?:state|states|country|countries|jurisdiction)s?\b/i.test(m[0])){
        const place = tidy(m[1].split(/\s+(?:for|to support|and therefore|so that|in order|with|during)\b/i)[0]);
        if(place.length >= 2) out.mustLiveNear = place;
      }
    }
  }
  return out;
}

function hasEligibility(e){
  return !!(e && (e.degreeOnly || e.gradWindow || (e.majors && e.majors.length) || e.gpaMin != null || e.mustLiveNear));
}

// ---- Description fetchers ----------------------------------------------------

// Strip HTML tags so we scan plain text.
function stripHtml(html){
  return String(html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

// ---- URL safety -------------------------------------------------------------
// Shared with ats-detect.js. One copy lives in _lib/urlsafe.js so the two
// cannot drift. safeFetchUrl() returns a fetchable http(s) URL or null; it
// refuses address literals that point inside a private network.
//
// Only the fallback page fetch below needs this — the Greenhouse, Lever and
// Workday branches build their URLs from hardcoded hostnames.
// The years-of-experience parser lives in _lib/experience.js, in one copy, so
// the functions that scan descriptions cannot drift apart. It used to be
// pasted into four files with a comment asking the next person to keep them in
// sync; see specs/009-share-experience-requirement.md. Same arrangement as
// _lib/urlsafe.js.
import { experienceRequirement, SOFT_RX } from './_lib/experience.js';

import { safeFetchUrl } from './_lib/urlsafe.js';

async function withTimeout(promise, ms){
  let t;
  const timeout = new Promise((_, rej) => { t = setTimeout(() => rej(new Error('timeout')), ms); });
  try { return await Promise.race([promise, timeout]); }
  finally { clearTimeout(t); }
}

// Fetch one job's description text. Handles Greenhouse and Lever job URLs.
//
// Returns { text, trusted }. `trusted` is true only when the text came from a
// structured API field that contains the job description and nothing else.
//
// WHY THIS MATTERS FOR YEARS-PARSING: the fallback path below scrapes a public
// HTML page and strips every tag, so the text includes nav, footer, cookie
// banners, "About us — 20 years in business", and often other job listings.
// A boolean scan tolerates that noise (a false 'flag' is cheap). But
// experienceRequirement() returns a NUMBER and takes the max, so one stray
// "8 years" in a footer would report an 8-year requirement on an entry-level
// role. Untrusted text therefore yields minYears: null (= not scanned) rather
// than a number we'd be guessing at.
async function fetchDescription(job){
  try {
    const url = job.url || '';
    if(!url) return { text: '', trusted: false };

    // Greenhouse individual job JSON: boards-api.greenhouse.io/v1/boards/{co}/jobs/{id}
    // The job.url is usually the public apply URL; we derive the API URL when possible.
    if(job.ats === 'gh' && (job.board || job.company) && job.id){
      const slug = job.board || job.company;
      const api = `https://boards-api.greenhouse.io/v1/boards/${slug}/jobs/${job.id}`;
      const r = await withTimeout(fetch(api), 7000);
      if(r.ok){
        const d = await r.json();
        return { text: stripHtml(d && d.content), trusted: true, raw: (d && d.content) || '' };
      }
    }

    // Lever individual posting JSON: append no special param, Lever hostedUrl
    // has a JSON twin at api.lever.co/v0/postings/{co}/{id}
    if(job.ats === 'lever' && job.company && job.id){
      const api = `https://api.lever.co/v0/postings/${job.company}/${job.id}`;
      const r = await withTimeout(fetch(api), 7000);
      if(r.ok){
        const d = await r.json();
        const parts = [d.descriptionPlain || d.description || ''];
        if(Array.isArray(d.lists)) d.lists.forEach(l => { parts.push(l.text||''); parts.push(l.content||''); });
        return { text: stripHtml(parts.join(' ')), trusted: true, raw: parts.join('\n') };
      }
    }

    // Workday individual job JSON. The apply URL looks like:
    //   https://{tenant}.wd{N}.myworkdayjobs.com/{site}/job/{...path...}
    // Its structured-JSON twin is the CXS detail endpoint:
    //   GET https://{tenant}.wd{N}.myworkdayjobs.com/wday/cxs/{tenant}/{site}{externalPath}
    //   Accept: application/json
    // which returns jobPostingInfo.jobDescription (HTML). Without the Accept
    // header the SAME url serves the careers-page HTML shell instead, so the
    // header is what makes this trusted structured text rather than scraped
    // markup. We reconstruct the CXS url by parsing tenant/site/path out of the
    // apply url — the browser already sends job.url, so no extra payload field
    // is needed. Trusted:true because jobDescription is structured API text, the
    // same standard the gh/lever branches require before a number is parsed.
    if(job.ats === 'workday' && url){
      const m = url.match(/^https:\/\/([^.]+)\.(wd\d+)\.myworkdayjobs\.com\/([^\/]+)(\/job\/.+)$/i);
      if(m){
        const tenant = m[1], dc = m[2], site = m[3], path = m[4];
        const cxs = `https://${tenant}.${dc}.myworkdayjobs.com/wday/cxs/${tenant}/${site}${path}`;
        const r = await withTimeout(fetch(cxs, { headers: { 'Accept': 'application/json' } }), 7000);
        if(r.ok){
          const d = await r.json();
          const info = (d && d.jobPostingInfo) || {};
          const parts = [
            info.jobDescription || '',
            info.additionalLocations || '',
            info.jobRequisitionLocation && info.jobRequisitionLocation.descriptor || ''
          ];
          const text = stripHtml(parts.join(' '));
          if(text) return { text, trusted: true, raw: parts.join('\n') };
        }
      }
    }

    // Oracle Candidate Experience (Navy Federal, Providence, Northwell, Inova).
    // The apply URL looks like:
    //   https://{host}/hcmUI/CandidateExperience/en/sites/{site}/job/{id}
    // and the public requisition-details endpoint returns the full posting as
    // structured fields (spec 004). The list endpoint oracle.js uses has no
    // description, which is why these jobs were never scanned before.
    if(job.ats === 'orc' && url){
      const m = url.match(/^https:\/\/([^\/]+\.oraclecloud\.com)\/hcmUI\/CandidateExperience\/[a-z-]+\/sites\/([^\/]+)\/job\/(\d+)/i);
      if(m){
        const host = m[1], site = m[2], id = m[3];
        const api = `https://${host}/hcmRestApi/resources/latest/recruitingCEJobRequisitionDetails`
          + `?expand=all&onlyData=true&finder=ById;Id=%22${id}%22,siteNumber=${site}`;
        const r = await withTimeout(fetch(api, { headers: { 'REST-Framework-Version': '2', 'Accept': 'application/json' } }), 7000);
        if(r.ok){
          const d = await r.json();
          const it = (d && Array.isArray(d.items) && d.items[0]) || {};
          const parts = [it.ExternalDescriptionStr || '', it.ExternalResponsibilitiesStr || '', it.ExternalQualificationsStr || ''];
          const text = stripHtml(parts.join(' '));
          if(text) return { text, trusted: true, raw: parts.join('\n') };
        }
      }
    }

    // Fallback: fetch the public page and scan its raw text. Good enough for
    // the boolean drop/flag scans, NOT good enough to extract a number from.
    //
    // This is the one fetch here whose URL comes straight from the request
    // body, so it is the one that gets checked. A refused URL returns the
    // function's normal failure value, keeping the fail-soft invariant: one
    // bad job URL can never abort a search.
    const safe = safeFetchUrl(url);
    if(!safe){ return { text: '', trusted: false }; }
    const r = await withTimeout(fetch(safe), 7000);
    if(r.ok){
      const html = await r.text();
      return { text: stripHtml(html), trusted: false };
    }
  } catch(e){ /* ignore, treat as unknown */ }
  return { text: '', trusted: false };
}

// ---- Handler ----------------------------------------------------------------

export default async (request) => {
  const cors = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Content-Type": "application/json",
  };
  if(request.method === 'OPTIONS'){
    return new Response('', { status: 204, headers: cors });
  }

  try {
    const body = await request.json();
    const jobs = (body && Array.isArray(body.jobs)) ? body.jobs : [];
    // When the user has ticked "Work Authorization Requirements", the browser
    // sends checkSponsorship:true and a larger job list (all results, not just
    // suspicious titles). We raise the cap in that case so coverage is thorough.
    const checkSponsorship = !!(body && body.checkSponsorship);
    const cap = checkSponsorship ? 60 : 30;

    const toCheck = jobs.slice(0, cap);
    // How many the browser asked us to check but we didn't get to. The client
    // surfaces this: a student must be able to tell an unverified role from a
    // verified one, and silently truncating makes those two look identical.
    const skipped = Math.max(0, jobs.length - toCheck.length);

    const verdicts = {};      // id -> "drop" | "flag" | "ok"
    const sponsorship = {};   // id -> "available" | "none" | "unknown"
    const experience = {};    // id -> { minYears, preferred } | omitted if unscannable
    const eligibility = {};   // id -> scanEligibility() result | omitted if nothing found (spec 004)
    const BATCH = 8;
    for(let i = 0; i < toCheck.length; i += BATCH){
      const slice = toCheck.slice(i, i + BATCH);
      const results = await Promise.all(slice.map(async (job) => {
        const { text: desc, trusted, raw } = await fetchDescription(job);
        const verdict = desc ? scanDescription(desc) : 'ok';
        const sp = (checkSponsorship && desc) ? scanSponsorship(desc) : 'unknown';
        // Only parse a years-figure out of structured API text. See the note on
        // fetchDescription() for why scraped page text is excluded.
        const exp = (desc && trusted) ? experienceRequirement(desc) : null;
        // Eligibility flags, also trusted text only (spec 004).
        const el = (trusted && (raw || desc)) ? scanEligibility(raw || desc) : null;
        return { id: job.id, verdict, sp, exp, el };
      }));
      results.forEach(r => {
        if(r.id != null){
          verdicts[r.id] = r.verdict;
          if(checkSponsorship) sponsorship[r.id] = r.sp;
          if(r.exp) experience[r.id] = r.exp;
          if(hasEligibility(r.el)) eligibility[r.id] = r.el;
        }
      });
    }

    return new Response(JSON.stringify({
      ok: true, verdicts, sponsorship, experience, eligibility,
      scanned: toCheck.length, skipped
    }), { status: 200, headers: cors });
  } catch(err){
    // On any failure, return empty verdicts so the browser just shows everything
    // (fail-open: never hide jobs because the checker had a problem).
    return new Response(JSON.stringify({ ok: false, verdicts: {}, error: String(err && err.message || err) }), { status: 200, headers: cors });
  }
};

// Named export for the offline tests in tests/eligibility.test.js.
export { scanEligibility };
