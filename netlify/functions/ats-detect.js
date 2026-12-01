// netlify/functions/ats-detect.js
//
// Deep-probe ATS detection. The browser-side URL match in ats-tools.html
// catches ATSs that wear their identity in the hostname (Workday, Greenhouse,
// Lever, Ashby, SmartRecruiters). This function handles the harder case: custom
// careers front ends (jobs.company.com, careers.company.com) that HIDE the
// underlying ATS. We fetch the page server-side and scan its HTML, headers, and
// — crucially — its "Apply" links for fingerprints, because a custom site
// almost always links out to the real ATS on apply (Dell -> oraclecloud.com,
// Schwab -> icims.com). This is the manual DevTools check, automated.
//
// Returns { key, sampleUrl } where key is the detected ATS (matching the
// registry in ats-tools.html) or null. sampleUrl is any matching ATS link found
// (lets the page parse Workday coordinates from it). Never throws — returns
// { key:null } on any failure so the UI degrades gracefully.

// Order matters: check the most specific / most "hidden-behind-custom" tells.
// Each fingerprint is matched against the page text (lowercased).
const FINGERPRINTS = [
  { key:'workday',        tells:['myworkdayjobs.com','/wday/cxs/'] },
  { key:'oracle',         tells:['/hcmui/candidateexperience','oraclecloud.com','hcmrestapi'] },
  { key:'icims',          tells:['.icims.com','icims.com'] },
  { key:'phenom',         tells:['phenompeople.com','phenom.com','/global/en/'] },
  { key:'successfactors', tells:['successfactors.com','sapsf.com','jobs2web.com','rmkcdn'] },
  { key:'taleo',          tells:['taleo.net'] },
  { key:'brassring',      tells:['brassring.com','kenexa'] },
  { key:'greenhouse',     tells:['greenhouse.io','grnhse'] },
  { key:'lever',          tells:['jobs.lever.co','lever.co'] },
  { key:'ashby',          tells:['ashbyhq.com'] },
  { key:'smartrecruiters',tells:['smartrecruiters.com'] },
];

// ---- Access gate ------------------------------------------------------------
//
// This function fetches an arbitrary URL on request. Ungated, that is a free
// HTTP client billed to this Netlify account, with the traffic appearing to
// originate from this site. The token plus a Referer check keeps automated
// scanners out: they find endpoints like this by fuzzing parameter names
// (?url=, ?target=, ?u=), and they do not guess tokens.
//
// Be honest about what this is. The token is committed to a public repo, so it
// deters bots, not a person who reads the source. Deliberately NOT done here:
// no rate limiting (Netlify functions are per-invocation, so an in-process
// counter resets constantly and only looks like a limit), and no redirect or
// DNS address checking (a fingerprint only matches on an ATS domain, so a
// private address can never fill the reply).
// See specs/002-close-the-open-proxy-in-ats-detect.md.
//
// Rotating the token means editing it HERE and in ats-tools.html.
const PROBE_TOKEN = '15ab39b33525fb49';

const SITE_HOST = 'coachjeff-jobfinder.netlify.app';

const MAX_BODY = 1048576;   // 1 MB. Fingerprints sit far above this.

// Accept probes from this site only. Netlify deploy previews and branch
// deploys arrive as deploy-preview-7--coachjeff-jobfinder.netlify.app;
// localhost is `netlify dev`.
//
// THIS DEPENDS ON THE BROWSER SENDING A Referer. If a `Referrer-Policy:
// no-referrer` response header is ever added to this site, the header goes
// away and the operator's own Probe button starts returning 403 — this
// function is where to look when that happens. The browser default
// (strict-origin-when-cross-origin) and `same-origin` both work fine.
function isOwnReferer(ref){
  if(!ref) return false;
  let h;
  try { h = new URL(String(ref)).hostname.toLowerCase(); }
  catch(e){ return false; }
  if(h === SITE_HOST) return true;
  if(h.endsWith('--' + SITE_HOST)) return true;
  return h === 'localhost' || h === '127.0.0.1';
}

