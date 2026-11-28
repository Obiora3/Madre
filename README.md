# Madre (v2)

Project management for an agency team: projects, tasks, clients, project reports,
and email/WhatsApp alerts. Vite + React + Supabase, deployed on Vercel.

> v2 is a rebuild on the `v2` branch. The previous app stays on `main` until v2 replaces it.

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
api/notify.js           Email (Resend) + WhatsApp (Meta) delivery
supabase/migrations/    v2 schema (single migration)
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

Tables are in the `v2` schema. Project files live in the private `v2-project-files` storage bucket under `<workspace_id>/<project_id>/`.
Row-level security limits every member to their own workspace.

## Setting up

v2 shares the v1 Supabase project. All its tables, functions and its storage bucket live in a separate
`v2` Postgres schema, so v1's tables in `public` are untouched. Sign-in accounts (`auth.users`) are shared:
anyone with a v1 login can sign in to v2, and their v2 member row is created on first sign-in
(`v2.ensure_member()`), not by a trigger on `auth.users` (v1 already has one there).

1. Apply the schema: `supabase/migrations/20261107000000_v2_schema.sql` (SQL editor, or
   `npx supabase db query --linked -f <file>`).
2. In Supabase → **Settings → API → Exposed schemas**, add `v2`. Without it the API answers
   `Invalid schema: v2`.
3. Copy `.env.example` to `.env.local` and fill in `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
4. `npm install` then `npm run dev`.

The first person to create a workspace becomes its admin. Everyone else chooses **Join a team** and
enters the code shown in Settings.

## Demo data

`supabase/seed.sql` creates a demo workspace in `v2` (join code `DEMO2026`) with 5 team members, 4 clients,
6 projects, 29 tasks, comments and activity history. Due dates are relative to the day it runs, so there are
always overdue, due-today and blocked tasks to test with. Paste it into the Supabase SQL editor to load it;
re-running it resets the demo. The demo accounts also exist in the shared sign-in, but have no v1 agency, so they see no v1 data.

Every demo user's password is `MadreDemo2026!`. Sign in as `ada@example.com` (admin), or as
`tunde@`, `chioma@`, `ifeanyi@` or `zainab@example.com` (members).

## Scripts

| Command | |
|---|---|
| `npm run dev` | Dev server on port 5174 (also serves `api/` routes locally) |
| `npm run build` | Production build to `dist/` |
| `npm run test:email` / `test:whatsapp` | Send a test alert |
