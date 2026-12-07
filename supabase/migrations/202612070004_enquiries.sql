-- Buyer ↔ seller enquiries on marketplace listings.
--
-- enquiries: a consumer asks a business about a product (product_id nullable
-- so they can ask general questions). enquiry_replies: threaded messages from
-- either side. Only the sender and members of the business can read a thread.

create type public.enquiry_status as enum ('open', 'closed');

create table public.enquiries (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  subject text check (subject is null or char_length(subject) <= 160),
  message text not null check (char_length(message) between 1 and 1000),
  status public.enquiry_status not null default 'open',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.enquiry_replies (
  id uuid primary key default gen_random_uuid(),
  enquiry_id uuid not null references public.enquiries(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  message text not null check (char_length(message) between 1 and 1000),
  created_at timestamptz not null default now()
);

create index enquiries_business_idx on public.enquiries(business_id, status, created_at desc);
create index enquiries_sender_idx on public.enquiries(sender_id, created_at desc);
create index enquiry_replies_enquiry_idx on public.enquiry_replies(enquiry_id, created_at);

create trigger enquiries_updated_at before update on public.enquiries
  for each row execute function public.set_updated_at();

alter table public.enquiries enable row level security;
alter table public.enquiry_replies enable row level security;

-- Helper: is the current user the sender of this enquiry?
create or replace function public.enquiry_sender_is_involved(target_enquiry_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.enquiries e
    where e.id = target_enquiry_id and e.sender_id = (select auth.uid())
  );
$$;

revoke all on function public.enquiry_sender_is_involved(uuid) from public, anon;
grant execute on function public.enquiry_sender_is_involved(uuid) to authenticated;

-- Enquiries: any authenticated user can start one with a business; the sender
-- and business members can read/update.
create policy enquiries_select_involved on public.enquiries
  for select to authenticated using (
    sender_id = (select auth.uid()) or public.is_business_member(business_id)
  );
create policy enquiries_insert_sender on public.enquiries
  for insert to authenticated with check (
    sender_id = (select auth.uid())
    and exists (
      select 1 from public.businesses b
      where b.id = business_id and b.status = 'active'
    )
  );
create policy enquiries_update_involved on public.enquiries
  for update to authenticated
  using (sender_id = (select auth.uid()) or public.is_business_member(business_id))
  with check (sender_id = (select auth.uid()) or public.is_business_member(business_id));

-- Replies: participants only. Anyone in the thread (sender or business member)
-- can append; nobody can edit or delete (append-only conversation).
create policy replies_select_involved on public.enquiry_replies
  for select to authenticated using (
    exists (
      select 1 from public.enquiries e
      where e.id = enquiry_id
        and (e.sender_id = (select auth.uid()) or public.is_business_member(e.business_id))
    )
  );
create policy replies_insert_participant on public.enquiry_replies
  for insert to authenticated with check (
    sender_id = (select auth.uid())
    and exists (
      select 1 from public.enquiries e
      where e.id = enquiry_id
        and e.status = 'open'
        and (e.sender_id = (select auth.uid()) or public.is_business_member(e.business_id))
    )
  );
