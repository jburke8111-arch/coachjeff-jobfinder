/* test/harness.js — load the real page scripts under node.
 *
 * The app has no module system. Every file is a plain script loaded in a fixed
 * order at index.html:1026-1030, and they share one global scope: a `const` in
 * jobfinder-data.js is visible to a function in jobfinder-storage.js. Nothing
 * is exported and nothing is importable.
 *
 * So the suite cannot `require` these files. Instead it concatenates them in
 * the index.html order and evaluates the result as one function body, which
 * reproduces the single shared scope the browser gives them. The function then
 * returns every top-level name it declared, so tests can reach the real
 * functions rather than copies of them.
 *
 * Two consequences worth knowing before writing a test:
 *
 *   - Loading executes each file's top-level code, exactly as the browser
 *     does. That code touches the DOM and localStorage, so both are stubbed
 *     below. The stubs are deliberately dumb: just enough shape for the
 *     scripts to load without throwing.
 *   - jobfinder-init.js is NOT loaded. It only wires DOM event handlers, and
 *     it is where a stub would have to grow into a real DOM to be useful.
 *
 * Usage:
 *
 *     const { loadApp } = require('./harness.js');
 *     const app = loadApp();
 *     app.safeUrl('javascript:alert(1)');   // → '#'
 *
 * To assert on what a render function writes into the page, hand loadApp a
 * fake element for the id it looks up:
 *
 *     const list = makeEl('div');
 *     const app = loadApp({ elements: { savedJobsList: list } });
 *     app.renderSavedJobs();
 *     list.innerHTML;    // what it painted
 */

'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

/* The index.html order, minus jobfinder-init.js. Keep this in sync with the
   script tags at index.html:1026-1030 — the order is load-bearing. */
const APP_FILES = [
  'jobfinder-data.js',
  'jobfinder-core.js',
  'jobfinder-ui.js',
  'jobfinder-storage.js',
];

/* ---------------------------------------------------------------- stubs --- */

/** A DOM-element-shaped object. Methods are no-ops; properties are writable,
 *  so a test can read back what a render function assigned to innerHTML. */
function makeEl(tag){
  return {
    tagName: String(tag || 'div').toUpperCase(),
    style: {}, dataset: {}, children: [], attributes: {}, options: [],
    innerHTML: '', textContent: '', value: '', checked: false, href: '',
    className: '', selectedIndex: 0, disabled: false, hidden: false,
    classList: {
      _s: new Set(),
      add(...c){ c.forEach(x => this._s.add(x)); },
      remove(...c){ c.forEach(x => this._s.delete(x)); },
      toggle(c, on){ (on === undefined ? !this._s.has(c) : on) ? this._s.add(c) : this._s.delete(c); },
      contains(c){ return this._s.has(c); },
    },
    setAttribute(k, v){ this.attributes[k] = String(v); },
    getAttribute(k){ return k in this.attributes ? this.attributes[k] : null; },
    removeAttribute(k){ delete this.attributes[k]; },
    appendChild(c){ this.children.push(c); return c; },
    insertBefore(c){ this.children.push(c); return c; },
    removeChild(){}, remove(){}, replaceChildren(){},
    addEventListener(){}, removeEventListener(){}, dispatchEvent(){ return true; },
    querySelector(){ return makeEl('div'); }, querySelectorAll(){ return []; },
    closest(){ return null; }, contains(){ return false; },
    focus(){}, blur(){}, click(){}, scrollIntoView(){}, insertAdjacentHTML(){},
    submit(){}, reset(){}, cloneNode(){ return makeEl(tag); },
    getBoundingClientRect(){ return { top:0, left:0, width:0, height:0, bottom:0, right:0 }; },
  };
}

/* Some of these names are real globals in modern node — `navigator` is
   getter-only, and assigning to it throws. defineProperty replaces them
   regardless, and configurable:true lets a later loadApp() replace them again. */
function setGlobal(name, value){
  Object.defineProperty(globalThis, name, {
    value, writable: true, configurable: true, enumerable: false,
  });
}

/** Installs the globals the page scripts expect. `elements` maps an element id
 *  to an object document.getElementById should return for it; every other id
 *  gets a fresh throwaway stub. Returns the backing localStorage object. */
