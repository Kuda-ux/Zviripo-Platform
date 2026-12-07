import type { TypedSupabaseClient, Tables, Inserts } from './index';

function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export type Business = Tables<'businesses'>;
export type BusinessMember = Tables<'business_members'>;
export type Product = Tables<'products'>;
export type BusinessProduct = Tables<'business_products'>;
export type Inventory = Tables<'inventory'>;
export type Sale = Tables<'sales'>;
export type SaleItem = Tables<'sale_items'>;
export type Payment = Tables<'payments'>;
export type InventoryMovement = Tables<'inventory_movements'>;

export async function getBusinessesForProfile(client: TypedSupabaseClient, profileId: string) {
  const { data, error } = await client
    .from('business_members')
    .select('role, businesses(*)')
    .eq('profile_id', profileId)
    .eq('active', true);
  return {
    data:
      data?.map((row) => ({
        role: row.role,
        business: row.businesses as unknown as Business,
      })) ?? [],
    error,
  };
}

export async function createBusiness(
  client: TypedSupabaseClient,
  business: Pick<Inserts<'businesses'>, 'name'> &
    Partial<Pick<Inserts<'businesses'>, 'area' | 'phone'>>,
) {
  const { data, error } = await client
    .rpc('create_business', {
      business_name: business.name,
      business_area: business.area ?? null,
      business_phone: business.phone ?? null,
    })
    .single();
  return { data, error };
}

export async function listBusinessProducts(client: TypedSupabaseClient, businessId: string) {
  const { data, error } = await client
    .from('business_products')
    .select('*, products(*), inventory(*)')
    .eq('business_id', businessId)
    .eq('active', true)
    .order('created_at', { ascending: false });

  return {
    data:
      data?.map((row) => ({
        ...row,
        product: row.products as unknown as Product | undefined,
        inventory: row.inventory as unknown as Inventory | undefined,
      })) ?? [],
    error,
  };
}

export async function createProduct(
  client: TypedSupabaseClient,
  input: {
    product: Omit<Inserts<'products'>, 'created_by'>;
    businessProduct: Omit<Inserts<'business_products'>, 'product_id' | 'created_by'>;
    initialStock?: number;
    lowStockThreshold?: number;
  },
) {
  const { data: userData, error: userError } = await client.auth.getUser();
  if (userError || !userData.user) return { data: null, error: userError };

  const profileId = userData.user.id;

  const { data: product, error: productError } = await client
    .from('products')
    .insert({ ...input.product, created_by: profileId })
    .select()
    .single();
  if (productError || !product) return { data: null, error: productError };

  const { data: businessProduct, error: bpError } = await client
    .from('business_products')
    .insert({
      ...input.businessProduct,
      product_id: product.id,
    })
    .select()
    .single();
  if (bpError || !businessProduct) {
    return { data: null, error: bpError };
  }

  if (input.initialStock !== undefined && input.initialStock > 0) {
    const { error: invError } = await client.from('inventory').insert({
      business_product_id: businessProduct.id,
      quantity: input.initialStock,
      low_stock_threshold: input.lowStockThreshold ?? null,
    });
    if (invError) return { data: null, error: invError };

    const { error: movementError } = await client.from('inventory_movements').insert({
      business_id: input.businessProduct.business_id,
      business_product_id: businessProduct.id,
      operation_id: newId(),
      movement_type: 'opening',
      quantity_delta: input.initialStock,
      resulting_quantity: input.initialStock,
      occurred_at: new Date().toISOString(),
      recorded_by: profileId,
    });
    if (movementError) return { data: null, error: movementError };
  }

  return { data: { product, businessProduct }, error: null };
}

