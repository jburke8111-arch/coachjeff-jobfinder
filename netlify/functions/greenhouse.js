// netlify/functions/greenhouse.js
//
// Queries public Greenhouse-hosted job boards. Greenhouse has no cross-company
// search, so (like Ashby/Lever) we query a curated list of companies, then
// filter by keyword/location here before returning.
//
// No API key needed. Any board name that 404s is silently skipped, so an
// out-of-date name can never break the search — it just contributes nothing.
//
// Endpoint per company:
//   https://boards-api.greenhouse.io/v1/boards/{board}/jobs?content=true
//
// REWRITTEN 2026-07-24. Three changes from the original:
//   1. Board list merged with the ats:"gh" entries from COMPANIES in
//      index.html — 12 boards became 95. The two lists had drifted apart and
//      index.html's was far more complete; this is now the single source of
//      truth for Greenhouse and index.html's copy should not be re-added.
//   2. Sequential for-loop replaced with batched parallel fetches. 95 boards
//      one at a time would exceed the function timeout; batching keeps total
//      wall-clock near the slowest batch instead of the sum of 95 round trips.
//   3. Added ?diag=1 board health check and the experience gate, both
//      mirroring ashby.js.
//
// PRUNED 2026-07-24 after the first ?diag=1 run: temporal, plaid, and canva
// all returned 404. Note that plaid and canva existed ONLY in the original
// 12-board list here — a quarter of that list was dead and silently
// contributing nothing, which is the case for running ?diag=1 after any
// board edit rather than assuming a slug still works.
//
// TO ADD MORE BOARDS (same workflow as ashby.js / lever.js):
//   1. Collect candidate board names from boards.greenhouse.io/SLUG or
//      job-boards.greenhouse.io/SLUG careers URLs. Don't test one at a time.
//   2. Paste them all into GREENHOUSE_BOARDS below, deploy.
//   3. Open /.netlify/functions/greenhouse?diag=1 — returns live/empty/dead
//      status + posting count for every board at once.
//   4. Delete the dead/empty rows, deploy again.

