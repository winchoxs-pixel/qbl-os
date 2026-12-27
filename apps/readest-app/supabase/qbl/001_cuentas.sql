-- QBL-OS (Qué buen libro): free accounts. Applied on 2026-12-27 to the
-- Supabase project "Webs", shared for now with Aldia while both are mockups.
-- QBL-OS keeps to this one table: a row per reader who signs in to QBL-OS,
-- written by the app itself (no trigger on auth.users, so Aldia's sign-ups
-- never get a row). It holds no books and nothing of what they read.
create table if not exists public.qbl_profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  name text,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  accepted_privacy_at timestamptz not null default now(),
  news_opt_in boolean not null default false
);
comment on table public.qbl_profiles is 'QBL-OS (Qué buen libro): una fila por lector que crea su cuenta en QBL-OS. Separada de Aldia; no guarda libros.';

alter table public.qbl_profiles enable row level security;

create policy "qbl: own profile read" on public.qbl_profiles
  for select to authenticated using (auth.uid() = id);
create policy "qbl: own profile insert" on public.qbl_profiles
  for insert to authenticated with check (auth.uid() = id);
create policy "qbl: own profile update" on public.qbl_profiles
  for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);
