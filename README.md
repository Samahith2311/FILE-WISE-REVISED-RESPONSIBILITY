# Department Files – SAR / NBA File Tracking Dashboard

A web dashboard for the Department of Computer Science and Engineering, Maharaja Institute of Technology Mysore, to track the completion of its accreditation files (SAR / NBA) across academic years.

**Live system:** [file-tracking-dashboard.vercel.app](https://file-tracking-dashboard.vercel.app/)

| Document | Contents |
|----------|----------|
| [System Architecture Document](docs/ARCHITECTURE.md) | Architecture, diagrams, data model, security, testing |
| [Setup and operations guide](docs/SETUP.md) | Running locally, Supabase setup, deployment, data rules |

---

## Problem statement

The department maintains 112 accreditation files (D, A and P files) listed in the *Revised File Allocation 2026-27*. Each file has a maintainer and is presented under one of the NBA criteria C1–C9. Their status was tracked on paper checklists, so it was hard to see overall readiness, spot files that need attention, or keep a history across academic years.

## Objectives

1. Represent every file in the official order and coding (D01–D33, with D13 holding A01–A52, and P01–P28).
2. Track completion with a checklist per file, per academic year and semester, without uploading documents.
3. Calculate completion for each file, each domain and the whole department, and classify it into score bands.
4. Give one admin full editing rights and let two viewers see every change live.
5. Provide reports for audits: files needing attention, criteria-wise and faculty-wise readiness, a printable SAR sheet and an activity log.

## Features

- **Domain dashboard:** D, A and P cards with the all-years score, band, one coloured dot per file and counts of complete / in-progress / not-started files. Hovering or focusing a card opens a panel of file chips coloured by band, each with a preview card; clicking a chip opens that file.
- **File tiles:** compact tile per file (code, title, one-line description, score) that expands to full details, the file's own academic years and a checklist per semester.
- **Checklist statuses:** Completed, Not completed and N/A for each item in each period, with *All completed* / *All N/A* shortcuts. Older data may still hold Partial, shown read-only as *Partial (legacy)*.
- **Remarks:** the admin records why a file is incomplete, per year and semester, and can add a short remark (up to 500 characters) to any checklist item.
- **Per-file years:** each file keeps its own list of academic years (2022-23 onwards). The admin adds a year to every file at once (*Settings, Add year*) and removes a year from one file in Edit mode.
- **Settings (admin only):** *Edit* turns on inline editing for every open file, *Add year* and *Add file*.
- **Reports:** Needs attention, Criteria, Faculty, People, printable SAR sheet, Activity log.
- **Live updates:** viewers see the admin's changes within about a second, with no refresh.
- **Role-based access:** enforced by the database, not only by the UI.
- **Change password** (Supabase mode): open the menu under your name in the header. It asks for the current password, needs at least 8 characters for the new one and keeps you signed in. The demo has no such menu.

## SAR Report

The *SAR Report* tab is a structured copy of the NBA Self-Assessment Report template for undergraduate engineering programs (Tier I, August 2024): the Criteria Summary, nine criteria and their numbered sections and items. Teachers upload evidence files against an item, and the admin approves or rejects them. No table of the template is reproduced: items that are only data or formula tables are shown with one line of information and take no upload.

### Roles

| | Teacher (viewer account) | Admin |
|---|---|---|
| Read the template and search it | Yes | Yes |
| Upload files to an item | Yes, saved as *On hold* | Yes, saved as *Approved* |
| Withdraw or delete a file | Own file, while *On hold* | Any file |
| Approve or reject | No | Yes; rejecting needs remarks |
| See files, their status and rejection remarks | Own only | All |

This is the only thing a viewer account can change. Everything else stays read-only.

### Item status

| Status | Meaning |
|---|---|
| Not submitted | No file |
| On hold | At least one file is waiting for review |
| Rejected - re-upload needed | A file was rejected, none is approved and none is waiting |
| Approved | A file is approved and none is waiting |

The status is worked out from the files the account can read. A teacher reads only their own, so their screen shows their own status and *Not submitted* for items they have not uploaded to, even when someone else has. The admin sees every file. The database and the storage bucket enforce this.

### Set up on Supabase

1. Apply the new migrations: `npx supabase db push --remote`.
2. In the SQL Editor, paste and run `supabase/sar_seed.sql`. It fills the template and is safe to run again. `db push` does not run it. Do not use `--include-seed` for this: it runs `supabase/seed.sql`.

The migrations create the private storage bucket `sar-evidence`. Files are reached only through signed links that last 60 seconds.

- Allowed types: JPG, PNG, WebP, PDF, Word, Excel, CSV, PowerPoint and plain text. HTML, SVG, ZIP and programs are refused.
- Size limit: 25 MB per file.
- The Supabase free plan holds 1 GB of files in total, about 40 files at the 25 MB limit. Check the usage in the dashboard and delete files that are no longer needed from the app.

In local (demo) mode the files are held in memory and are lost on refresh.

### Re-run the parser

The template is parsed from the PDF, which is not committed.

```bash
pip install pdfplumber
# copy the template PDF to scripts/sar_source.pdf
python scripts/build_sar_seed.py
```

It writes `src/data/sar_seed.json`, `supabase/sar_seed.sql` and `scripts/sar_review.md` (every item, for review), and prints the marks checks. Then run `supabase/sar_seed.sql` again. Re-running it updates and adds items but never deletes one.

## Notifications

The *Notifications* tab shows each person their work to do and the updates they have received. The bell shows the number of unread updates. Work to do is worked out from the current data each time, so it cannot go stale.

| | Work to do |
|---|---|
| Teacher | Own rejected SAR files with the remarks and *Upload again*; own files waiting for review; department files they maintain or present that have items left in the chosen year and semester |
| Admin | SAR files waiting for review, oldest first; SAR items with no file; department files that need attention |

**Updates:** the admin is told of every teacher upload; a teacher is told when their file is approved or rejected. The tab shows the newest 100. Row-level security lets each account read only its own updates.

### Link accounts to faculty

To find a teacher's own files, each account is linked to a faculty member.

1. Apply the migrations: `npx supabase db push --remote`.
2. In the SQL Editor, run `supabase/link_profiles_faculty.sql`. It links accounts that are not linked yet and lists those still without a link.
3. Link the rest in the *Faculty* tab: open a person and choose their *Sign-in account*.

`scripts/link_review.md` lists the names that could not be matched. To generate both files again from the live data, download the results of `select display_name from public.profiles` and `select name from public.faculty` as CSV, then run:

```bash
npx tsx scripts/link_profiles_faculty.ts accounts.csv faculty.csv
```

## Scoring

| Status | Weight |
|--------|--------|
| Completed | 1 |
| Partial (legacy, no longer offered) | 0.5 |
| Not completed | 0 |
| N/A | left out of the average |

A file's score for one semester is the average of its items. Its total is the average of its semesters across its own years, up to today. Domain and overall scores average the file totals. Bands: **95+** Excellence, **80–94** Compliant, **70–79** Moderate gaps, **below 70** Intensive intervention.

## Architecture

![System context](docs/diagrams/01-system-context.png)

The app is a React single-page application served by Vercel. Supabase provides PostgreSQL, authentication and the realtime change stream. All reads and writes go through a `Repo` interface with two implementations: `SupabaseRepo` for production and `LocalRepo` (browser storage) for offline demos. Row-level security in PostgreSQL ensures only the admin can write.

Full details, including the layered architecture, ER diagram, sequence diagrams, use cases and deployment, are in the [System Architecture Document](docs/ARCHITECTURE.md).

## Technology stack

| Layer | Technology |
|-------|------------|
| Frontend | React 19, TypeScript (strict), Vite, Tailwind CSS v4, framer-motion |
| Backend | Supabase: PostgreSQL, Auth, Realtime, REST API |
| Hosting | Vercel (static hosting and CDN) |
| Tooling | Python (`python-docx`) for seed data, `tsx`, PGlite for database tests |

## Project structure

```
src/
  components/     UI: login, domain cards, file tiles, checklists, reports
  store.tsx       application state and actions (React context)
  lib/            scoring rules, current period, faculty rules
  repo/           Repo interface, LocalRepo, SupabaseRepo
  auth/           AuthService, mock and Supabase sign-in
  types.ts        data model
supabase/
  migrations/     database schema, security policies, triggers, functions
  seed.sql        initial data
scripts/          seed generation from the allocation .docx, automated checks
docs/             architecture document, diagrams, setup guide
```

## Quick start

Requires Node 20 or newer.

```bash
npm install
npm run dev            # opens http://localhost:5173 in local (demo) mode
```

Demo accounts in local mode: `admin` / `admin123` (admin), `viewer1` / `view123` and `viewer2` / `view123` (view only). To see live updates, sign in as admin in one tab and as a viewer in another.

To run against Supabase and deploy, follow the [setup and operations guide](docs/SETUP.md).

## Testing

```bash
npm run build          # strict type check and production build
npm run check:scoring  # scoring rules, period totals, D13 container, seed counts
npm run check:sql      # every migration, row-level security, triggers and seed on an in-memory PostgreSQL
npm run check:load     # Supabase loading on a fake client: request count, round trips, 2500-row paging
npm run check:tasks    # work-to-do rules, SAR item status, upload type and size limits
npm run perf:scoring   # time spent computing scores on the full data set
```

## Performance

Measured on 2 December 2026, before and after the loading work.

| Measure | Before | After |
|---------|--------|-------|
| Requests before the first screen of data | 48 (three full loads) | 9 (one per table) |
| Round trips until data shows (fake client, 200 ms each) | 4.2 (835 ms) | 1.1 (216 ms) |
| JavaScript for the first load, Supabase build (raw / gzip) | 790 / 213 kB | 581 / 174 kB |
| Lighthouse mobile, login page: score, LCP, blocking time | 69, 3334 ms, 1145 ms | 73, 3200 ms, 859 ms |
| Lighthouse desktop, login page: score, LCP | 99, 694 ms | 99, 681 ms |
| Header seal image (1x / 2x screens) | 183 / 217 kB | 23 / 63 kB |
| Font files in the build | 8 (woff2 and woff) | 4 (woff2) |
| Rescoring after one status change | 5.7 ms | 2.4 ms |
| One status change on screen, median of 30, 4x slower CPU | 104 ms | 80 ms |

The Lighthouse rows compare the old and new Supabase builds served by `npm run preview` on the same computer. Request and round-trip figures come from `npm run check:load`, not from the live database.

What changed:

- The first load is shown as soon as it arrives. The reload that follows the realtime subscription runs after it instead of discarding it.
- Each table takes one request (paged in steps of 1000 only when it holds more) and reads only the columns the app uses.
- The header and a placeholder appear as soon as someone is signed in.
- Reports and admin forms download when first opened. The seed data and the Supabase Functions client are left out of the Supabase build. (The Storage client was added back for SAR evidence after these measurements.)
- Scores are recomputed only for files that changed.
- Files under `/assets` are cached for a year (their names change with their content), brand images for a day.

Each request is recorded as a `performance` measure (`sb:load` and `sb:<table>`, with the row count). Read them in the browser console with `performance.getEntriesByType('measure')`.

### Hosting notes

- **Region.** For users in India the Supabase project should be in Mumbai (`ap-south-1`). A project cannot be moved: create a new project there, run the migrations and the seed, and re-create the accounts. Data entered since the seed has to be copied across separately.
- **No keep-alive job.** A free-plan project that is idle can be paused or slow on its first request. A daily keep-alive was considered and left out: it would have to read without signing in, and no table allows that. Opening one up, or putting a stronger key on the server, would weaken the access rules. The trade-off is that the first visit after a long quiet spell can be slow, and a paused project has to be restored from the Supabase dashboard.

## Future scope

- Faculty logins so maintainers can update their own files.
- Excel / PDF export of reports and periodic summaries for the HoD.

## Team

| Name | USN | Role |
|------|-----|------|
| _Add name_ | _Add USN_ | _Add role_ |
| _Add name_ | _Add USN_ | _Add role_ |

**Guide:** _Add guide's name and designation_