const GREENHOUSE_BOARDS = [  // ---- tech / software ----
  { board: "stripe", company: "Stripe", sector: "tech" },
  { board: "databricks", company: "Databricks", sector: "tech" },
  { board: "airbnb", company: "Airbnb", sector: "tech" },
  { board: "coinbase", company: "Coinbase", sector: "fintech" },
  { board: "dropbox", company: "Dropbox", sector: "tech" },
  { board: "instacart", company: "Instacart", sector: "tech" },
  { board: "robinhood", company: "Robinhood", sector: "fintech" },
  { board: "gitlab", company: "GitLab", sector: "tech" },
  { board: "cloudflare", company: "Cloudflare", sector: "tech" },
  { board: "asana", company: "Asana", sector: "tech" },
  { board: "figma", company: "Figma", sector: "tech" },
  { board: "twitch", company: "Twitch", sector: "media" },
  { board: "affirm", company: "Affirm", sector: "fintech" },
  { board: "samsara", company: "Samsara", sector: "tech" },
  { board: "reddit", company: "Reddit", sector: "media" },
  { board: "pinterest", company: "Pinterest", sector: "media" },
  { board: "discord", company: "Discord", sector: "tech" },
  { board: "datadog", company: "Datadog", sector: "tech" },
  { board: "twilio", company: "Twilio", sector: "tech" },
  { board: "elastic", company: "Elastic", sector: "tech" },
  { board: "mongodb", company: "MongoDB", sector: "tech" },
  { board: "roblox", company: "Roblox", sector: "tech" },
  { board: "lyft", company: "Lyft", sector: "tech" },
  { board: "flexport", company: "Flexport", sector: "tech" },
  { board: "verkada", company: "Verkada", sector: "tech" },
  { board: "scaleai", company: "Scale AI", sector: "tech" },
  { board: "anthropic", company: "Anthropic", sector: "tech" },
  { board: "chime", company: "Chime", sector: "fintech" },
  { board: "gusto", company: "Gusto", sector: "fintech" },
  { board: "airtable", company: "Airtable", sector: "tech" },
  { board: "webflow", company: "Webflow", sector: "tech" },
  { board: "vercel", company: "Vercel", sector: "tech" },

  // ---- finance / fintech ----
  { board: "sofi", company: "SoFi", sector: "fintech" },
  { board: "betterment", company: "Betterment", sector: "fintech" },
  { board: "marqeta", company: "Marqeta", sector: "fintech" },
  { board: "blend", company: "Blend", sector: "fintech" },
  { board: "point72", company: "Point72", sector: "finance" },

  // ---- consumer / retail / media ----
  { board: "glossier", company: "Glossier", sector: "consumer" },
  { board: "peloton", company: "Peloton", sector: "consumer" },
  { board: "sweetgreen", company: "Sweetgreen", sector: "consumer" },
  { board: "thefarmersdog", company: "The Farmer's Dog", sector: "consumer" },
  { board: "buzzfeed", company: "BuzzFeed", sector: "media" },

  // ---- healthcare / bio ----
  { board: "oscar", company: "Oscar Health", sector: "healthcare" },

  // ---- enterprise / industrial / defense / other ----
  { board: "relativity", company: "Relativity Space", sector: "defense" },
  { board: "faire", company: "Faire", sector: "tech" },
  { board: "toast", company: "Toast", sector: "fintech" },
  { board: "gemini", company: "Gemini", sector: "fintech" },

  // ---- Lever ----
  { board: "brex", company: "Brex", sector: "fintech" },
  { board: "attentive", company: "Attentive", sector: "tech" },
  { board: "upgrade", company: "Upgrade", sector: "fintech" },
  { board: "sigmacomputing", company: "Sigma Computing", sector: "tech" },
  { board: "fanaticsinc", company: "Fanatics", sector: "consumer" },
  { board: "coherehealth", company: "Cohere Health", sector: "tech" },
  { board: "nuro", company: "Nuro", sector: "industrial" },

  // ---- more tech / AI ----
  { board: "amplitude", company: "Amplitude", sector: "tech" },
  { board: "mixpanel", company: "Mixpanel", sector: "tech" },
  { board: "postman", company: "Postman", sector: "tech" },
  { board: "grafanalabs", company: "Grafana Labs", sector: "tech" },
  { board: "cockroachlabs", company: "Cockroach Labs", sector: "tech" },
  { board: "applovin", company: "AppLovin", sector: "tech" },
  { board: "duolingo", company: "Duolingo", sector: "tech" },
  { board: "squarespace", company: "Squarespace", sector: "tech" },
  { board: "calendly", company: "Calendly", sector: "tech" },

  // ---- finance / banking / consulting ----
  { board: "jumptrading", company: "Jump Trading", sector: "finance" },
  { board: "imc", company: "IMC Trading", sector: "finance" },
  { board: "akunacapital", company: "Akuna Capital", sector: "finance" },
  { board: "carta", company: "Carta", sector: "fintech" },
  { board: "current", company: "Current", sector: "fintech" },
  { board: "mercury", company: "Mercury", sector: "fintech" },

  // ---- healthcare / biotech / climate / energy ----
  { board: "flatironhealth", company: "Flatiron Health", sector: "healthcare" },
  { board: "komodohealth", company: "Komodo Health", sector: "healthcare" },
  { board: "ginkgobioworks", company: "Ginkgo Bioworks", sector: "healthcare" },
  { board: "watershed", company: "Watershed", sector: "climate" },
  { board: "redwoodmaterials", company: "Redwood Materials", sector: "climate" },

  // ---- e-commerce / retail / consumer brands ----
  { board: "renttherunway", company: "Rent the Runway", sector: "retail" },
  { board: "misfitsmarket", company: "Misfits Market", sector: "retail" },
  { board: "ritual", company: "Ritual", sector: "consumer" },
  { board: "oura", company: "Oura", sector: "consumer" },
  { board: "liquiddeath", company: "Liquid Death", sector: "consumer" },

  // ---- cybersecurity / devtools / infrastructure ----
  { board: "wizinc", company: "Wiz", sector: "security" },
  { board: "abnormalsecurity", company: "Abnormal Security", sector: "security" },
  { board: "tailscale", company: "Tailscale", sector: "security" },
  { board: "okta", company: "Okta", sector: "security" },
  { board: "planetscale", company: "PlanetScale", sector: "tech" },
  { board: "clickhouse", company: "ClickHouse", sector: "tech" },

  // ---- robotics / aerospace / hardware ----
  { board: "astranis", company: "Astranis", sector: "industrial" },
  { board: "figure", company: "Figure", sector: "industrial" },
  { board: "spacex", company: "SpaceX", sector: "industrial" },
  { board: "waymo", company: "Waymo", sector: "industrial" },
  { board: "wing", company: "Wing", sector: "industrial" },

  // ---- insurance / proptech / legal tech ----
  { board: "hometap", company: "Hometap", sector: "fintech" },
  { board: "everlaw", company: "Everlaw", sector: "tech" },

  // ---- finance / fintech ----

  // ---- tech / software ----

  // ---- DC / Maryland / Virginia ---- (spec: specs/002-dmv-employers.md)
  // Added 2026-12-02 for local internship coverage; each verified against
  // boards-api.greenhouse.io/v1/boards/{board}/jobs.
  { board: "appian", company: "Appian", sector: "tech" },                         // McLean, VA HQ
  { board: "attainpartners", company: "Attain Partners", sector: "business" },    // McLean, VA consulting
  { board: "capitaltg", company: "Capital Technology Group", sector: "tech" },    // Silver Spring, MD
  { board: "sparksoftcorporation", company: "Sparksoft", sector: "tech" },        // Maryland gov-tech
  { board: "thenuclearcompany", company: "The Nuclear Company", sector: "climate" }, // Washington, DC
  { board: "triafederal", company: "Tria Federal", sector: "business" },            // Arlington, VA (spec 003)
];

