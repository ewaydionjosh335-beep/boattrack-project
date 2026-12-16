-- BoatTrack shared state table for Supabase Postgres.
-- Run this once in Supabase -> SQL Editor -> New query -> Run.

create table if not exists public.app_state (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);

-- Keep Row Level Security ON with no public policies so browsers cannot read
-- or overwrite raw app state directly; server.mjs accesses it server-side
-- using SUPABASE_SECRET_KEY / SUPABASE_SERVICE_ROLE_KEY.
alter table public.app_state enable row level security;

-- Explicitly grant table privileges to service_role (required on newer Supabase projects).
grant all privileges on table public.app_state to service_role;
