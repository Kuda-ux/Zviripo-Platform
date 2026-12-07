-- Reverse marketplace: consumer requests + merchant responses.
--
-- requests: a consumer describes something they need (product, service,
-- labour). Visible to all authenticated users — discovery is the point.
-- request_responses: a business member offers to fulfil it. The requester
-- accepts or declines; merchants can withdraw their own response.

create type public.request_status as enum ('open', 'fulfilled', 'closed', 'expired');
create type public.request_response_status as enum ('sent', 'accepted', 'declined', 'withdrawn');

create table public.requests (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles(id) on delete cascade,
  description text not null check (char_length(description) between 3 and 1000),
  area text check (area is null or char_length(area) <= 120),
  budget_minor bigint check (budget_minor is null or budget_minor > 0),
  currency_code text check (currency_code is null or currency_code in ('USD', 'ZWG')),
  needed_by date,
  status public.request_status not null default 'open',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.request_responses (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.requests(id) on delete cascade,
  business_id uuid not null references public.businesses(id) on delete cascade,
  -- Denormalised so the requester can see who responded without needing
  -- membership read access to the businesses table.
  business_name text not null check (char_length(business_name) between 1 and 160),
  profile_id uuid not null references public.profiles(id),
  message text not null check (char_length(message) between 1 and 1000),
  offer_price_minor bigint check (offer_price_minor is null or offer_price_minor > 0),
  currency_code text check (currency_code is null or currency_code in ('USD', 'ZWG')),
  status public.request_response_status not null default 'sent',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (request_id, business_id)
);

create index requests_status_area_idx on public.requests(status, area, created_at desc);
create index request_responses_request_idx on public.request_responses(request_id, created_at desc);
create index request_responses_business_idx on public.request_responses(business_id, created_at desc);

create trigger requests_updated_at before update on public.requests
  for each row execute function public.set_updated_at();
create trigger request_responses_updated_at before update on public.request_responses
  for each row execute function public.set_updated_at();

alter table public.requests enable row level security;
alter table public.request_responses enable row level security;

-- Helper: is the current user the requester of this request?
create or replace function public.requester_is_involved(target_request_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.requests r
    where r.id = target_request_id and r.requester_id = (select auth.uid())
  );
$$;

revoke all on function public.requester_is_involved(uuid) from public, anon;
grant execute on function public.requester_is_involved(uuid) to authenticated;

-- Requests: any authenticated user can browse open requests; owners manage
-- their own.
create policy requests_select_authenticated on public.requests
  for select to authenticated using (status <> 'closed' or requester_id = (select auth.uid()));
create policy requests_insert_own on public.requests
  for insert to authenticated with check (requester_id = (select auth.uid()));
create policy requests_update_own on public.requests
  for update to authenticated
  using (requester_id = (select auth.uid()))
  with check (requester_id = (select auth.uid()));

-- Responses: the requester and the responding business's members can see
-- them. Only business members can create one, for their own business.
create policy responses_select_involved on public.request_responses
  for select to authenticated using (
    profile_id = (select auth.uid())
    or requester_is_involved(request_id)
    or public.is_business_member(business_id)
  );
create policy responses_insert_member on public.request_responses
  for insert to authenticated with check (
    profile_id = (select auth.uid())
    and public.is_business_member(business_id)
    and exists (
      select 1 from public.requests r
      where r.id = request_id and r.status = 'open'
    )
  );
create policy responses_update_involved on public.request_responses
  for update to authenticated
  using (
    profile_id = (select auth.uid())
    or exists (
      select 1 from public.requests r
      where r.id = request_id and r.requester_id = (select auth.uid())
    )
  )
  with check (
    profile_id = (select auth.uid())
    or exists (
      select 1 from public.requests r
      where r.id = request_id and r.requester_id = (select auth.uid())
    )
  );
