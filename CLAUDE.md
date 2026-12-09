# CLAUDE.md

<!-- spec-driven:begin -->
## Specs

Nontrivial changes here are spec-first: work the change out with the
spec-driven skill and get the spec approved before writing code. Specs live
in `specs/`.

**Exempt** (no spec, no discussion): typos, formatting, comments, dependency
bumps, config tweaks, copy edits in the HTML pages and markdown docs, and
SEO/meta housekeeping (`robots.txt`, `sitemap.xml`, `manifest.webmanifest`,
icons).

**Always spec, however small:**

- `jobfinder-storage.js` and anything changing what is written to
  localStorage. A bad shape change corrupts saved data for existing users
  silently, with no error to notice.
- `jobfinder-core.js` scoring and ranking. Wrong results still look
  plausible, so breakage here is easy to miss.
- `netlify/functions/*` scrapers. They depend on third-party page shapes that
  change without warning.

**Commit trailer:** a commit carrying a change the spec process touched ends
its body with `Spec: specs/NNN-name.md`, or `Spec: none (waived)` where a
spec was waived. Exempt changes carry no trailer. The `prepare-commit-msg`
hook in `hooks/` fills the first case in automatically from the staged spec;
waivers are written by hand. New clones need `git config core.hooksPath hooks`
once.
<!-- spec-driven:end -->

## Spec numbers

Get the number from `scripts/next-spec-number.sh`, never by listing `specs/`
by eye. A branch's `specs/` only shows that branch's specs, so
two branches pick the same number and nothing complains — the filenames differ,
so git sees no conflict and a merge just leaves both files sitting there. That
already happened once: 001 and 002 were each allocated twice, and the
`fix/cleanup-and-security` pair was renumbered to 005/006 to settle it.

Highest plus one, never the lowest gap. **Abandon a spec by setting
`Status: abandoned` in its header and keeping the file, not by deleting it.**
The number stays spent either way — reusing it makes every `Spec:` trailer
citing it ambiguous — so keeping the file is what turns an unexplained hole in
the sequence into a record of what was tried and dropped.
