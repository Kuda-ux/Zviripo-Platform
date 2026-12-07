-- Product images: per-listing image path on business_products, a public
-- Supabase Storage bucket, and the marketplace view exposes the path so
-- consumers can render listing photos.

alter table public.business_products
  add column if not exists image_path text
  check (image_path is null or char_length(image_path) <= 500);

-- Re-create the marketplace view with the image column appended. Mirrors
-- 202609200002 plus image_path.
create or replace view public.marketplace_listings
with (security_invoker = false) as
select
  bp.id as listing_id,
  bp.business_id,
  b.name as business_name,
  b.slug as business_slug,
  b.area as business_area,
  b.latitude as business_latitude,
  b.longitude as business_longitude,
  p.id as product_id,
  p.name as product_name,
  p.description as product_description,
  p.brand as product_brand,
  pc.name as category_name,
  bp.sku,
  bp.price_minor,
  bp.currency_code,
  coalesce(i.quantity, 0) as available_quantity,
  bp.is_listed,
  bp.active as product_active,
  bp.created_at,
  bp.updated_at,
  b.phone as business_phone,
  bp.image_path
from public.business_products bp
join public.products p on p.id = bp.product_id
left join public.product_categories pc on pc.id = p.category_id
join public.businesses b on b.id = bp.business_id
left join public.inventory i on i.business_product_id = bp.id
where bp.active = true
  and bp.is_listed = true
  and b.status = 'active';

grant select on public.marketplace_listings to anon, authenticated;

-- Public read bucket for listing photos. Object paths are
-- "<business_id>/<file>" so RLS can authorize by first path segment.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'media',
  'media',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do nothing;

create policy media_select_public on storage.objects
  for select using (bucket_id = 'media');

create policy media_insert_business_member on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'media'
    and public.is_business_member(((storage.foldername(name))[1])::uuid)
  );

create policy media_update_business_member on storage.objects
  for update to authenticated
  using (
    bucket_id = 'media'
    and public.is_business_member(((storage.foldername(name))[1])::uuid)
  )
  with check (
    bucket_id = 'media'
    and public.is_business_member(((storage.foldername(name))[1])::uuid)
  );

create policy media_delete_business_manager on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'media'
    and public.has_business_role(
      ((storage.foldername(name))[1])::uuid,
      array['owner', 'manager']::public.business_member_role[]
    )
  );
