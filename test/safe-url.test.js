/* test/safe-url.test.js — spec 005, "Reject unsafe job URLs before they reach
 * an href" (specs/005-reject-unsafe-job-urls.md).
 *
 * Every assertion here is one of that spec's "Done when" conditions. The spec
 * is the checklist; this file is the automation of it.
 *
 * The attack these guard against: a URL whose scheme is `javascript:` executes
 * script when the link is clicked. esc() cannot prevent it — there is no
 * character in `javascript:alert(1)` for it to escape. Two ways in: a job API
 * returning a hostile url, and a crafted ?saved= backup link writing one into
 * localStorage, where it persists and renders on every later visit.
 */

'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { loadApp, makeEl } = require('./harness.js');

const SAVED_JOBS_KEY = 'coachJeffSavedJobs';   // jobfinder-storage.js:274

/* One load is enough for the pure helpers. Tests that need their own DOM or
   their own localStorage call loadApp() themselves. */
const app = loadApp();

describe('safeUrl() — the HTML-context helper', () => {

  test('passes http and https through unchanged', () => {
    assert.equal(app.safeUrl('https://boards.greenhouse.io/acme/jobs/1'),
                 'https://boards.greenhouse.io/acme/jobs/1');
    assert.equal(app.safeUrl('http://example.com/x'), 'http://example.com/x');
  });

  test('rejects executable schemes', () => {
    for (const u of [
      'javascript:alert(1)',
      'JaVaScRiPt:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'vbscript:msgbox(1)',
      'file:///etc/passwd',
    ]) assert.equal(app.safeUrl(u), '#', `should reject: ${u}`);
  });

  test('rejects schemes hidden behind whitespace the URL parser strips', () => {
    assert.equal(app.safeUrl(' javascript:alert(1)'), '#');
    assert.equal(app.safeUrl('java\nscript:alert(1)'), '#');
    assert.equal(app.safeUrl('\tjavascript:alert(1)'), '#');
  });

  test('rejects an attribute breakout attempt', () => {
    assert.equal(app.safeUrl('" onmouseover="alert(1)'), '#');
  });

  test('rejects relative and scheme-relative URLs rather than resolving them', () => {
    /* No base is passed to new URL, deliberately. With one, "admin/delete"
       would resolve against our own origin and render as a live link to this
       site disguised as an employer page. Job URLs are always absolute. */
    assert.equal(app.safeUrl('admin/delete'), '#');
    assert.equal(app.safeUrl('/admin/delete'), '#');
    assert.equal(app.safeUrl('//evil.test/x'), '#');
  });

  test('rejects empty and non-string input without throwing', () => {
    assert.equal(app.safeUrl(''), '#');
    assert.equal(app.safeUrl(undefined), '#');
    assert.equal(app.safeUrl(null), '#');
    assert.equal(app.safeUrl({}), '#');
    assert.equal(app.safeUrl(0), '#');
  });

  test('escapes & for HTML attribute context', () => {
    /* `&amp;` is correct — and required — inside an attribute in an HTML
       string: the parser decodes it back to `&`, so the link still works.
       This is why safeUrl() output belongs in HTML only; see isSafeUrl(). */
    const out = app.safeUrl('https://x.test/a?b=1&c=2');
    assert.match(out, /&amp;/);
    assert.doesNotMatch(out, /&(?!amp;)/, 'no bare & should survive');
  });
});

describe('isSafeUrl() — the boolean for everywhere that is not HTML', () => {

  test('agrees with safeUrl about what is safe', () => {
    assert.equal(app.isSafeUrl('https://x.test/'), true);
    assert.equal(app.isSafeUrl('http://x.test/'), true);
    assert.equal(app.isSafeUrl('javascript:alert(1)'), false);
    assert.equal(app.isSafeUrl('data:text/html,x'), false);
    assert.equal(app.isSafeUrl(''), false);
    assert.equal(app.isSafeUrl(undefined), false);
  });

  test('returns a boolean, never a string', () => {
    /* A caller doing `el.href = isSafeUrl(u) ? u : '#'` depends on this. */
    assert.equal(typeof app.isSafeUrl('https://x.test/'), 'boolean');
    assert.equal(typeof app.isSafeUrl('javascript:alert(1)'), 'boolean');
  });
});

