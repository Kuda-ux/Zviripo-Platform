-- Admin portal access control.
--
-- admin_users is the allowlist. It has RLS enabled with NO policies, so only
-- the service role (used by the admin app's API routes) can read or write it.
-- End users can never grant themselves admin access through the API.

create table public.admin_users (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  note text check (note is null or char_length(note) <= 200),
  created_at timestamptz not null default now()
);

alter table public.admin_users enable row level security;

-- Grant table privileges to service_role only; authenticated/anon get nothing
-- beyond what RLS would allow (which is nothing, since there are no policies).
revoke all on public.admin_users from public, anon, authenticated;
grant select, insert, update, delete on public.admin_users to service_role;

comment on table public.admin_users is
  'Allowlist of profiles permitted to use the admin portal. Managed via service role only.';
