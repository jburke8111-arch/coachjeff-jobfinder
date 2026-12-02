# 002 — Add DC-area (DMV) employers: Navy Federal + five Greenhouse boards

Status: approved (Jeff, 2026-12-02) — add DC/MD/VA employers whose feeds the existing connectors already read; no new code paths

## Why

An internship search for a UMD student in Maryland / DC / Virginia returned
16 results, none of them DC-area roles she qualified for. A manual search
the same morning found live summer 2027 analyst internships in the area at
employers the tool doesn't cover. Some of those employers publish through
systems the Job Finder already reads (Oracle Candidate Experience,
Greenhouse), so they can be added as roster entries without new code.

## Changes

### oracle.js — add Navy Federal Credit Union to `ORACLE_EMPLOYERS`

| Field | Value |
|---|---|
| name | Navy Federal Credit Union |
| host | `fa-etbx-saasfaprod1.fa.ocs.oraclecloud.com` |
| site | `CX_1001` |
| sector | `finance` |
| national | `true` (HQ Vienna, VA; also Pensacola FL, Winchester VA, San Diego CA) |
| regions | `VA`, `DC`, `MD`, `FL` |

Found from the apply flow (`.../CandidateExperience/en/sites/nfcu/...`);
the site number `CX_1001` comes from the site page config. Verified from a
browser on 2026-12-02: the Candidate Experience API returns 117 jobs, 63 of
them "Summer Associate" internships (May–Aug 2027), with clean
"City, ST, United States" locations. Its host uses `fa.ocs.oraclecloud.com`
rather than the `fa.us2.oraclecloud.com` pattern of the other three Oracle
employers; the API path and response shape are the same.

### greenhouse.js — add five boards to `GREENHOUSE_BOARDS`

New section `---- DC / Maryland / Virginia ----`:

| board | company | sector | DMV postings (12/2) | Notes |
|---|---|---|---|---|
| `appian` | Appian | tech | 86 of 155 | McLean, VA HQ; PM, consultant, SWE interns |
| `attainpartners` | Attain Partners | business | 2 of 21 | McLean, VA; summer 2027 Data Analytics + Consulting interns |
| `capitaltg` | Capital Technology Group | tech | 9 of 16 | Silver Spring, MD; summer internships (business dev, agile, data) |
| `sparksoftcorporation` | Sparksoft | tech | 21 of 21 | Maryland gov-tech consulting |
| `thenuclearcompany` | The Nuclear Company | climate | 26 of 62 | Washington, DC; data science interns |

All five verified 2026-12-02 against `boards-api.greenhouse.io/v1/boards/{board}/jobs`.

## Not in scope

- **Workday employers.** On 2026-12-02 every Workday call from Netlify
  returned `workday upstream 429` (Capital One, Salesforce, Booz Allen, Banner
  Health all tested), so new Workday entries would return nothing. That
  outage is a separate issue.
- Capital One's undergraduate Business Analyst internship is not on its
  Workday site, so adding Capital One would not surface it anyway.
- T. Rowe Price (gr8people) and Hilton have no known public feed.
- Scoring, ranking, storage and UI are unchanged.

## Test after deploy

1. Deploy preview: `/.netlify/functions/oracle?keyword=summer%20associate&diag=1`
   lists "Navy Federal Credit Union" in `diag.employers` with a nonzero
   `perEmployer` count and no Navy Federal entry in `diag.errors`.
2. `/.netlify/functions/oracle?keyword=nurse&diag=1` still returns
   Providence, Northwell and Inova jobs (no starvation from the added employer).
3. `/.netlify/functions/greenhouse?keyword=intern` includes jobs from Attain
   Partners, Capital Technology Group and Appian, and still completes
   inside the time budget.
4. In the UI: keyword blank, level Internships, locations Maryland / DC /
   Virginia → Navy Federal summer associate roles appear.
