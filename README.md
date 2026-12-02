# Department Files – QAR / NBA File Tracking Dashboard

A web dashboard for the Department of Computer Science and Engineering, Maharaja Institute of Technology Mysore, to track the completion of its accreditation files (QAR / NBA) across academic years.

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
5. Provide reports for audits: files needing attention, criteria-wise and faculty-wise readiness, a printable QAR sheet and an activity log.

## Features

- **Domain dashboard:** D, A and P cards with the all-years score, band, one coloured dot per file and counts of complete / in-progress / not-started files. Hovering or focusing a card opens a panel of file chips coloured by band, each with a preview card; clicking a chip opens that file.
- **File tiles:** compact tile per file (code, title, one-line description, score) that expands to full details, the file's own academic years and a checklist per semester.
- **Checklist statuses:** Completed, Not completed and N/A for each item in each period, with *All completed* / *All N/A* shortcuts. Older data may still hold Partial, shown read-only as *Partial (legacy)*.
- **Remarks:** the admin records why a file is incomplete, per year and semester, and can add a short remark (up to 500 characters) to any checklist item.
- **Per-file years:** each file keeps its own list of academic years (2022-23 onwards). The admin adds a year to every file at once (*Settings, Add year*) and removes a year from one file in Edit mode.
- **Settings (admin only):** *Edit* turns on inline editing for every open file, *Add year* and *Add file*.
- **Reports:** Needs attention, Criteria, Faculty, People, printable QAR sheet, Activity log.
- **Live updates:** viewers see the admin's changes within about a second, with no refresh.
- **Role-based access:** enforced by the database, not only by the UI.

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
```

## Future scope

- SAR (Self-Assessment Report) page linked to this dashboard, with PDF attachments.
- Faculty logins so maintainers can update their own files.
- Excel / PDF export of reports and periodic summaries for the HoD.

## Team

| Name | USN | Role |
|------|-----|------|
| _Add name_ | _Add USN_ | _Add role_ |
| _Add name_ | _Add USN_ | _Add role_ |

**Guide:** _Add guide's name and designation_
