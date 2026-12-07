import type { TypedSupabaseClient, Tables, Inserts } from './index';

export type Enquiry = Tables<'enquiries'>;
export type EnquiryReply = Tables<'enquiry_replies'>;

export async function createEnquiry(
  client: TypedSupabaseClient,
  input: {
    businessId: string;
    productId?: string;
    message: string;
    subject?: string;
  },
) {
  const { data: userData, error: userError } = await client.auth.getUser();
  if (userError || !userData.user) return { data: null, error: userError };

  const insert: Inserts<'enquiries'> = {
    business_id: input.businessId,
    product_id: input.productId ?? null,
    sender_id: userData.user.id,
    message: input.message,
    subject: input.subject ?? null,
  };
  const { data, error } = await client.from('enquiries').insert(insert).select().single();
  return { data, error };
}

export async function listMyEnquiries(client: TypedSupabaseClient) {
  const { data, error } = await client
    .from('enquiries')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(50);
  return { data: data ?? [], error };
}

export async function listBusinessEnquiries(client: TypedSupabaseClient, businessId: string) {
  const { data, error } = await client
    .from('enquiries')
    .select('*')
    .eq('business_id', businessId)
    .order('created_at', { ascending: false })
    .limit(100);
  return { data: data ?? [], error };
}

export async function getEnquiry(client: TypedSupabaseClient, enquiryId: string) {
  const { data, error } = await client.from('enquiries').select('*').eq('id', enquiryId).single();
  return { data, error };
}

/** Product names for a set of product ids (merchant-side context). */
export async function listProductNames(
  client: TypedSupabaseClient,
  productIds: string[],
): Promise<Record<string, string>> {
  if (!productIds.length) return {};
  const { data, error } = await client.from('products').select('id, name').in('id', productIds);
  if (error || !data) return {};
  return Object.fromEntries(data.map((p) => [p.id, p.name]));
}

export async function listReplies(client: TypedSupabaseClient, enquiryId: string) {
  const { data, error } = await client
    .from('enquiry_replies')
    .select('*')
    .eq('enquiry_id', enquiryId)
    .order('created_at', { ascending: true });
  return { data: data ?? [], error };
}

export async function replyToEnquiry(
  client: TypedSupabaseClient,
  enquiryId: string,
  message: string,
) {
  const { data: userData, error: userError } = await client.auth.getUser();
  if (userError || !userData.user) return { data: null, error: userError };

  const insert: Inserts<'enquiry_replies'> = {
    enquiry_id: enquiryId,
    sender_id: userData.user.id,
    message,
  };
  const { data, error } = await client.from('enquiry_replies').insert(insert).select().single();
  return { data, error };
}

export async function setEnquiryStatus(
  client: TypedSupabaseClient,
  enquiryId: string,
  status: Enquiry['status'],
) {
  const { data, error } = await client
    .from('enquiries')
    .update({ status })
    .eq('id', enquiryId)
    .select()
    .single();
  return { data, error };
}
