# Madre (v2)

Project management for an agency team: projects, tasks, clients, project reports,
and email/WhatsApp alerts. Vite + React + Supabase, deployed on Vercel.

> v2 is a rebuild on the `v2` branch. The previous app stays on `main` until v2 replaces it.
>
> **V3 (in progress, `v3` branch)** gives Madre the exact look and behaviour of the Pane sample
> (`Madre V3/pane/index.html`), phase by phase. Phase 1 — glass re-skin — ports the sample's stylesheet
> (`src/styles/pane.css`), shell, island and Settings. Phase 2 adds the sample's Home (Today view), the Tasks
> board across projects, the focus timer in the island, and alerts held during focus. Phase 3 rebuilds
> Projects (cards, with Clients on the same page), Calendar, Insights and Team to the sample.
> Phase 4 adds live updates (Supabase Realtime), a personal notifications bell, the sample's motion, and a
> smaller first load (pages and libraries load separately; low-power glass on slow devices).
> Apply `supabase/migrations/20261129000000_v3_appearance.sql`, `20261130000000_v3_events_focus.sql`,
> `20261201000000_v3_capacity.sql` and `20261202000000_v3_realtime.sql`: until then appearance and focus are
> kept per browser, meetings can't be saved, everyone's capacity is 32h, and teammates' changes appear on a
> 30-second refresh instead of live.

## Stack

- **React 18 + Vite**, **React Router** (real URLs), **TanStack Query** (server data)
- **Tailwind CSS v4** — colour tokens live in `src/index.css` (`bg-surface`, `text-muted`, …), so light/dark works without per-component `dark:` classes
- **Supabase** — auth, Postgres with row-level security, storage for project files
- **Vercel** — static app + `api/` serverless functions

## Project structure

```
src/
  main.jsx              Providers (Query, Auth) and theme bootstrap
  App.jsx               Routes + sign-in / onboarding / app gate
  auth/AuthProvider.jsx Session, current member and workspace
  layouts/AppLayout.jsx Sidebar (desktop) and drawer (mobile)
  components/ui.jsx     Shared UI kit: Button, Input, Card, Avatar, Logo, …
  components/icons.jsx  Inline SVG icons
  pages/                One file per screen
  lib/                  supabase client, theme
api/alerts.js           Instant alerts: task assigned, task blocked
api/cron/daily-reminders.js  Morning summary email + WhatsApp for overdue / due today
api/_lib/               Shared server code: delivery, message content, exactly-once bookkeeping
supabase/migrations/    v2 schema, then small follow-up migrations
```

## Data model

| Table | Purpose |
|---|---|
| `workspaces` | The agency. Has a `join_code` teammates use to join. |
| `members` | One per user (auto-created on sign-up). Role `admin` or `member`, WhatsApp number, alert preferences. |
| `clients` | Agency clients. |
| `projects` | Belongs to a workspace, optionally a client; has an owner, status, dates, budget. |
| `tasks` | Belongs to a project; assignee, status, priority, due date. |
| `comments` | On a project or a task. |
| `activity` | Written by database triggers on task/project/comment changes. Feeds reports and Home. |
| `notifications_sent` | Server-side log so each alert is sent once. |

Project files live in the private `project-files` storage bucket under `<workspace_id>/<project_id>/`.
Row-level security limits every member to their own workspace.

## Setting up

v2 has its own Supabase project (**Madre V2**), separate from the live v1 project (**Madre**).

1. Apply the migrations in `supabase/migrations/`, oldest first: paste each into the SQL editor and run it.
2. Optionally load demo data: paste `supabase/seed.sql` and run it (see below).
3. In Supabase → Authentication → URL configuration, set the Site URL to your app URL (used by
   confirmation and password-reset emails).
4. Copy `.env.example` to `.env.local` and fill in `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`
   from Madre V2 (Settings → API Keys).
5. `npm install` then `npm run dev`.

A member row is created on a user's first sign-in (`ensure_member()`), so accounts copied over from v1
work too. The first person to create a workspace becomes its admin. Everyone else chooses
**Join a team** and enters the code shown in Settings.

## Demo data

`supabase/seed.sql` creates a demo workspace (join code `DEMO2026`) with 5 team members, 4 clients,
6 projects, 29 tasks, comments and activity history. Due dates are relative to the day it runs, so there are
always overdue, due-today and blocked tasks to test with. Paste it into the Supabase SQL editor to load it;
re-running it resets the demo.

Every demo user's password is `MadreDemo2026!`. Sign in as `ada@example.com` (admin), or as
`tunde@`, `chioma@`, `ifeanyi@` or `zainab@example.com` (members).

## Project reports

Every project has a **Report** button (`/projects/<id>/report`). Choose *Last 7 days* (a weekly standup),
*Last 30 days* or *Whole project*. The report shows health (on track / at risk / off track, with the reason),
progress, overdue and blocked work, what's due next, tasks completed per week, a per-person breakdown, every
task, recent discussion and activity.

It is a self-contained HTML document (`src/lib/report.js`): what you see in the app is exactly what
**Download** saves (an `.html` file that opens anywhere and can be emailed to clients) and what
**Print / PDF** prints. Choose "Save as PDF" in the print dialog for a PDF.

## Alerts (email + WhatsApp)

| Alert | When | To | Channels |
|---|---|---|---|
| Task assigned | As soon as someone assigns a task (not to themselves) | Assignee | Email, WhatsApp |
| Task blocked | As soon as a task is marked Blocked | Project owner | Email, WhatsApp |
| Daily summary | Every morning at 07:00 Lagos time (Vercel Cron, `vercel.json`) | Anyone with overdue / due today / due tomorrow tasks, or blocked tasks in projects they own | Email |
| Overdue, due today | Same morning run, max 3 per person, most urgent first | Assignee | WhatsApp |

- Each member chooses email and/or WhatsApp and their number (Settings, step 6). Defaults: email on, WhatsApp off.
- Every alert is written to `notifications_sent` *before* it is sent, guarded by a unique key, so retries
  and repeated cron runs never send twice. A failed send removes its record so the next run retries.
- Overdue WhatsApp messages go out once per due date, not every day.
- Projects that are on hold or done don't generate reminders.
- Addresses on reserved test domains (`example.com`, `.test`, …) are never emailed, which keeps the demo data safe.
- Set `ALERTS_DRY_RUN=true` to see who would be alerted without sending or recording anything.

Server settings (`.env.local` locally, Vercel → Settings → Environment Variables in production):
`SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET`, `ALERTS_APP_URL`, plus the Resend and WhatsApp keys. See `.env.example`.

To run the morning job by hand: `curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:5174/api/cron/daily-reminders`.

## Scripts

| Command | |
|---|---|
| `npm run dev` | Dev server on port 5174 (also serves `api/` routes locally) |
| `npm run build` | Production build to `dist/` |
| `npm run test:email` / `test:whatsapp` | Send a test alert |
