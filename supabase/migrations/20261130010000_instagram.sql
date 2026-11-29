-- Instagram connections (Instagram API with Instagram Login).
-- Access tokens are server-only: RLS is on with no policies, so browsers can't read this
-- table at all. Only the `instagram` Edge Function (service role) touches it.
create table if not exists public.instagram_connections (
  user_id uuid primary key references auth.users (id) on delete cascade,
  ig_user_id text not null,
  username text not null,
  account_type text,
  access_token text not null,
  token_expires_at timestamptz not null,
  token_issued_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.instagram_connections enable row level security;
revoke all on public.instagram_connections from anon, authenticated;
