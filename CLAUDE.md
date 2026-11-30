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
