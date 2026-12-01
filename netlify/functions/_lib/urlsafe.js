// netlify/functions/_lib/urlsafe.js
//
// URL checks shared by every function that fetches a URL it did not build
// itself. One copy, deliberately: this logic used to be duplicated in
// ats-detect.js and checkjobs.js, where a fix to one and not the other would
// have drifted silently.
//
// Written in CommonJS because that is the form BOTH Netlify function styles
// can load. The old-style functions `require` it; the new-style ones `import`
// it. Verified against `netlify dev` with one function of each style.
//
// Files in netlify/functions/_lib/ are shared code, not endpoints — Netlify
// does not publish them (a request to /_lib/urlsafe returns 404, checked).
//
// What these checks are and are not:
//
//   They refuse address LITERALS only. There is no DNS resolution and no
//   redirect inspection, so a hostname that resolves to a private address, or
//   a public URL that redirects to one, still gets fetched. That is a
//   deliberate limit, not an oversight — the callers return verdicts and
//   fingerprints, never page text, so a private address has no channel to leak
//   back through. See specs/006-close-the-open-proxy-in-ats-detect.md.

'use strict';

// RFC1918 and the other ranges that point back inside a private network.
const PRIVATE_IPV4_RX = [
  /^127\./,                                     // loopback
  /^10\./,                                      // RFC1918
  /^192\.168\./,                                // RFC1918
  /^172\.(1[6-9]|2\d|3[01])\./,                 // RFC1918
  /^169\.254\./,                                // link-local, incl. the
                                                // 169.254.169.254 metadata address
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./,   // carrier-grade NAT
  /^0\./,                                       // unspecified / this-network
];

/**
 * True if `host` is an address literal pointing somewhere private, or a
 * localhost name. A real hostname returns false — there is nothing to
 * range-check in a name.
 *
 * @param {string} host  a URL's hostname (IPv6 may arrive bracketed)
 * @returns {boolean}
 */
function isPrivateHost(host){
  const h = String(host == null ? '' : host).toLowerCase()
    .replace(/^\[/, '').replace(/\]$/, '');
  if(!h) return true;
  if(h === 'localhost' || h.endsWith('.localhost')) return true;
  // IPv6 literal. Checked only for hosts that actually contain a colon, so a
  // real hostname like fcbarcelona.com is not mistaken for fc00::/7.
  if(h.includes(':')){
    if(h === '::' || h === '::1') return true;
    return /^(fe[89ab]|f[cd])/.test(h);
  }
  // A name, not an address literal — nothing to range-check.
  if(!/^\d{1,3}(\.\d{1,3}){3}$/.test(h)) return false;
  return PRIVATE_IPV4_RX.some(rx => rx.test(h));
}

/**
 * Turn a URL string into a fetchable http(s) URL, or null if it is not one.
 *
 * A bare host gets https:// prepended, because that is how URLs get typed into
 * ats-tools.html. Any other scheme is REFUSED, not rewritten: the original code
 * turned file:///etc/passwd into the nonsense https://file:///etc/passwd, which
 * failed at fetch by accident rather than by design.
 *
 * @param {*} raw
 * @returns {string|null}
 */
function normalizeProbeUrl(raw){
  let s = String(raw == null ? '' : raw).trim();
  if(!s) return null;
  // A scheme never contains a dot, so example.com:8080 is a host, not a scheme.
  if(/^[a-z][a-z0-9+-]*:/i.test(s)){
    if(!/^https?:/i.test(s)) return null;
  } else {
    s = 'https://' + s;
  }
  try {
    const u = new URL(s);
    if(u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if(!u.hostname) return null;
  } catch(e){ return null; }
  return s;
}

/**
 * Both checks together: the normalized URL if it is safe to fetch, else null.
 * Callers that have no reason to tell "bad scheme" apart from "private
 * address" should use this and skip the two above.
 *
 * @param {*} raw
 * @returns {string|null}
 */
function safeFetchUrl(raw){
  const s = normalizeProbeUrl(raw);
  if(!s) return null;
  try {
    if(isPrivateHost(new URL(s).hostname)) return null;
  } catch(e){ return null; }
  return s;
}

module.exports = { isPrivateHost, normalizeProbeUrl, safeFetchUrl, PRIVATE_IPV4_RX };
