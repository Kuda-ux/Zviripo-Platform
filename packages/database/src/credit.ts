import type { TypedSupabaseClient, Tables, Inserts, Views } from './index';

export type Customer = Tables<'customers'>;
export type CreditEntry = Tables<'credit_entries'>;
export type CustomerBalance = Views<'customer_balances'>;

export interface CustomerWithBalance extends Customer {
  balance_minor: number;
  balance_currency: 'USD' | 'ZWG' | null;
}

export async function listCustomers(client: TypedSupabaseClient, businessId: string) {
  const [{ data: customers, error: customersError }, { data: balances, error: balancesError }] =
    await Promise.all([
      client
        .from('customers')
        .select('*')
        .eq('business_id', businessId)
        .eq('active', true)
        .order('name', { ascending: true }),
      client.from('customer_balances').select('*').eq('business_id', businessId),
    ]);
  if (customersError || balancesError) {
    return { data: [] as CustomerWithBalance[], error: customersError ?? balancesError };
  }
  const byCustomer = new Map<string, CustomerBalance>();
  for (const b of balances ?? []) byCustomer.set(b.customer_id, b);
  const data = (customers ?? []).map((c) => {
    const b = byCustomer.get(c.id);
    return {
      ...c,
      balance_minor: b?.balance_minor ?? 0,
      balance_currency: b?.currency_code ?? null,
    };
  });
  return { data, error: null };
}

export async function createCustomer(
  client: TypedSupabaseClient,
  input: { businessId: string; name: string; phone?: string; notes?: string },
) {
  const { data: userData, error: userError } = await client.auth.getUser();
  if (userError || !userData.user) return { data: null, error: userError };

  const insert: Inserts<'customers'> = {
    business_id: input.businessId,
    name: input.name,
    phone: input.phone ?? null,
    notes: input.notes ?? null,
    created_by: userData.user.id,
  };
  const { data, error } = await client.from('customers').insert(insert).select().single();
  return { data, error };
}

export async function getCustomer(
  client: TypedSupabaseClient,
  businessId: string,
  customerId: string,
) {
  const { data, error } = await client
    .from('customers')
    .select('*')
    .eq('id', customerId)
    .eq('business_id', businessId)
    .maybeSingle();
  return { data, error };
}

export async function listCreditEntries(
  client: TypedSupabaseClient,
  businessId: string,
  customerId?: string,
  limit = 100,
) {
  let builder = client
    .from('credit_entries')
    .select('*')
    .eq('business_id', businessId)
    .order('occurred_at', { ascending: false })
    .limit(limit);
  if (customerId) builder = builder.eq('customer_id', customerId);
  const { data, error } = await builder;
  return { data: data ?? [], error };
}

export interface CreditPaymentInput {
  businessId: string;
  customerId: string;
  operationId: string;
  amountMinor: number;
  currencyCode: 'USD' | 'ZWG';
  method?: string;
  note?: string;
  occurredAt?: string;
}

/** Records a debt repayment. Idempotent on operationId via the RPC. */
export async function recordCreditPayment(client: TypedSupabaseClient, input: CreditPaymentInput) {
  const { data, error } = await client.rpc('record_credit_payment', {
    p_business_id: input.businessId,
    p_customer_id: input.customerId,
    p_operation_id: input.operationId,
    p_amount_minor: input.amountMinor,
    p_currency_code: input.currencyCode,
    p_method: input.method ?? 'cash',
    p_note: input.note ?? null,
    p_occurred_at: input.occurredAt ?? new Date().toISOString(),
  });
  return { data, error };
}
