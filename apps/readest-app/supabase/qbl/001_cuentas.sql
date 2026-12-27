-- QBL-OS: free accounts. Supabase Auth keeps the account itself (email,
-- sign-in dates). This table keeps one row per reader for the user base and
-- the privacy choices; it holds no books and nothing of what they read.

create table if not exists public.qbl_profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  name text,
  created_at timestamptz not null default now(),
  accepted_privacy_at timestamptz not null default now(),
  news_opt_in boolean not null default false
);

alter table public.qbl_profiles enable row level security;

-- Each reader sees and changes only their own row.
create policy "own profile: read" on public.qbl_profiles
  for select using (auth.uid() = id);
create policy "own profile: update" on public.qbl_profiles
  for update using (auth.uid() = id) with check (auth.uid() = id);

-- A row for every new account, filled from the sign-up.
create or replace function public.qbl_new_profile()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  insert into public.qbl_profiles (id, email, name)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists qbl_on_auth_user_created on auth.users;
create trigger qbl_on_auth_user_created
  after insert on auth.users
  for each row execute function public.qbl_new_profile();
