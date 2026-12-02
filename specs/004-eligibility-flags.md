# 004 — Eligibility flags on job cards

Status: approved (Jeff, 2026-12-02) — flag only; no student inputs; majors badge included

## Why

The Job Finder screens jobs by title, level, location and stated years of
experience. It does not read the eligibility rules inside a posting, so a
student can see — and spend time applying to — internships they cannot get.

A manual review for a UMD student (Information Science, graduating
December 2027) on 2026-12-02 ruled out roughly half of the internships it
examined for reasons the tool never checks:

| Posting | Disqualifier the tool missed |
|---|---|
| Robinhood ERM / Treasury interns (DC) | Master's program required — tool labeled them "Entry / grad" |
| Fannie Mae Analytics & Modeling interns | Expected graduation Spring 2028 only |
| Appian Product Manager Intern | Computer Science / Computer Engineering majors only |
| Constellation Load Forecasting Intern | Math / Physics / Engineering majors |
| T. Rowe Price Procurement Intern | GPA 3.2 required |
| Pinterest Sales Analytics Intern ("Remote") | Must live within commuting distance of SF or NYC |

## Principle

**Flag, never hide.** Eligibility language is too varied to act on
automatically. A flag tells the student what the posting says so they can
compare it with their own situation; it never removes a job. (Contrast with
the existing 6+ years "not entry-level" rule, which does hide.)

## What the student sees

New badges in each card's tag row, only when the description scan found the
language. Each badge has a hover/tap note quoting the requirement in plain
words.

| Badge | Triggered by | Note shown |
|---|---|---|
| 🎓 Master's/PhD only | A *required* (not "preferred") master's or PhD enrollment/degree, with no bachelor's alternative | "This posting requires a master's or PhD program. Bachelor's students likely aren't eligible." |
| 📅 Graduation: {window} | A stated graduation window, e.g. "December 2027 – May 2028", "Spring 2028", "Class of 2028" | "Only open to students graduating {window}. Check that your date fits." |
| 📚 Majors: {list} | A required list of majors in a qualifications sentence (up to 4 shown, then "+N more"); skipped when the list ends in "or related field" | "This posting asks for these majors. If yours isn't listed, it may not qualify." |
| 📊 GPA {x}+ | A *required* minimum GPA | "Requires a GPA of {x} or higher." |
| 📍 Must live near {places} | "Remote"/"hybrid" text plus "commutable distance", "must live within", or "in office N days" naming cities | "Listed as remote/hybrid, but requires living near {places}." |

"Preferred" / "a plus" / "ideally" language never triggers a badge (reuses
the existing `SOFT_RX` softener logic).

The card's verification line is unchanged. A job whose description wasn't
scanned shows no eligibility badges and keeps "🟡 Title screening only", so
no badge ever implies a check that didn't happen.

No student inputs in this version: the tool shows the requirement, the
student compares. (A later spec could add an optional "my graduation date /
degree / GPA" profile to turn flags into fits / doesn't-fit; that touches
localStorage and is out of scope here.)

## Changes

1. **checkjobs.js** — add `scanEligibility(text)` returning
   `{ degreeOnly, gradWindow, majors, gpaMin, mustLiveNear }` (each null when
   not found). Runs on every description already fetched; no extra fetches.
   Returned as a new `eligibility` map keyed by job id, alongside the existing
   `verdicts` / `sponsorship` / `experience` maps.
2. **checkjobs.js** — add an Oracle Candidate Experience branch to
   `fetchDescription` using the public requisition-details endpoint
   (`recruitingCEJobRequisitionDetails?...finder=ById;Id="{id}",siteNumber={site}`),
   so Navy Federal, Providence, Northwell and Inova jobs can be scanned.
3. **jobfinder-ui.js** — add internship titles (`intern`, `internship`,
   `co-op`, `summer associate`, `fellow`) to the set of titles sent for
   description scanning. Today internships are never scanned unless the
   sponsorship box is ticked, which is why the Robinhood cases slipped
   through. Include Oracle jobs in the fetchable set.
4. **jobfinder-ui.js** — render the badges from `j.eligibility` in the tag
   row with the notes above.
5. **Export** — add an "Eligibility notes" column to the CSV/Excel download
   (plain text of whatever badges the job carries).

Scoring and ranking are unchanged: a flagged job keeps its Match %.

## Limits (stated honestly in the UI and here)

- The scan cap stays at 30 descriptions per search (60 with the sponsorship
  box). Jobs beyond it show no eligibility badges and keep "🟡 Title
  screening only".
- Sources with no full description — Adzuna, The Muse, CareerOneStop,
  mcloud — cannot be checked.
- Pattern matching will miss unusual phrasings. A missing badge means
  "nothing found", not "eligible".

## Tests

Offline fixtures in `tests/eligibility.test.js` (run `node tests/eligibility.test.js`),
one per row of the "Why" table, plus negatives. Constellation's majors list
ends in "or related field", so it correctly gets no 📚 badge; its required
"Minimum GPA: 2.8" gets 📊 instead. Negatives:

- "Master's preferred" → no 🎓 badge
- "Bachelor's or Master's" → no 🎓 badge
- "graduating by August 2028 or earlier" → 📅 shown
- "Computer Science or related field" → no 📚 badge
- "3.0 GPA preferred" → no 📊 badge
- "Remote within the US" with no commute clause → no 📍 badge

After deploy: a blank-keyword Internships search in Maryland / Virginia /
Washington DC shows 🎓 on the Robinhood master's internships and 📅 on Navy
Federal "December 2027 or later" postings, and still completes inside the
time budget.