function installStubs(elements){
  const byId = elements || {};
  const store = Object.create(null);

  setGlobal('localStorage', {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; },
    clear: () => { for (const k in store) delete store[k]; },
    key: () => null,
    get length(){ return Object.keys(store).length; },
  });
  setGlobal('sessionStorage', globalThis.localStorage);

  setGlobal('document', {
    getElementById: id => (id in byId ? byId[id] : makeEl('div')),
    querySelector: () => makeEl('div'),
    querySelectorAll: () => [],
    createElement: t => makeEl(t),
    createTextNode: () => makeEl('text'),
    createDocumentFragment: () => makeEl('fragment'),
    addEventListener(){}, removeEventListener(){},
    body: makeEl('body'), head: makeEl('head'), documentElement: makeEl('html'),
    readyState: 'complete', title: '', cookie: '', visibilityState: 'visible',
  });

  setGlobal('window', globalThis);
  setGlobal('location', {
    origin: 'https://jobfinder.test', pathname: '/', search: '', hash: '',
    href: 'https://jobfinder.test/', protocol: 'https:', host: 'jobfinder.test',
    replace(){}, assign(){}, reload(){},
  });
  setGlobal('navigator', {
    userAgent: 'node-test-harness', onLine: true,
    clipboard: { writeText: () => Promise.resolve() },
  });
  setGlobal('history', { replaceState(){}, pushState(){} });

  /* No network in the suite. A source that reaches for one should fail loudly
     rather than silently resolve to nothing. */
  setGlobal('fetch', () => Promise.reject(new Error('harness: no network available in tests')));

  setGlobal('matchMedia', () => ({ matches:false, addEventListener(){}, removeEventListener(){}, addListener(){}, removeListener(){} }));
  setGlobal('requestAnimationFrame', f => setTimeout(f, 0));
  setGlobal('cancelAnimationFrame', () => {});
  setGlobal('alert', () => {});
  setGlobal('confirm', () => true);
  setGlobal('prompt', () => null);
  setGlobal('IntersectionObserver', class { observe(){} unobserve(){} disconnect(){} });
  setGlobal('Blob', class Blob { constructor(parts){ this.parts = parts; } });
  if (!URL.createObjectURL) URL.createObjectURL = () => 'blob:harness';
  if (!URL.revokeObjectURL) URL.revokeObjectURL = () => {};

  return store;
}

/* ---------------------------------------------------------------- loader -- */

/* Top-level declarations, so the loaded scope can hand them back. Matched at
   column 0 only: anything indented is nested inside a function and is not a
   top-level name. Destructuring declarations are skipped — none exist today,
   and guessing at their bindings would be worse than omitting them. */
const DECL_RX = /^(?:async\s+function|function|class|const|let|var)\s+([A-Za-z_$][\w$]*)/gm;

function topLevelNames(src){
  const seen = new Set();
  for (const m of src.matchAll(DECL_RX)) seen.add(m[1]);
  return [...seen];
}

/**
 * Evaluate the app's scripts in one shared scope and return their top-level
 * declarations.
 *
 * @param {object} [opts]
 * @param {object} [opts.elements] id → stub element for document.getElementById
 * @param {string[]} [opts.files]  override the file list (defaults to APP_FILES)
 * @returns {object} every top-level name, plus `__store` (the localStorage
 *                   backing object) and `__source` (the concatenated source).
 */
function loadApp(opts){
  const { elements, files } = opts || {};
  const list = files || APP_FILES;
  const store = installStubs(elements);

  /* Semicolons between files: each is its own <script> in the browser, so a
     file ending without one must not splice into the next. */
  const source = list
    .map(f => `/* ===== ${f} ===== */\n` + fs.readFileSync(path.join(ROOT, f), 'utf8'))
    .join('\n;\n');

  const names = topLevelNames(source);
  const body = `${source}\n;return { ${names.map(n => `${n}: typeof ${n} === 'undefined' ? undefined : ${n}`).join(', ')} };`;

  let scope;
  try {
    scope = new Function(body)();           // eslint-disable-line no-new-func
  } catch (e) {
    throw new Error(
      `harness: failed to evaluate ${list.join(' + ')}: ${e.message}\n` +
      `If this is a missing browser global, add a stub in installStubs().`
    );
  }

  return Object.assign(scope, { __store: store, __source: source });
}

module.exports = { loadApp, installStubs, makeEl, topLevelNames, APP_FILES, ROOT };