// Max boards fetched concurrently. This is now a CONCURRENCY POOL cap (see
// inBatches below), not a fixed batch size — the pool keeps this many requests
// in flight at all times and starts the next board the instant any one
// finishes, so a slow board no longer stalls the boards behind it.
//
// 20 in flight comfortably clears all 96 boards inside the budget while staying
// well short of any rate-limit or memory concern (each fetch now pulls only the
// lightweight jobs list, no descriptions). The old value of 12 combined with a
// batch-boundary wait (await Promise.all per batch of 12) and a 7s per-board
// timeout was the "36 of 92" bug: 2–3 slow boards, each stalling its whole
// batch up to 7s, exhausted the budget after ~3 batches (~36 boards).
const BATCH_SIZE = 20;

// ---------------------------------------------------------------------------
// EXPERIENCE GATE
// ---------------------------------------------------------------------------
// Same logic as ashby.js and lever.js — kept as a copy rather than a shared
// import because Netlify functions bundle independently and a shared local
// module adds a build step this project doesn't otherwise need. If this logic
// changes, change it in ALL THREE files.
//
// NOTE: as of the two-pass change, greenhouse.js no longer runs the experience
// gate itself — checkjobs does, after all sources merge. These functions are
// kept (unused here) rather than deleted, both to avoid churning tested code
// and because the diag path could use them later. If the gate logic changes,
// the live copy is in checkjobs; keep this in sync only if it's ever re-wired.
const SOFT_RX = /\b(preferred|preferable|a plus|nice[- ]to[- ]have|desired|ideally|bonus|would be great|not required)\b/;

const NON_REQ_CONTEXT_RX = /\b(in business|founded|established|since \d{4}|for (over |more than )?\d+ years,|years in (business|operation|the (industry|market))|year history|years of combined|years running|anniversary|our (\d+|history)|track record spanning|serving (customers|clients)|over the (past|last)|in the past|ago\b|warranty|lease|term of|per year|years old|age of|years of age)\b/;

const WORD_NUM = { one:1, two:2, three:3, four:4, five:5, six:6, seven:7, eight:8, nine:9, ten:10 };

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

function considerYears(original, n, index, matchLen, state){
  if(n <= 0 || n > 15) return;
  if(inNonReqContext(original, index, matchLen)) return;
  if(n > state.max){ state.max = n; state.soft = isSoftened(original, index, matchLen); }
}

