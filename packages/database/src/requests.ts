import type { TypedSupabaseClient, Tables, Inserts } from './index';

export type Request = Tables<'requests'>;
export type RequestResponse = Tables<'request_responses'>;

export interface RequestFilters {
  area?: string;
  query?: string;
  limit?: number;
  offset?: number;
}

export async function listRequests(client: TypedSupabaseClient, filters: RequestFilters = {}) {
  let builder = client
    .from('requests')
    .select('*')
    .eq('status', 'open')
    .order('created_at', { ascending: false });
  if (filters.area) builder = builder.eq('area', filters.area);
  if (filters.query) {
    builder = builder.ilike('description', `%${filters.query}%`);
  }
  builder = builder.range(filters.offset ?? 0, (filters.offset ?? 0) + (filters.limit ?? 30) - 1);
  const { data, error } = await builder;
  return { data: data ?? [], error };
}

export async function listMyRequests(client: TypedSupabaseClient, profileId: string) {
  const { data, error } = await client
    .from('requests')
    .select('*')
    .eq('requester_id', profileId)
    .order('created_at', { ascending: false })
    .limit(50);
  return { data: data ?? [], error };
}

export async function getRequest(client: TypedSupabaseClient, requestId: string) {
  const { data, error } = await client.from('requests').select('*').eq('id', requestId).single();
  return { data, error };
}

export async function createRequest(
  client: TypedSupabaseClient,
  input: {
    description: string;
    area?: string;
    budgetMinor?: number;
    currencyCode?: 'USD' | 'ZWG';
    neededBy?: string;
  },
) {
  const { data: userData, error: userError } = await client.auth.getUser();
  if (userError || !userData.user) return { data: null, error: userError };

  const insert: Inserts<'requests'> = {
    requester_id: userData.user.id,
    description: input.description,
    area: input.area ?? null,
    budget_minor: input.budgetMinor ?? null,
    currency_code: input.currencyCode ?? null,
    needed_by: input.neededBy ?? null,
  };
  const { data, error } = await client.from('requests').insert(insert).select().single();
  return { data, error };
}

export async function updateRequestStatus(
  client: TypedSupabaseClient,
  requestId: string,
  status: Request['status'],
) {
  const { data, error } = await client
    .from('requests')
    .update({ status })
    .eq('id', requestId)
    .select()
    .single();
  return { data, error };
}

export async function listResponsesForRequest(client: TypedSupabaseClient, requestId: string) {
  const { data, error } = await client
    .from('request_responses')
    .select('*')
    .eq('request_id', requestId)
    .order('created_at', { ascending: false });
  return { data: data ?? [], error };
}

/** Open requests a merchant can respond to, newest first. */
export async function listOpenRequestsForMerchants(client: TypedSupabaseClient, limit = 50) {
  const { data, error } = await client
    .from('requests')
    .select('*')
    .eq('status', 'open')
    .order('created_at', { ascending: false })
    .limit(limit);
  return { data: data ?? [], error };
}

export async function respondToRequest(
  client: TypedSupabaseClient,
  input: {
    requestId: string;
    businessId: string;
    businessName: string;
    message: string;
    offerPriceMinor?: number;
    currencyCode?: 'USD' | 'ZWG';
  },
) {
  const { data: userData, error: userError } = await client.auth.getUser();
  if (userError || !userData.user) return { data: null, error: userError };

  const insert: Inserts<'request_responses'> = {
    request_id: input.requestId,
    business_id: input.businessId,
    business_name: input.businessName,
    profile_id: userData.user.id,
    message: input.message,
    offer_price_minor: input.offerPriceMinor ?? null,
    currency_code: input.currencyCode ?? null,
  };
  const { data, error } = await client
    .from('request_responses')
    .upsert(insert, { onConflict: 'request_id,business_id' })
    .select()
    .single();
  return { data, error };
}

export async function updateResponseStatus(
  client: TypedSupabaseClient,
  responseId: string,
  status: RequestResponse['status'],
) {
  const { data, error } = await client
    .from('request_responses')
    .update({ status })
    .eq('id', responseId)
    .select()
    .single();
  return { data, error };
}

export interface BusinessResponseWithRequest extends RequestResponse {
  request: Pick<Request, 'id' | 'description' | 'area' | 'status'> | null;
}

/** Responses made by a business (its outbound offers), with request context. */
export async function listBusinessResponses(client: TypedSupabaseClient, businessId: string) {
  const { data, error } = await client
    .from('request_responses')
    .select('*')
    .eq('business_id', businessId)
    .order('created_at', { ascending: false })
    .limit(50);
  if (error || !data?.length) return { data: [] as BusinessResponseWithRequest[], error };

  const requestIds = [...new Set(data.map((r) => r.request_id))];
  const { data: requestRows, error: requestError } = await client
    .from('requests')
    .select('id, description, area, status')
    .in('id', requestIds);
  if (requestError) return { data: [] as BusinessResponseWithRequest[], error: requestError };

  const byId = new Map((requestRows ?? []).map((r) => [r.id, r]));
  return {
    data: data.map((response) => ({
      ...response,
      request: byId.get(response.request_id) ?? null,
    })),
    error: null,
  };
}
