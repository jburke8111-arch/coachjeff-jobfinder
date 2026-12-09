# 003 — Add Tria Federal Greenhouse board

Status: approved (Jeff, 2026-12-02)

## Why

Follow-up to spec 002 (DC-area employers). A manual search for a UMD
student found Tria Federal's Summer 2027 Growth Operations Intern
(Arlington, VA; business / information systems / data analytics majors, no
coding required) — a strong local analyst-track internship the Job Finder
didn't return.

## Change

greenhouse.js — add one entry to the `DC / Maryland / Virginia` section of
`GREENHOUSE_BOARDS`:

| board | company | sector |
|---|---|---|
| `triafederal` | Tria Federal | `business` |

Board slug verified 2026-12-02: `boards-api.greenhouse.io/v1/boards/triafederal/jobs/5470246008`
returns "Summer Internship Program - Growth Operations", Arlington, VA. (The
slug `triafed` returns 404.)

No other changes. Scoring, ranking, storage and UI are unchanged.

## Test after deploy

`/.netlify/functions/greenhouse?keyword=intern` includes Tria Federal's
Growth Operations internship and still returns `ok: true`.