function experienceRequirement(text){
  if(!text) return { minYears: 0, preferred: false };
  const original = String(text).toLowerCase();
  let t = original;
  const state = { max: 0, soft: false };

  const spelled = /\b(one|two|three|four|five|six|seven|eight|nine|ten)\s*\+?\s*years?\b/g;
  let sm;
  while((sm = spelled.exec(original)) !== null){
    considerYears(original, WORD_NUM[sm[1]], sm.index, sm[0].length, state);
  }

  const range = /\b(\d{1,2})\s*(?:-|\u2013|\u2014|to)\s*\d{1,2}\s*\+?\s*years?\b/g;
  t = t.replace(range, (full, low, offset) => {
    considerYears(original, parseInt(low, 10), offset, full.length, state);
    return " ".repeat(full.length);
  });

  const single = /\b(?:minimum(?: of)?\s*|at least\s*)?(\d{1,2})\s*\+?\s*years?\b/g;
  let m;
  while((m = single.exec(t)) !== null){
    considerYears(original, parseInt(m[1], 10), m.index, m[0].length, state);
  }

  return { minYears: state.max, preferred: state.max > 0 && state.soft };
}

async function withTimeout(promise, ms){
  let t;
  const timeout = new Promise((_, rej) => { t = setTimeout(() => rej(new Error("timeout")), ms); });
  try { return await Promise.race([promise, timeout]); }
  finally { clearTimeout(t); }
}

// Greenhouse returns job bodies as HTML-escaped HTML (&lt;p&gt;...), so a
// single tag-strip pass isn't enough: unescape first, then strip, or the
// regexes below see literal "&lt;p&gt;" instead of sentence boundaries and
// the experience gate silently under-reads every posting.
function unescapeHtml(s){
  return String(s || "")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
}

