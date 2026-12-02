# System Architecture Document

| | |
|---|---|
| **Project** | Department Files – QAR / NBA File Tracking Dashboard |
| **Institution** | Maharaja Institute of Technology Mysore, Department of Computer Science and Engineering |
| **Document version** | 1.0 (December 2026) |
| **Live system** | <https://file-tracking-dashboard.vercel.app> |

---

## Contents

1. [Introduction](#1-introduction)
2. [System overview](#2-system-overview)
3. [Architectural style and key decisions](#3-architectural-style-and-key-decisions)
4. [System context](#4-system-context)
5. [Logical architecture (layers)](#5-logical-architecture-layers)
6. [Module description](#6-module-description)
7. [Data architecture](#7-data-architecture)
8. [Process flows](#8-process-flows)
9. [Use cases](#9-use-cases)
10. [Deployment architecture](#10-deployment-architecture)
11. [Security architecture](#11-security-architecture)
12. [Non-functional requirements](#12-non-functional-requirements)
13. [Testing and quality assurance](#13-testing-and-quality-assurance)
14. [Technology stack](#14-technology-stack)
15. [Limitations and future scope](#15-limitations-and-future-scope)
16. [Appendix: diagram index](#16-appendix-diagram-index)

---

## 1. Introduction

### 1.1 Purpose

This document describes the architecture of the Department Files system: its components, how they interact, how data is stored and secured, and how the system is deployed. It is written for evaluators, the department's IQAC/NBA coordinators and future maintainers.

### 1.2 Scope

The system tracks the completion of the department's accreditation files (D, A and P files listed in the *Revised File Allocation 2026-27*). There are **no physical document uploads**. Each file is represented by a checklist, and its completion is calculated from the status of the checklist items in each academic year and semester.

### 1.3 Definitions

| Term | Meaning |
|------|---------|
| QAR | Quality Audit Report, the department's internal audit of its files |
| NBA / SAR | National Board of Accreditation / Self-Assessment Report |
| D files | Department files, D01 to D33 |
| A files | Academic files, A01 to A52, held inside D13 |
| P files | Program files, P01 to P28 (with sub-parts P08.1–P08.3 and P11.1–P11.2) |
| Criteria C1–C9 | The NBA criteria under which files are presented |
| Period | One academic year and semester, for example *2026-27 Odd* |
| RLS | Row-level security: PostgreSQL policies that decide which rows a user may read or write |
| SPA | Single-page application |

---

## 2. System overview

### 2.1 Problem

The department maintains 112 accreditation files, each owned by a faculty member and presented under one of the NBA criteria. Their status was tracked on paper checklists, which made it hard to see overall readiness, find files that need attention, or keep history across academic years.

### 2.2 Solution

A web dashboard that:

- lists every file in the official order (D01–D12, D13 containing A01–A52, D14–D33, then P01–P28);
- keeps a checklist per file, with a status per item for every academic year and semester (Completed, Not completed, N/A; older data may still hold Partial), with an optional remark per item and period;
- calculates completion percentages for each file, each domain (D, A, P) and the department overall, and classifies them into score bands;
- lets the single admin edit everything, while two view-only accounts see every change **live**, without refreshing;
- produces reports: files needing attention, criteria-wise and faculty-wise views, a printable QAR sheet and a full activity log.

### 2.3 Users

| Role | Accounts | Capabilities |
|------|----------|--------------|
| Admin | 1 | Everything a viewer can do, plus all edits: statuses, remarks, file fields, checklist items, years, files, faculty and criteria |
| Viewer | 2 | Read-only access to every view and report |

---

## 3. Architectural style and key decisions

The system is a **client–server application using a Backend-as-a-Service (BaaS)**. The client is a React single-page application; the server side is Supabase (managed PostgreSQL with authentication, a generated REST API and a realtime change stream). There is no custom application server.

| # | Decision | Reason |
|---|----------|--------|
| 1 | **Layered SPA** (presentation → state → domain logic → data access) | Keeps UI, business rules and storage independent, so each can change without the others |
| 2 | **Repository pattern** (`Repo` and `AuthService` interfaces) | The whole UI talks to one interface. Two implementations exist: `LocalRepo` (browser storage, offline demo) and `SupabaseRepo` (production). The backend is chosen by one setting, `VITE_DATA_BACKEND` |
| 3 | **Security enforced in the database** (RLS) | The browser is not trusted. Even if the UI were bypassed, PostgreSQL refuses writes from anyone who is not the admin |
| 4 | **Scores are computed, never stored** | Percentages are derived from item statuses on every change, so they can never go out of date or disagree with the checklist |
| 5 | **Realtime push** (Supabase Realtime over WebSocket) | Meets the client requirement that viewers see the admin's edits live |
| 6 | **Audit log written by database triggers** | Every change is logged in the same transaction as the change itself; the log cannot be forged or edited from the app |
| 7 | **Per-file academic years** | Each file keeps its own list of years, so a file is scored only for the years in which it is tracked |
| 8 | **Seed data generated from the official allocation document** | The 116 file rows are read from the department's `.docx`, so the system matches the official allocation exactly |

---

## 4. System context

![System context diagram](diagrams/01-system-context.png)

*Figure 1 – System context.* Users reach the app through a browser. The app's static files are served by Vercel's CDN. All data, sign-in and live updates come from Supabase: Auth for sign-in, the REST API for reads and writes, and Realtime for change notifications over a secure WebSocket.

---

## 5. Logical architecture (layers)

![Layered architecture diagram](diagrams/02-layered-architecture.png)

*Figure 2 – Layered architecture.*

| Layer | Location | Responsibility |
|-------|----------|----------------|
| 1. Presentation | `src/components/` | Screens and widgets: login, domain cards, file tiles, period checklists, remarks, reports, QAR sheet, activity log. Shows edit controls only to the admin |
| 2. Application state | `src/store.tsx` | One React context holding the signed-in user, the full data state, the current period and a score cache. Exposes *actions* (set status, edit file, add year, …) to the UI |
| 3. Domain logic | `src/lib/` | Pure functions with no UI or storage code: scoring rules and bands, current-period calculation, faculty name matching and bulk-edit rules |
| 4. Data access | `src/repo/`, `src/auth/` | The `Repo` and `AuthService` interfaces and their local and Supabase implementations. Converts between database rows and app types |
| 5. Persistence | browser / Supabase | `localStorage` in demo mode; PostgreSQL in production |

Each layer depends only on the layer below it. No component imports a repository or the Supabase client directly.

---

## 6. Module description

| Module | File(s) | Description |
|--------|---------|-------------|
| Login | `LoginScreen.tsx`, `auth/*` | Email + password sign-in. The role (admin/viewer) is read from the `profiles` table, never from user-editable metadata |
| Files dashboard | `DomainBoxes.tsx`, `DomainFilesPanel.tsx` | Three domain cards (D, A, P) with all-years score, band, one coloured dot per file and counts of complete / in-progress / not-started files. Hover, keyboard focus or the touch *Files* toggle opens a panel of file chips with preview cards; a chip opens and focuses its file |
| File tiles | `FileList.tsx`, `FileDetails.tsx` | Compact tile per file (code, title, one-line description, score). Expands to full details, the file's years and a checklist per period. D13 expands into the A files |
| Checklist and remarks | `Checklist.tsx` | Status chips per item and period (a legacy Partial shows read-only); a remark per item and period and one per file and period; *All completed* / *All N/A* shortcuts for the admin |
| Settings and inline editing | `AdminForms.tsx`, `FileList.tsx`, `FileDetails.tsx` | Admin-only Settings menu: *Edit* makes every open file editable in place (Save sends only changed fields), *Add year* adds a year to every file in one step, *Add file* |
| Needs attention | `Insights.tsx` | Files scoring below 70%, lowest first |
| Criteria / People / Faculty | `Insights.tsx`, `FacultyView.tsx`, `CriteriaAdmin.tsx` | Criteria-wise and person-wise readiness; admin tools to rename or reassign faculty and bulk-edit criteria |
| QAR sheet | `QarSheet.tsx` | Printable sheet in the format of the department's QAR form |
| Activity log | `ActivityLog.tsx` | Latest 500 changes: who, what and when |
| Scoring engine | `lib/scoring.ts` | Status weights, period / file / domain / overall scores, score bands, current period |
| Repositories | `repo/LocalRepo.ts`, `repo/SupabaseRepo.ts` | All reads and writes; realtime subscription; permission check before every write |

---

## 7. Data architecture

### 7.1 Entity–relationship diagram

![Entity relationship diagram](diagrams/04-er-diagram.png)

*Figure 3 – Database schema (Supabase / PostgreSQL).*

### 7.2 Tables

| Table | Primary key | Purpose |
|-------|-------------|---------|
| `profiles` | `user_id` | Links a sign-in account to its display name and role (`admin` or `viewer`) |
| `academic_years` | `ay` | Catalogue of valid academic years (format `2026-27`) |
| `files` | `id` (unique `code`) | One row per tracked file with all its attributes: domain, order, title, description, maintainers, presentation criteria, related criteria, physical location, notes |
| `file_years` | `file_id, ay` | The academic years in which each file is tracked |
| `checklist_items` | `id` | Checklist items of a file, in order, with an optional note and a *repeating* flag |
| `item_status` | `item_id, ay, sem` | Status of one item in one period, and its optional remark (`remark`, up to 500 characters). A missing row means *Not completed* |
| `file_remarks` | `file_id, ay, sem` | The admin's remark on a file for one period, usually explaining why it is incomplete |
| `faculty` | `id` (unique `name`) | Staff list used for suggestions, renaming and reassignment |
| `criteria` | `id` (C1–C9) | Criterion titles and coordinators |
| `activity_log` | `id` | Append-only audit trail written by triggers |

**Integrity rules enforced by the database:** file codes must match `D01`, `A08`, `P08.1` style; the domain must match the code's first letter; criteria must be C1–C9; semesters must be Odd or Even; statuses must be one of four values (Partial is still allowed for older rows); an item remark is 1 to 500 characters; deleting a file cascades to its items, statuses, remarks and years.

### 7.3 Scoring model

![Scoring flow](diagrams/08-scoring-flow.png)

*Figure 4 – How completion percentages are derived.*

- Item weights: Completed = 1, Not completed = 0, **N/A is excluded** from the average. Partial is no longer offered; an older Partial still counts 0.5.
- **Period score** of a file = average of its item weights in that period.
- **File total** = average of its period scores across its own years, up to the current period. Periods with nothing to score are left out.
- **D13** = average of the A files' totals. **Domain** = average of its files' totals. **Overall** = average of D and P (A is counted once, through D13).
- **Bands:** 95 and above Excellence, 80–94 Compliant, 70–79 Moderate gaps, below 70 Intensive intervention.
- **Current period** is derived from today's date: the academic year starts in August; Odd = August–January, Even = February–July.

### 7.4 Data pipeline (initial data)

![Seed data pipeline](diagrams/09-data-pipeline.png)

*Figure 5 – Seed data pipeline.* `build_seed.py` reads the three tables of the official allocation document and a file of one-line descriptions, and writes `seed.json` (116 rows: 33 D including D13, 52 A, 31 P; 31 faculty; criteria C1–C9; four starter checklist items per file; years 2022-23 to 2026-27). `build_seed_sql.ts` turns it into `seed.sql` for Supabase. Data edited in demo mode can be exported and imported into Supabase.

---

## 8. Process flows

### 8.1 Sign-in

![Sign-in sequence](diagrams/06-sequence-login.png)

*Figure 6 – Sign-in sequence.* An account without a `profiles` row is signed out immediately, so only accounts created and assigned a role by the department can use the system.

### 8.2 Status update with live propagation

![Status update sequence](diagrams/05-sequence-status-update.png)

*Figure 7 – Admin changes a checklist status; a viewer sees it live.* The write is checked by RLS, logged by a trigger in the same transaction, confirmed to the admin, and pushed to every signed-in viewer through Realtime. If a viewer's connection drops, the app reloads all data on reconnect so no change is missed.

---

## 9. Use cases

![Use case diagram](diagrams/07-use-case.png)

*Figure 8 – Use cases.* The admin inherits every viewer use case and adds the management use cases.

---

## 10. Deployment architecture

![Deployment diagram](diagrams/03-deployment.png)

*Figure 9 – Deployment.*

| Element | Role |
|---------|------|
| GitHub (`main` branch) | Source of truth. Every push triggers a deployment |
| Vercel | Builds the app (`tsc -b && vite build`) and serves the static files from its CDN with security headers. The build refuses to deploy demo mode or a secret key |
| Supabase | Hosts PostgreSQL, Auth and Realtime. Schema changes are versioned SQL migrations in `supabase/migrations/`, applied with `supabase db push` |
| Browser | Runs the whole application. Needs only HTTPS and WSS access to Supabase |

---

## 11. Security architecture

| Concern | Control |
|---------|---------|
| Authentication | Supabase Auth with email and password. Public sign-up is switched off; accounts are created by the department |
| Authorisation | RLS on every table: any signed-in user may read; only `is_admin()` may insert, update or delete. The role is stored in `profiles`, which users can read (own row only) but never change |
| Defence in depth | The UI hides edit controls from viewers and the repositories refuse non-admin writes, but the database is the final authority |
| Audit trail | `activity_log` is written only by a function in a private schema that the API does not expose. Nobody, including the admin, can insert, edit or delete log rows through the app |
| Secrets | Only the publishable (anon) key is shipped to the browser. The service-role key is never used in the app; the Vercel build fails if a secret key is configured |
| Transport and browser | HTTPS / WSS only. Content-Security-Policy allows scripts from the app itself and connections only to `*.supabase.co`; clickjacking is blocked with `X-Frame-Options: DENY` |
| Input validation | Database `check` constraints on codes, criteria, semesters, statuses and year format; the app validates the same rules before sending |

---

## 12. Non-functional requirements

| Attribute | How it is met |
|-----------|---------------|
| Performance | The full data set (116 files, about 460 checklist items) is loaded once per sign-in and updated incrementally from realtime events. Scores are memoised per period and recomputed only when data changes |
| Real-time consistency | Admin edits reach viewers within about a second; the screen changes only after the database confirms a write |
| Availability | Static app on a global CDN; managed database. Demo mode works fully offline |
| Scalability | New files, checklist items, years and faculty are data, not code. A new academic year needs no code change |
| Usability | Official file order and codes; compact tiles that expand on click; colour-coded bands with text labels; search by code, title or maintainer; print-ready QAR sheet |
| Accessibility | Keyboard-operable controls, `aria-expanded` on expandable elements, text labels beside colours, contrast checked against WCAG AA, reduced-motion support |
| Maintainability | Strict TypeScript, layered structure, one source for scoring rules, versioned migrations, automated checks |
| Portability | Runs in any modern browser on desktop or mobile |

---

## 13. Testing and quality assurance

| Check | Command | What it verifies |
|-------|---------|------------------|
| Type check and build | `npm run build` | The whole code base compiles under strict TypeScript and bundles for production |
| Scoring tests | `npm run check:scoring` | Status weights, N/A handling, per-period and all-years totals, files with no years, D13 container scoring, faculty matching rules, seed counts, local-data migrations |
| Database tests | `npm run check:sql` | Runs every migration on an in-memory PostgreSQL (PGlite) and checks RLS (viewers cannot write any table), RPC functions, activity-log triggers and wording, rollback on failure, the backfill and `seed.sql` |
| Manual realtime test | two browsers | Admin and viewer signed in at once; every edit appears in the viewer's window without a refresh |

---

## 14. Technology stack

| Layer | Technology | Why it was chosen |
|-------|------------|-------------------|
| UI framework | React 19 + TypeScript (strict) | Component model suits the nested domain → file → period → checklist structure; static types catch errors early |
| Build tool | Vite | Fast development server and optimised production builds |
| Styling | Tailwind CSS v4 | Consistent design tokens (MIT Mysore navy and orange) without custom CSS files |
| Animation | framer-motion | Smooth expand / collapse of cards and tiles, with reduced-motion support |
| Backend | Supabase (PostgreSQL, Auth, Realtime, PostgREST) | Relational data with row-level security, built-in auth and live updates, with no server code to maintain |
| Hosting | Vercel | Automatic deployment from GitHub, global CDN, security headers |
| Data tooling | Python (`python-docx`), `tsx`, PGlite | Seed generation from the official document; offline database tests |

---

## 15. Limitations and future scope

**Current limitations**

- Adding a file in Supabase mode is two requests (the file, then its years). If the second fails, the file exists with no years and the admin adds them manually.
- The upper two score bands (Excellence, Compliant) and the semester months are assumptions to be confirmed with the department.
- Free-tier Supabase projects pause after a week without activity and must be restored from the dashboard.

**Future scope**

- **SAR module:** a separate page for the Self-Assessment Report, linked to this dashboard, with PDF attachment support.
- Faculty logins so each maintainer can update their own files, with per-file write permissions.
- Export of reports to Excel / PDF and scheduled email summaries for the HoD.
- Combining *Add file* and its years into one database function so it is a single transaction.

---

## 16. Appendix: diagram index

| Figure | Diagram | Source (editable) |
|--------|---------|-------------------|
| 1 | System context | `docs/diagrams/01-system-context.mmd` |
| 2 | Layered architecture | `docs/diagrams/02-layered-architecture.mmd` |
| 3 | Entity–relationship | `docs/diagrams/04-er-diagram.mmd` |
| 4 | Scoring flow | `docs/diagrams/08-scoring-flow.mmd` |
| 5 | Seed data pipeline | `docs/diagrams/09-data-pipeline.mmd` |
| 6 | Sign-in sequence | `docs/diagrams/06-sequence-login.mmd` |
| 7 | Status update sequence | `docs/diagrams/05-sequence-status-update.mmd` |
| 8 | Use cases | `docs/diagrams/07-use-case.mmd` |
| 9 | Deployment | `docs/diagrams/03-deployment.mmd` |

The diagrams are written in Mermaid. Each has an `.svg` (scalable, for slides) and a `.png` (for documents) next to its source. To regenerate after editing: `npx @mermaid-js/mermaid-cli -i docs/diagrams/<name>.mmd -o docs/diagrams/<name>.png -s 2 -b white`.
