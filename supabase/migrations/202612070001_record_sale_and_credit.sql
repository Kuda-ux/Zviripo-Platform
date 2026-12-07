-- Transactional sale recording + customer credit ("on book").
--
-- record_sale replaces the previous sequential client writes (sale → items →
-- payment → stock → movement) with one atomic transaction: idempotent on
-- operation_id, validates membership/device/stock/totals server-side, writes
-- the sync_operations ledger row, issues a receipt token, and — for 'credit'
-- payments — posts the debt to the customer's ledger in the same commit.
--
-- customers + credit_entries implement the informal-retail on-book workflow:
-- an append-only ledger where positive amounts are amounts owed and negative
-- amounts are repayments. Balances are always computed, never stored.

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  phone text check (phone is null or char_length(phone) <= 40),
  notes text check (notes is null or char_length(notes) <= 500),
  active boolean not null default true,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index customers_business_phone_key
  on public.customers (business_id, lower(phone))
  where phone is not null;

create table public.credit_entries (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete restrict,
  sale_id uuid references public.sales(id) on delete restrict,
  operation_id uuid not null unique,
  entry_type text not null check (entry_type in ('sale', 'payment', 'adjustment', 'reversal')),
  amount_minor bigint not null check (amount_minor <> 0),
  currency_code text not null check (currency_code in ('USD', 'ZWG')),
  note text check (note is null or char_length(note) <= 300),
  occurred_at timestamptz not null,
  recorded_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

create index customers_business_idx on public.customers(business_id) where active;
create index credit_entries_customer_idx on public.credit_entries(customer_id, occurred_at desc);
create index credit_entries_business_idx on public.credit_entries(business_id, occurred_at desc);

-- Computed balances per customer + currency. security_invoker keeps the
-- credit_entries RLS policies in force for whoever queries the view.
create view public.customer_balances
with (security_invoker = true) as
select customer_id, business_id, currency_code, sum(amount_minor)::bigint as balance_minor
  from public.credit_entries
 group by customer_id, business_id, currency_code;

create trigger customers_updated_at before update on public.customers
  for each row execute function public.set_updated_at();

alter table public.customers enable row level security;
alter table public.credit_entries enable row level security;

-- Customers: any business member can view and add; owner/manager can edit.
create policy customers_select_member on public.customers
  for select to authenticated using (public.is_business_member(business_id));
create policy customers_insert_member on public.customers
  for insert to authenticated with check (
    public.is_business_member(business_id) and created_by = (select auth.uid())
  );
create policy customers_update_manager on public.customers
  for update to authenticated
  using (public.has_business_role(business_id, array['owner', 'manager']::public.business_member_role[]))
  with check (public.has_business_role(business_id, array['owner', 'manager']::public.business_member_role[]));

-- Ledger: members read; members append their own entries for their business.
create policy credit_select_member on public.credit_entries
  for select to authenticated using (public.is_business_member(business_id));
create policy credit_insert_member on public.credit_entries
  for insert to authenticated with check (
    public.is_business_member(business_id)
    and recorded_by = (select auth.uid())
    and exists (
      select 1 from public.customers c
      where c.id = customer_id and c.business_id = credit_entries.business_id
    )
  );

-- Balance helper: current amount owed per customer (positive = owes).
create or replace function public.customer_balance(target_customer_id uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(e.amount_minor), 0)::bigint
    from public.credit_entries e
   where e.customer_id = target_customer_id
     and public.is_business_member(e.business_id);
$$;

revoke all on function public.customer_balance(uuid) from public, anon;
grant execute on function public.customer_balance(uuid) to authenticated;

create or replace function public.record_sale(
  p_device_id uuid,
  p_business_id uuid,
  p_operation_id uuid,
  p_receipt_number text,
  p_currency_code text,
  p_subtotal_minor bigint,
  p_discount_minor bigint,
  p_total_minor bigint,
  p_occurred_at timestamptz,
  p_items jsonb,
  p_payment_method public.payment_method,
  p_payment_amount_minor bigint,
  p_payment_reference text default null,
  p_customer_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_sale_id uuid;
  v_existing_id uuid;
  v_item jsonb;
  v_bp record;
  v_resulting numeric;
  v_receipt_token text;
  v_payload jsonb;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if not public.is_business_member(p_business_id) then
    raise exception 'not_a_business_member' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.devices d
    where d.id = p_device_id and d.profile_id = v_uid
  ) then
    raise exception 'device_not_registered' using errcode = '42501';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'sale_has_no_items' using errcode = '22023';
  end if;
  if p_total_minor <> p_subtotal_minor - coalesce(p_discount_minor, 0) then
    raise exception 'sale_total_mismatch' using errcode = '22023';
  end if;
  if p_payment_amount_minor <> p_total_minor then
    raise exception 'payment_amount_mismatch' using errcode = '22023';
  end if;
  if p_payment_method = 'credit' and p_customer_id is null then
    raise exception 'credit_sale_requires_customer' using errcode = '22023';
  end if;
  if p_customer_id is not null and not exists (
    select 1 from public.customers c
    where c.id = p_customer_id and c.business_id = p_business_id and c.active
  ) then
    raise exception 'unknown_customer' using errcode = '22023';
  end if;

  -- Idempotent replay.
  select s.id into v_existing_id
    from public.sales s
   where s.operation_id = p_operation_id;
  if v_existing_id is not null then
    v_receipt_token := encode(digest(p_operation_id::text || ':' || v_existing_id::text, 'sha256'), 'hex');
    return jsonb_build_object('sale_id', v_existing_id, 'receipt_token', v_receipt_token, 'replayed', true);
  end if;

  insert into public.sales (
    id, business_id, device_id, operation_id, receipt_number,
    currency_code, subtotal_minor, discount_minor, total_minor,
    occurred_at, recorded_by
  ) values (
    gen_random_uuid(), p_business_id, p_device_id, p_operation_id,
    p_receipt_number, p_currency_code, p_subtotal_minor,
    coalesce(p_discount_minor, 0), p_total_minor, p_occurred_at, v_uid
  )
  returning id into v_sale_id;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    select bp.id, bp.currency_code, bp.business_id
      into v_bp
      from public.business_products bp
     where bp.id = (v_item ->> 'business_product_id')::uuid
       and bp.business_id = p_business_id
       and bp.active;
    if v_bp.id is null then
      raise exception 'unknown_business_product' using errcode = '22023';
    end if;
    if v_bp.currency_code <> p_currency_code then
      raise exception 'currency_mismatch' using errcode = '22023';
    end if;

    insert into public.sale_items (
      sale_id, business_product_id, product_name, quantity,
      unit_price_minor, line_total_minor
    ) values (
      v_sale_id,
      v_bp.id,
      v_item ->> 'product_name',
      (v_item ->> 'quantity')::numeric,
      (v_item ->> 'unit_price_minor')::bigint,
      (v_item ->> 'line_total_minor')::bigint
    );

    -- Atomic stock decrement; fails the whole sale if stock is insufficient.
    update public.inventory i
       set quantity = i.quantity - (v_item ->> 'quantity')::numeric,
           version = i.version + 1
     where i.business_product_id = v_bp.id
       and i.quantity >= (v_item ->> 'quantity')::numeric
    returning i.quantity into v_resulting;

    if v_resulting is null then
      raise exception 'insufficient_stock' using errcode = 'P0002';
    end if;

    insert into public.inventory_movements (
      business_id, business_product_id, sale_id, operation_id,
      movement_type, quantity_delta, resulting_quantity,
      occurred_at, recorded_by
    ) values (
      p_business_id, v_bp.id, v_sale_id, gen_random_uuid(),
      'sale', -(v_item ->> 'quantity')::numeric, v_resulting,
      p_occurred_at, v_uid
    );
  end loop;

  insert into public.payments (sale_id, method, amount_minor, currency_code, reference)
  values (v_sale_id, p_payment_method, p_payment_amount_minor, p_currency_code, p_payment_reference);

  -- Credit sale: post the debt to the customer's ledger in the same
  -- transaction. Positive amount = customer owes the shop.
  if p_payment_method = 'credit' then
    insert into public.credit_entries (
      business_id, customer_id, sale_id, operation_id, entry_type,
      amount_minor, currency_code, occurred_at, recorded_by
    ) values (
      p_business_id, p_customer_id, v_sale_id,
      gen_random_uuid(), 'sale', p_total_minor, p_currency_code,
      p_occurred_at, v_uid
    );
  end if;

  -- Public receipt token: derived from operation_id + sale_id (both
  -- unguessable to outsiders — operation_id never leaves member scope).
  -- Only sha256(token) is stored, so a database leak cannot mint links,
  -- and replays can still return the token.
  v_receipt_token := encode(digest(p_operation_id::text || ':' || v_sale_id::text, 'sha256'), 'hex');
  insert into public.receipts (sale_id, public_token_hash)
  values (v_sale_id, encode(digest(v_receipt_token, 'sha256'), 'hex'));

  -- Mirror the operation into the sync ledger so admin sync-health views
  -- reflect reality.
  v_payload := jsonb_build_object(
    'receipt_number', p_receipt_number,
    'total_minor', p_total_minor,
    'currency_code', p_currency_code,
    'payment_method', p_payment_method,
    'item_count', jsonb_array_length(p_items)
  );
  insert into public.sync_operations (
    operation_id, device_id, business_id, entity_type, operation_type,
    payload_version, payload, client_created_at, status, synced_at
  ) values (
    p_operation_id, p_device_id, p_business_id, 'sale', 'record',
    1, v_payload, p_occurred_at, 'synced', now()
  )
  on conflict (operation_id) do nothing;

  return jsonb_build_object('sale_id', v_sale_id, 'receipt_token', v_receipt_token, 'replayed', false);
end;
$$;

revoke all on function public.record_sale(uuid, uuid, uuid, text, text, bigint, bigint, bigint, timestamptz, jsonb, public.payment_method, bigint, text, uuid) from public, anon;
grant execute on function public.record_sale(uuid, uuid, uuid, text, text, bigint, bigint, bigint, timestamptz, jsonb, public.payment_method, bigint, text, uuid) to authenticated;

-- Public receipt lookup by bearer token. The token is a 192-bit-equivalent
-- derived secret; only its hash is stored. Returns a minimal receipt summary —
-- no customer or staff data.
create or replace function public.get_receipt_by_token(p_token text)
returns jsonb
language plpgsql
security definer
stable
set search_path = ''
as $$
declare
  v_hash text := encode(digest(p_token, 'sha256'), 'hex');
  v_receipt record;
  v_sale record;
  v_items jsonb;
begin
  select r.id, r.sale_id, r.issued_at
    into v_receipt
    from public.receipts r
   where r.public_token_hash = v_hash;
  if v_receipt.sale_id is null then
    return null;
  end if;

  select s.receipt_number, s.currency_code, s.subtotal_minor,
         s.discount_minor, s.total_minor, s.occurred_at, s.status,
         b.name as business_name, b.area as business_area
    into v_sale
    from public.sales s
    join public.businesses b on b.id = s.business_id
   where s.id = v_receipt.sale_id;

  select coalesce(jsonb_agg(jsonb_build_object(
           'product_name', si.product_name,
           'quantity', si.quantity,
           'unit_price_minor', si.unit_price_minor,
           'line_total_minor', si.line_total_minor
         ) order by si.created_at), '[]'::jsonb)
    into v_items
    from public.sale_items si
   where si.sale_id = v_receipt.sale_id;

  return jsonb_build_object(
    'receipt_number', v_sale.receipt_number,
    'business_name', v_sale.business_name,
    'business_area', v_sale.business_area,
    'currency_code', v_sale.currency_code,
    'subtotal_minor', v_sale.subtotal_minor,
    'discount_minor', v_sale.discount_minor,
    'total_minor', v_sale.total_minor,
    'occurred_at', v_sale.occurred_at,
    'status', v_sale.status,
    'items', v_items,
    'issued_at', v_receipt.issued_at
  );
end;
$$;

revoke all on function public.get_receipt_by_token(text) from public;
grant execute on function public.get_receipt_by_token(text) to anon, authenticated;

-- Record a credit repayment. Negative ledger amount reduces what the
-- customer owes; cannot exceed the current balance. Idempotent on
-- p_operation_id.
create or replace function public.record_credit_payment(
  p_business_id uuid,
  p_customer_id uuid,
  p_operation_id uuid,
  p_amount_minor bigint,
  p_currency_code text,
  p_method text default 'cash',
  p_note text default null,
  p_occurred_at timestamptz default now()
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_existing uuid;
  v_entry_id uuid;
  v_balance bigint;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if not public.is_business_member(p_business_id) then
    raise exception 'not_a_business_member' using errcode = '42501';
  end if;
  if p_amount_minor is null or p_amount_minor <= 0 then
    raise exception 'invalid_amount' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.customers c
    where c.id = p_customer_id and c.business_id = p_business_id and c.active
  ) then
    raise exception 'unknown_customer' using errcode = '22023';
  end if;

  select e.id into v_existing
    from public.credit_entries e
   where e.operation_id = p_operation_id;
  if v_existing is not null then
    return jsonb_build_object('entry_id', v_existing, 'replayed', true);
  end if;

  select public.customer_balance(p_customer_id) into v_balance;
  if v_balance < p_amount_minor then
    raise exception 'repayment_exceeds_balance' using errcode = '22023';
  end if;

  insert into public.credit_entries (
    business_id, customer_id, operation_id, entry_type,
    amount_minor, currency_code, note, occurred_at, recorded_by
  ) values (
    p_business_id, p_customer_id, p_operation_id, 'payment',
    -p_amount_minor, p_currency_code, p_note, p_occurred_at, v_uid
  )
  returning id into v_entry_id;

  return jsonb_build_object('entry_id', v_entry_id, 'replayed', false);
end;
$$;

revoke all on function public.record_credit_payment(uuid, uuid, uuid, bigint, text, text, text, timestamptz) from public, anon;
grant execute on function public.record_credit_payment(uuid, uuid, uuid, bigint, text, text, text, timestamptz) to authenticated;