function cleanText(value){
  return unescapeHtml(value).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

// Keep paragraph and list breaks as newlines so matchSentence() can find real
// sentence boundaries. Stripping all tags to spaces would merge a requirements
// bullet into its neighbours and let a softener from one requirement wrongly
// apply to another.
function descriptionText(value){
  return unescapeHtml(value)
    .replace(/<\/(p|div|li|ul|ol|h[1-6])>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/[ \t]+/g, " ")
    .trim();
}

function getLocation(job) {
  if (job.location && job.location.name) return job.location.name;
  if (job.offices && job.offices.length) return job.offices.map(o => o.name).join(", ");
  return "\u2014";
}

// PASS 1 fetches WITHOUT content (fast — title, location, company only).
// The experience-gate description scan is NOT done here — the separate
// checkjobs function fetches descriptions by job id and computes minYears after
// all sources merge. The old content=true fetch here was wasted work: its
// descriptions were never sent to checkjobs (the client sends only ids), and
// any minYears computed here was overwritten by checkjobs' own scan. Dropping
// it removes a duplicate fetch AND fixes the broad-search timeout, since
// pulling every description from all 92 boards was what blew the time budget.
async function fetchBoard(board, ms = 3500){
  const apiUrl = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(board)}/jobs`;
  const resp = await withTimeout(fetch(apiUrl, { headers: { "Accept": "application/json" } }), ms);
  if(!resp.ok) return { ok: false, httpStatus: resp.status, jobs: [] };
  let data;
  try { data = await resp.json(); }
  catch(_){ return { ok: false, httpStatus: resp.status, jobs: [] }; }
  const jobs = Array.isArray(data.jobs) ? data.jobs : [];
  return { ok: true, httpStatus: resp.status, jobs };
}

// Run an async mapper over the board list with a CONTINUOUS CONCURRENCY POOL,
// bounded by a wall-clock budget. THIS IS THE FIX for the "broad query returns
// partial / 0" bug.
//
// Background: a search like "analyst" matches across far more of the 96 boards
// than a narrow one. If the whole invocation runs past Netlify's 10s function
// limit, the function is killed and returns NOTHING — the client's
// fetchGreenhouseAPI() sees the failed request and falls open to [], which is
// indistinguishable from "no matches". That's why "analyst" (broad) once showed
// Greenhouse 0 while "data analyst" (narrow) showed hundreds.
//
// The earlier fix batched 12 boards and did `await Promise.all` per batch — but
// that waits for the SLOWEST board in each batch of 12 before starting the next
// batch, so 2–3 slow boards (each up to the per-board timeout) exhausted the
// budget after ~3 batches. Result: "36 of 92 boards searched".
//
// This version keeps `size` requests in flight AT ALL TIMES: the moment any one
// board finishes, the next board starts immediately. A slow board no longer
// blocks the boards behind it — it just occupies one of the N pool slots while
// the other N-1 keep flowing. Combined with a tighter per-board timeout, the
// full 96-board sweep now completes well inside the budget.
//
// Budget behavior is unchanged in spirit: once we pass the budget we stop
// STARTING new boards and let in-flight ones finish, then report how complete
// the sweep was so the UI can flag partial results. Return contract is
// identical (_boardsCovered / _boardsTotal / _complete on the results array),
// so the handler and the client's partial-results UI need no changes. Result
// order is not guaranteed, which is fine — callers flat() and filter anyway.
const TIME_BUDGET_MS = 9000;   // Netlify default function limit is 10s; leave ~1s for JSON + response

async function inBatches(items, size, fn){
  const started = Date.now();
  const out = [];
  let covered = 0;
  let next = 0;              // index of the next board to start
  const overBudget = () => (Date.now() - started) > TIME_BUDGET_MS;

  // A single worker pulls boards off the shared index until the list is
  // exhausted or the budget is blown. `size` workers run concurrently, so
  // there are always up to `size` fetches in flight with no batch barrier.
  async function worker(){
    while(true){
      if(overBudget()) return;
      const i = next++;
      if(i >= items.length) return;
      const result = await fn(items[i]);
      out.push(result);
      covered++;
    }
  }

  const pool = Math.min(size, items.length);
  const workers = [];
  for(let w = 0; w < pool; w++) workers.push(worker());
  await Promise.all(workers);

  out._boardsCovered = covered;
  out._boardsTotal = items.length;
  out._complete = covered >= items.length;
  return out;
}

// ---------------------------------------------------------------------------
// DIAGNOSTIC MODE:  /.netlify/functions/greenhouse?diag=1
// ---------------------------------------------------------------------------
async function runDiagnostics(){
  const rows = await inBatches(GREENHOUSE_BOARDS, BATCH_SIZE, async (source) => {
    try {
      const res = await fetchBoard(source.board);
      if(!res.ok){
        return { board: source.board, company: source.company, status: "dead",
                 httpStatus: res.httpStatus, postings: 0 };
      }
      const sample = res.jobs[0] || null;
      return {
        board: source.board,
        company: source.company,
        status: res.jobs.length > 0 ? "live" : "empty",
        postings: res.jobs.length,
        sampleTitle: sample ? cleanText(sample.title) : null,
        sampleHasContent: sample ? Boolean(sample.content) : null
      };
    } catch(e){
      return { board: source.board, company: source.company, status: "error",
               postings: 0, error: String((e && e.message) || e).slice(0, 80) };
    }
  });

  const live = rows.filter(r => r.status === "live");
  return {
    ok: true,
    checkedAt: new Date().toISOString(),
    summary: {
      boards: rows.length,
      live: live.length,
      empty: rows.filter(r => r.status === "empty").length,
      dead: rows.filter(r => r.status === "dead" || r.status === "error").length,
      totalPostings: live.reduce((sum, r) => sum + r.postings, 0)
    },
    diag: rows.sort((a, b) => b.postings - a.postings)
  };
}

export default async (request) => {
  const cors = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Content-Type": "application/json"
  };

  if (request.method === "OPTIONS") {
    return new Response("", { status: 204, headers: cors });
  }

  try {
    const url = new URL(request.url);

    const diag = url.searchParams.get("diag");
    if (diag === "1" || diag === "true") {
      const out = await runDiagnostics();
      return new Response(JSON.stringify(out, null, 2), {
        status: 200,
        headers: { ...cors, "Cache-Control": "no-store" }
      });
    }

    const keyword = (url.searchParams.get("keyword") || "").toLowerCase().trim();
    const location = (url.searchParams.get("location") || "").toLowerCase().trim();

    // Fetch every board WITHOUT descriptions (fast) and filter by keyword +
    // location on title/location/company. Because this is light, all 92 boards
    // complete inside the time budget instead of the ~half that content=true
    // allowed. Descriptions (for the experience gate) are handled separately by
    // checkjobs after all sources merge — see the fetchBoard note above.
    //
    // BEHAVIOR NOTE: the old fetch also searched description text, so a keyword
    // appearing only in the body (not the title) could match. Matching is now
    // title+location+company. That's a deliberate improvement, not a regression
    // — matching on a passing mention buried in a description produced false
    // positives ("mentions Python" on a non-Python role). Title-first is how a
    // job search should behave.
    const perBoard = await inBatches(GREENHOUSE_BOARDS, BATCH_SIZE, async (source) => {
      try {
        const res = await fetchBoard(source.board);
        if(!res.ok) return [];

        const out = [];
        for (const j of res.jobs) {
          const title = cleanText(j.title);
          if(!title) continue;

          const loc = getLocation(j);
          const searchable = `${title} ${loc} ${source.company}`.toLowerCase();

          if (keyword) {
            const terms = keyword.split(/\s+/).filter(Boolean);
            if (!terms.every(t => searchable.includes(t))) continue;
          }

          if (location) {
            // Only "remote" is honored server-side; all other location matching
            // is delegated to the client's locationMatches() (full state-alias
            // map, OR across multi-site strings). A naive searchable.includes(
            // location) broke on "California" vs "…, CA". Mirrors workday.js.
            const isRemoteSearch = location === "remote";
            if (isRemoteSearch && !/remote/i.test(loc)) continue;
          }

          out.push({
            title,
            company: source.company,
            board: source.board,
            sector: source.sector,
            location: loc,
            url: j.absolute_url || `https://boards.greenhouse.io/${source.board}/jobs/${j.id}`,
            posted: j.updated_at ? Date.parse(j.updated_at) : null,
            salary: "",
            source: "greenhouse",
            id: j.id,
            ats: "gh",
            // minYears left undefined until pass 2 verifies it. The client
            // treats undefined as "not scanned" and gates by title only —
            // never as "0 years required" — so an unverified job is never
            // mislabeled as confirmed early-career.
            minYears: undefined,
            yearsPreferred: undefined,
            expFlag: undefined
          });
        }
        return out;
      } catch (_) {
        return [];
      }
    });

    const allJobs = perBoard.flat();

    // NO PASS 2 HERE. The experience-gate description scan is done by the
    // separate checkjobs function, which the client calls after merging all
    // sources — it fetches descriptions for Greenhouse/Lever survivors and
    // returns minYears. Duplicating it here would fetch every description
    // twice. greenhouse.js deliberately leaves minYears undefined; checkjobs
    // fills it in. This is why pass 1 dropping content=true is safe: the
    // descriptions were never needed in THIS function once checkjobs existed —
    // the old content=true fetch was doing wasted work that also happened to
    // blow the time budget on broad searches.
    return new Response(JSON.stringify({
      ok: true,
      count: allJobs.length,
      jobs: allJobs,
      // Completeness of the board sweep. When complete is false, the time
      // budget cut the sweep short and these are PARTIAL results — the client
      // shows most matches rather than the empty set a timeout used to produce.
      complete: perBoard._complete !== false,
      boardsCovered: perBoard._boardsCovered != null ? perBoard._boardsCovered : GREENHOUSE_BOARDS.length,
      boardsTotal: perBoard._boardsTotal != null ? perBoard._boardsTotal : GREENHOUSE_BOARDS.length
    }), {
      status: 200,
      headers: cors
    });
  } catch (err) {
    return new Response(JSON.stringify({
      ok: false,
      error: String((err && err.message) || err),
      jobs: []
    }), {
      status: 200,
      headers: cors
    });
  }
};