// Netlify lowercases event.headers keys, but a local proxy or a future runtime
// need not, and a case-sensitive read would 403 every probe.
function headerLookup(headers, name){
  const want = String(name).toLowerCase();
  const h = headers || {};
  for(const k of Object.keys(h)){
    if(k.toLowerCase() === want) return h[k];
  }
  return '';
}

// ---- URL safety -------------------------------------------------------------
// Shared with checkjobs.js and anything else that fetches a URL it did not
// build itself. One copy lives in _lib/urlsafe.js so the two cannot drift.
const { safeFetchUrl } = require('./_lib/urlsafe.js');

// Read a response body but stop at `max` bytes, so a hostile or merely huge
// page cannot be pulled down in full.
async function readCapped(resp, max){
  if(!resp.body || typeof resp.body.getReader !== 'function'){
    // Runtime without a readable stream: this does not save the download, but
    // it does bound what we scan.
    return (await resp.text()).slice(0, max);
  }
  const reader = resp.body.getReader();
  const dec = new TextDecoder('utf-8');
  let out = '', n = 0;
  while(n < max){
    const { done, value } = await reader.read();
    if(done) break;
    n += value.length;
    out += dec.decode(value, { stream:true });
  }
  try { await reader.cancel(); } catch(e){}
  return out.slice(0, max);
}

exports.handler = async function(event){
  const qs = event.queryStringParameters || {};

  // Gate first. No work, and above all no fetch, for an ungated caller. Both
  // failures return the same body — the response does not say which check
  // failed.
  if(qs.k !== PROBE_TOKEN || !isOwnReferer(headerLookup(event.headers, 'referer'))){
    return json(403, { key:null, error:'forbidden' }, 'no-store');
  }

  // Refuses a non-http(s) scheme and a private address literal alike. Both are
  // operator input errors and get the same answer, so one call is enough.
  const url = safeFetchUrl(qs.url);
  if(!url){ return json(400, { key:null, error:'bad url' }, 'no-store'); }

  try {
    const resp = await fetch(url, {
      redirect:'follow',
      headers:{
        'User-Agent':'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept':'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language':'en-US,en;q=0.9'
      }
    });

    // Fingerprints can live in the final redirected URL, response headers
    // (CSP often lists the ATS domain), or the page body.
    const finalUrl = (resp.url || url).toLowerCase();
    const csp = (resp.headers.get('content-security-policy') || '').toLowerCase();
    let body = '';
    try { body = (await readCapped(resp, MAX_BODY)).toLowerCase(); } catch(e){}

    const haystack = finalUrl + '\n' + csp + '\n' + body;

    for(const fp of FINGERPRINTS){
      const hit = fp.tells.find(t => haystack.includes(t));
      if(hit){
        // Try to pull a sample matching URL out of the body so the client can
        // parse coordinates (esp. Workday tenant/wd/site).
        const sampleUrl = findSampleUrl(body, hit) || (finalUrl.includes(hit) ? finalUrl : '');
        return json(200, { key:fp.key, matchedOn:hit, sampleUrl });
      }
    }
    return json(200, { key:null });
  } catch(e){
    return json(200, { key:null, error:String(e && e.message) });
  }
};

// Find a full URL in the body that contains the matched tell, so the client can
// parse it (e.g. a myworkdayjobs.com apply link -> tenant/wd/site).
function findSampleUrl(body, tell){
  try {
    const re = new RegExp('https?:\\/\\/[^"\'\\s<>]*' + tell.replace(/[.*+?^${}()|[\]\\]/g,'\\$&') + '[^"\'\\s<>]*','i');
    const m = body.match(re);
    return m ? m[0] : '';
  } catch(e){ return ''; }
}

function json(statusCode, obj, cache){
  return {
    statusCode,
    headers:{
      'Content-Type':'application/json',
      'Cache-Control': cache || 'public, max-age=600'
    },
    body: JSON.stringify(obj)
  };
}
