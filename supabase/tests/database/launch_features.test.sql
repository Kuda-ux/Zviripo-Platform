begin;

create extension if not exists pgtap with schema extensions;

select plan(21);

-- Tables introduced for launch features.
select has_table('public', 'customers');
select has_table('public', 'credit_entries');
select has_table('public', 'requests');
select has_table('public', 'request_responses');
select has_table('public', 'enquiries');
select has_table('public', 'enquiry_replies');
select has_table('public', 'admin_users');

-- Every new table must have RLS enabled.
select is(
  (select relrowsecurity from pg_class where oid = 'public.customers'::regclass),
  true,
  'customers has RLS enabled'
);
select is(
  (select relrowsecurity from pg_class where oid = 'public.credit_entries'::regclass),
  true,
  'credit_entries has RLS enabled'
);
select is(
  (select relrowsecurity from pg_class where oid = 'public.requests'::regclass),
  true,
  'requests has RLS enabled'
);
select is(
  (select relrowsecurity from pg_class where oid = 'public.request_responses'::regclass),
  true,
  'request_responses has RLS enabled'
);
select is(
  (select relrowsecurity from pg_class where oid = 'public.enquiries'::regclass),
  true,
  'enquiries has RLS enabled'
);
select is(
  (select relrowsecurity from pg_class where oid = 'public.enquiry_replies'::regclass),
  true,
  'enquiry_replies has RLS enabled'
);
select is(
  (select relrowsecurity from pg_class where oid = 'public.admin_users'::regclass),
  true,
  'admin_users has RLS enabled'
);

-- RPCs and helpers.
select has_function(
  'public',
  'record_sale',
  array['uuid', 'uuid', 'uuid', 'text', 'text', 'bigint', 'bigint', 'bigint',
        'timestamp with time zone', 'jsonb', 'payment_method', 'bigint',
        'text', 'uuid'],
  'record_sale RPC exists'
);
select has_function(
  'public',
  'get_receipt_by_token',
  array['text'],
  'get_receipt_by_token exists'
);
select has_function(
  'public',
  'record_credit_payment',
  array['uuid', 'uuid', 'uuid', 'bigint', 'text', 'text', 'text',
        'timestamp with time zone'],
  'record_credit_payment exists'
);
select has_function('public', 'customer_balance', array['uuid'], 'customer_balance exists');
select has_function(
  'public',
  'requester_is_involved',
  array['uuid'],
  'requester_is_involved exists'
);
select has_function(
  'public',
  'enquiry_sender_is_involved',
  array['uuid'],
  'enquiry_sender_is_involved exists'
);

-- Product images column on listings.
select has_column('public', 'business_products', 'image_path', 'business_products.image_path exists');

select * from finish();
rollback;