export async function updateStock(
  client: TypedSupabaseClient,
  input: {
    businessId: string;
    businessProductId: string;
    delta: number;
    reason: InventoryMovement['movement_type'];
  },
) {
  const { data: userData, error: userError } = await client.auth.getUser();
  if (userError || !userData.user) return { data: null, error: userError };

  const { data: current, error: currentError } = await client
    .from('inventory')
    .select('quantity')
    .eq('business_product_id', input.businessProductId)
    .single();
  if (currentError || !current) return { data: null, error: currentError };

  const resulting = Number(current.quantity) + input.delta;
  if (resulting < 0) {
    return { data: null, error: new Error('Stock cannot go negative') };
  }

  const { error: updateError } = await client
    .from('inventory')
    .update({ quantity: resulting })
    .eq('business_product_id', input.businessProductId);
  if (updateError) return { data: null, error: updateError };

  const { error: movementError } = await client.from('inventory_movements').insert({
    business_id: input.businessId,
    business_product_id: input.businessProductId,
    operation_id: newId(),
    movement_type: input.reason,
    quantity_delta: input.delta,
    resulting_quantity: resulting,
    occurred_at: new Date().toISOString(),
    recorded_by: userData.user.id,
  });
  if (movementError) return { data: null, error: movementError };

  return { data: { resulting }, error: null };
}

export async function toggleListed(
  client: TypedSupabaseClient,
  businessProductId: string,
  isListed: boolean,
) {
  const { data, error } = await client
    .from('business_products')
    .update({ is_listed: isListed })
    .eq('id', businessProductId)
    .select()
    .single();
  return { data, error };
}

export interface SaleInput {
  businessId: string;
  deviceId: string;
  operationId: string;
  receiptNumber: string;
  currencyCode: 'USD' | 'ZWG';
  subtotalMinor: number;
  discountMinor?: number;
  totalMinor: number;
  occurredAt: string;
  items: Array<{
    businessProductId: string;
    productName: string;
    quantity: number;
    unitPriceMinor: number;
    lineTotalMinor: number;
  }>;
  payment: {
    method: Payment['method'];
    amountMinor: number;
    reference?: string;
  };
  /** Required when payment.method is 'credit' — the customer who owes the balance. */
  customerId?: string;
}

export interface RecordSaleResult {
  sale_id: string;
  receipt_token: string;
  replayed: boolean;
}

/**
 * Records a sale atomically via the `record_sale` RPC: sale, items, payment,
 * stock decrement, inventory movements, receipt token and the sync_operations
 * ledger row commit in a single transaction. Idempotent on `operationId` —
 * replaying a queued sale returns the original result.
 */
export async function recordSale(client: TypedSupabaseClient, input: SaleInput) {
  const { data: userData, error: userError } = await client.auth.getUser();
  if (userError || !userData.user) return { data: null, error: userError };

  const { data, error } = await client.rpc('record_sale', {
    p_device_id: input.deviceId,
    p_business_id: input.businessId,
    p_operation_id: input.operationId,
    p_receipt_number: input.receiptNumber,
    p_currency_code: input.currencyCode,
    p_subtotal_minor: input.subtotalMinor,
    p_discount_minor: input.discountMinor ?? 0,
    p_total_minor: input.totalMinor,
    p_occurred_at: input.occurredAt,
    p_items: input.items.map((item) => ({
      business_product_id: item.businessProductId,
      product_name: item.productName,
      quantity: item.quantity,
      unit_price_minor: item.unitPriceMinor,
      line_total_minor: item.lineTotalMinor,
    })),
    p_payment_method: input.payment.method,
    p_payment_amount_minor: input.payment.amountMinor,
    p_payment_reference: input.payment.reference ?? null,
    p_customer_id: input.customerId ?? null,
  });

  return { data: (data as RecordSaleResult | null) ?? null, error };
}

export async function getSales(client: TypedSupabaseClient, businessId: string, limit = 50) {
  const { data, error } = await client
    .from('sales')
    .select('*, sale_items(*), payments(*)')
    .eq('business_id', businessId)
    .order('occurred_at', { ascending: false })
    .limit(limit);
  return { data: data ?? [], error };
}