describe('renderJob() — jobfinder-ui.js:557, fed by third-party job APIs', () => {

  const job = extra => Object.assign(
    { title: 'Data Analyst', company: 'Acme', location: 'Dallas, TX' }, extra);

  test('a hostile url renders as a dead link', () => {
    const html = app.renderJob(job({ url: 'javascript:alert(1)' }), '', '');
    assert.match(html, /href="#"/);
    assert.ok(!html.includes('javascript:'),
      'the scheme must not appear anywhere in the output');
  });

  test('a legitimate url survives intact', () => {
    const url = 'https://boards.greenhouse.io/acme/jobs/1';
    assert.ok(app.renderJob(job({ url }), '', '').includes(`href="${url}"`));
  });

  test('an attribute breakout cannot inject a handler', () => {
    const html = app.renderJob(job({ url: '" onmouseover="alert(1)' }), '', '');
    assert.match(html, /href="#"/);
    assert.ok(!html.includes('onmouseover'));
  });

  test('a missing url does not produce a broken attribute', () => {
    for (const url of [undefined, null, '']) {
      const html = app.renderJob(job({ url }), '', '');
      assert.match(html, /href="#"/, `url: ${JSON.stringify(url)}`);
    }
  });
});

describe('renderCoachPicks() — jobfinder-ui.js:779, hardcoded roster', () => {

  test('every href it emits is http(s) or #', () => {
    const html = app.renderCoachPicks('data analyst');
    assert.ok(html.includes('searchlink-card'), 'expected it to emit cards');
    const hrefs = [...html.matchAll(/href="([^"]*)"/g)].map(m => m[1]);
    assert.ok(hrefs.length > 0, 'expected at least one href');
    for (const h of hrefs) {
      assert.match(h, /^(https?:\/\/|#$)/, `unexpected href: ${h}`);
    }
  });

  test('a hostile pick would be neutralised if one ever reached the roster', () => {
    /* The guard at :779 is hardening, not a fix: the picks are literals in
       jobfinder-ui.js today, so nothing hostile can reach it. That also means
       the assertion above cannot detect the guard being removed — every real
       pick is already http(s). So inject one. This is the test that fails if
       someone "simplifies" safeUrl() back out of that line, and the one that
       matters when the rosters move out of code, as the backlog intends. */
    const a = loadApp();
    a.COACH_PICKS_CROSS_SECTOR.picks = [
      { name: 'Hostile', url: 'javascript:alert(1)', note: 'injected by test' },
      { name: 'Fine', url: 'https://example.test/careers', note: 'control' },
    ];
    /* A keyword that matches no sector falls through to the cross-sector
       bucket; see coachPickSector() in jobfinder-ui.js. */
    const html = a.renderCoachPicks('zzzz-no-such-sector');
    assert.ok(html.includes('Hostile'), 'expected the injected pick to render');
    assert.match(html, /href="#"/);
    assert.ok(!html.includes('javascript:'));
    assert.ok(html.includes('href="https://example.test/careers"'),
      'the control pick should be untouched');
  });
});

describe('buildSearchUrl() — the data feeding jobfinder-ui.js:1794', () => {

  /* Site :1794 lives inside search(), which needs live network fan-out, so the
     rendered output is not reachable from this harness and the substitution
     there is verified by inspection. What IS testable is the value that flows
     into it: buildSearchUrl()'s output for every roster entry, and that a
     hostile entry would be neutralised by the wrapper. */

  test('the user keyword cannot escape the query string', () => {
    const c = { url: 'https://x.test/jobs', searchUrl: 'https://x.test/jobs?q={q}' };
    const out = app.safeUrl(app.buildSearchUrl(c, '" onmouseover="alert(1)'));
    assert.ok(out.startsWith('https://x.test/jobs?q='));
    assert.ok(!out.includes('onmouseover='),
      'the keyword is encodeURIComponent-ed at jobfinder-ui.js:785');
  });

  test('a hostile roster entry is neutralised by the wrapper', () => {
    assert.equal(app.safeUrl(app.buildSearchUrl({ url: 'javascript:alert(1)' }, 'x')), '#');
    assert.equal(app.safeUrl(app.buildSearchUrl(
      { url: 'https://x.test/', searchUrl: 'javascript:alert(1)/*{q}*/' }, 'x')), '#');
  });

  test('every real roster entry still produces a usable search url', () => {
    for (const c of app.MANUAL_COMPANIES) {
      assert.notEqual(app.safeUrl(app.buildSearchUrl(c, 'data analyst')), '#',
        `${c.slug} would render a dead search link`);
    }
  });
});

describe('renderSavedJobs() — jobfinder-storage.js:377, fed by localStorage', () => {

  /* This is the path that matters most. A ?saved= link an attacker sends can
     put a record here, and it then renders on every subsequent visit. The
     render-side guard is also what protects a user who was poisoned BEFORE
     this fix shipped, since nothing migrates existing stored records. */
  function withSavedJobs(records){
    const list = makeEl('div');
    const a = loadApp({ elements: {
      savedJobsList: list,
      savedJobsBar: makeEl('div'),
      savedJobsCount: makeEl('span'),
    }});
    a.__store[SAVED_JOBS_KEY] = JSON.stringify(records);
    a.renderSavedJobs();
    return { app: a, html: list.innerHTML };
  }

  const rec = extra => Object.assign({
    id: 'jtest', title: 'Role', company: 'Co', location: '', url: '',
    applied: false, savedAt: '2026-01-01T00:00:00.000Z',
  }, extra);

  test('a record poisoned before the fix renders inert', () => {
    const { html } = withSavedJobs([
      rec({ id: 'jpoison', title: 'Poisoned', url: 'javascript:alert(1)' }),
    ]);
    assert.ok(html.length > 0, 'expected renderSavedJobs to paint something');
    assert.match(html, /href="#"/);
    assert.ok(!html.includes('javascript:'));
    assert.doesNotMatch(html, /href="javascript:/);
  });

  test('a legitimate saved job stays clickable', () => {
    const url = 'https://boards.greenhouse.io/acme/jobs/1';
    const { html } = withSavedJobs([rec({ title: 'Good', url })]);
    assert.ok(html.includes(`href="${url}"`));
  });

  test('a saved job with no url renders as text, not an anchor', () => {
    /* toggleSaveJob stores `url: j.url || ''` (jobfinder-storage.js:294), so
       an empty url is normal and must not be treated as an attack. */
    const { html } = withSavedJobs([rec({ title: 'NoUrl', url: '' })]);
    assert.ok(html.includes('<span class="sj-title">NoUrl</span>'));
  });
});

describe('?saved= import — jobfinder-storage.js:242-251', () => {

  /* importSavedJobsFromURL() reads location.search and writes localStorage, so
     the test drives it by setting location.search and reloading the app. */
  function importPayload(packed){
    const b64 = Buffer.from(JSON.stringify(packed), 'utf8').toString('base64')
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const a = loadApp();
    a.__store[SAVED_JOBS_KEY] = JSON.stringify([]);
    globalThis.location.search = '?saved=' + b64;
    a.importSavedJobsFromURL();
    return a.savedJobs();
  }

  test('unpackSavedJob still decodes faithfully — the drop is the importer\'s job', () => {
    assert.equal(app.unpackSavedJob({ t:'X', c:'Y', u:'0|javascript:alert(1)' }).url,
                 'javascript:alert(1)');
    assert.equal(app.unpackSavedJob({ t:'Good', c:'Co', u:'1|acme/jobs/1' }).url,
                 'https://boards.greenhouse.io/acme/jobs/1');
  });

  test('a hostile record never reaches storage', () => {
    const saved = importPayload([{ t:'Evil', c:'Co', u:'0|javascript:alert(1)' }]);
    assert.equal(saved.length, 0);
    assert.ok(!saved.some(j => j.title === 'Evil'));
  });

  test('hostile schemes are dropped whatever fold token carries them', () => {
    for (const u of [
      '0|javascript:alert(1)',
      '0|data:text/html,<script>alert(1)</script>',
      '0|vbscript:msgbox(1)',
      '0|  javascript:alert(1)',
      '0|//evil.test/x',
    ]) assert.equal(importPayload([{ t:'X', c:'Co', u }]).length, 0, `should drop: ${u}`);
  });

  test('a legitimate record imports with its url intact', () => {
    const saved = importPayload([{ t:'Good', c:'Co', u:'1|acme/jobs/1' }]);
    assert.equal(saved.length, 1);
    assert.equal(saved[0].url, 'https://boards.greenhouse.io/acme/jobs/1');
  });

  test('a url-less record still imports — the regression this guard could cause', () => {
    /* The drop is conditional on the url being PRESENT. Without that
       condition this change would quietly delete every saved job that has no
       link, which toggleSaveJob creates legitimately. */
    const saved = importPayload([{ t:'NoUrl', c:'Co', u:'0|' }]);
    assert.equal(saved.length, 1);
    assert.equal(saved[0].title, 'NoUrl');
    assert.equal(saved[0].url, '');
  });

  test('a mixed payload imports the good record and only that one', () => {
    const saved = importPayload([
      { t:'Evil', c:'Co', u:'0|javascript:alert(1)' },
      { t:'Good', c:'Co', u:'1|acme/jobs/1' },
    ]);
    assert.equal(saved.length, 1);
    assert.equal(saved[0].title, 'Good');
  });
});

describe('roster round-trip — safeUrl must not break real employer links', () => {

  /* The hardening at :779 and :1794 newly routes hardcoded roster URLs through
     new URL().href, which normalises them. Normalisation is allowed to change
     a URL's text but not its destination, so every difference gets inspected
     rather than counted. A dead employer link looks like a styling bug and
     would never be reported as a security regression. */

  const unescapeHtml = s => s
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>');

  function rosterUrls(){
    const out = [];
    for (const c of app.MANUAL_COMPANIES || []) {
      out.push([`MANUAL_COMPANIES/${c.slug}.url`, c.url]);
      if (c.searchUrl) {
        out.push([`MANUAL_COMPANIES/${c.slug} via buildSearchUrl`,
                  app.buildSearchUrl(c, 'data analyst')]);
      }
    }
    for (const [sector, bucket] of Object.entries(app.COACH_PICKS_BY_SECTOR || {})) {
      for (const p of (bucket.picks || [])) out.push([`COACH_PICKS_BY_SECTOR.${sector}/${p.name}`, p.url]);
    }
    for (const p of ((app.COACH_PICKS_CROSS_SECTOR || {}).picks || [])) {
      out.push([`COACH_PICKS_CROSS_SECTOR/${p.name}`, p.url]);
    }
    return out;
  }

  test('the roster is actually reachable from the harness', () => {
    assert.ok(rosterUrls().length > 50,
      'expected the roster to load; got ' + rosterUrls().length + ' urls');
  });

  test('no roster url is rejected', () => {
    const rejected = rosterUrls().filter(([, u]) => app.safeUrl(u) === '#');
    assert.deepEqual(rejected, [],
      'these roster urls would render as dead links: ' + JSON.stringify(rejected, null, 2));
  });

  test('normalisation only ever adds a trailing slash to a bare origin', () => {
    /* The one shape of difference that is known safe: `https://x.com` and
       `https://x.com/` are the same request. Anything else — a changed path,
       query or fragment — means a real link moved, and should fail here. */
    const unexpected = [];
    for (const [label, before] of rosterUrls()) {
      const after = unescapeHtml(app.safeUrl(before));
      if (after === before) continue;
      if (after === before + '/') continue;
      unexpected.push({ label, before, after });
    }
    assert.deepEqual(unexpected, [],
      'roster urls changed in an unexpected way: ' + JSON.stringify(unexpected, null, 2));
  });

  test('urls with a fragment or pre-encoded characters are untouched', () => {
    /* Oracle ships a `#en/...?keyword={q}` fragment and IBM a pre-encoded
       `%5B0%5D`. Both are the kind of thing a careless normaliser mangles. */
    const fiddly = rosterUrls().filter(([, u]) => /#|%[0-9A-F]{2}/i.test(u));
    assert.ok(fiddly.length > 0, 'expected some fiddly roster urls to exist');
    for (const [label, before] of fiddly) {
      assert.equal(unescapeHtml(app.safeUrl(before)), before, `altered: ${label}`);
    }
  });
});
