# 001 — Download search results (CSV / Excel)

Status: approved (Jeff, 2026-11-30) — formats: CSV + Excel; scope: current view

## Why

Students want to take a result list out of the tool: sort it in a
spreadsheet, share it with a parent or coach, or keep a record of what they
applied to. Today the only way is copying cards one at a time.

## What the user sees

- A **Download** button sits next to the result count (`#count`) once a
  search returns jobs. Clicking it offers two choices:
  **CSV** and **Excel (.xlsx)**.
- The file contains **every job in the current view** — i.e. the ranked
  result set after any result-filter chips (state / role / sector /
  experience) are applied — not just the first 50 cards painted on screen.
- File name: `coachjeff-jobs-<keyword>-<YYYY-MM-DD>.csv|xlsx`
  (keyword slugified, falls back to `search`).
- Hidden when there are no results.

## Columns (in rank order, one row per job)

| Column | Source |
|---|---|
| Rank | position in the view |
| Job title | `j.title` |
| Company | `j.company` |
| Location | `j.location` |
| Sector | `j.sector` |
| Salary | `j.salary` (blank if none) |
| Posted | `j.posted` (date only) |
| Match % | `matchPercent(j.score)` — same number shown on the card |
| Experience | same early-career / experienced / unverified label the card shows |
| Visa sponsorship | `sponsorshipLabel(j)` text |
| Saved | Yes / blank (from existing saved-jobs state, read-only) |
| Applied | Yes / blank (same) |
| Source | `j.source` |
| Apply link | `j.url` — a clickable link in the Excel file |

## How (implementation notes)

- Code lives in a new `jobfinder-export.js` (loaded after `jobfinder-init.js`,
  added to the `sw.js` app shell) + button markup/CSS in `index.html`.
  Reads `RF.allJobs` through `RF.filtered()`; **no changes to
  `jobfinder-core.js` scoring, `jobfinder-storage.js`, or any
  `netlify/functions/*`. Nothing is written to localStorage.**
- No third-party library or CDN: CSV is built as a string (UTF-8 with BOM so
  Excel opens accented characters correctly); the .xlsx is a minimal
  SpreadsheetML package zipped in-browser with a small store-only zip writer
  (~100 lines). Keeps the tool dependency-free and avoids a network call.
- Spreadsheet-formula injection guard: any cell beginning with `= + - @`
  gets a leading apostrophe (CSV) / is written as a text cell (xlsx).
- Download via `Blob` + temporary `<a download>`; works on desktop and
  iOS/Android browsers.
- Bump `CACHE_VERSION` in `sw.js` (app-shell change).

## Out of scope

- Exporting saved/applied lists from the tracker view (possible follow-up).
- Google Sheets export.

## Verify

1. Search `nurse` / `Texas` → Download CSV and Excel; both open in Excel and
   Numbers with the same row count as the result count.
2. Apply a state chip → download again → row count matches filtered count.
3. A title containing a comma and quotes stays in one cell.
4. Excel "Apply link" cells are clickable.
5. No new localStorage keys after downloading (DevTools → Application).
