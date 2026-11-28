-- Madre V3, phase 1: appearance settings from the Pane design follow each member across devices.
-- Holds { theme, wallpaper, accent, glass, reduce, session, brk } (see src/lib/appearance.js).
-- Additive only: v2 keeps working against the same database.
alter table public.members
  add column if not exists appearance jsonb not null default '{}'::jsonb;
