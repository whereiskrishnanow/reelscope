-- ReelScope: one row per analyzed Reel, owned by the signed-in (or anonymous) user.
create table if not exists public.reports (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  title text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  data jsonb not null,
  primary key (user_id, id)
);

create index if not exists reports_user_created_idx on public.reports (user_id, created_at desc);

alter table public.reports enable row level security;

drop policy if exists "Read own reports" on public.reports;
drop policy if exists "Insert own reports" on public.reports;
drop policy if exists "Update own reports" on public.reports;
drop policy if exists "Delete own reports" on public.reports;

create policy "Read own reports" on public.reports
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Insert own reports" on public.reports
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Update own reports" on public.reports
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Delete own reports" on public.reports
  for delete to authenticated using ((select auth.uid()) = user_id);
