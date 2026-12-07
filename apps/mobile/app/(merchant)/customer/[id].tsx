import { colors, radii, spacing, type IconName } from '@comodities/ui';
import {
  getCustomer,
  listCreditEntries,
  recordCreditPayment,
  type CreditEntry,
  type Customer,
} from '@comodities/database';
import { formatMinor, humanizeError, newOperationId } from '@comodities/utils';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Screen } from '../../../src/components/screen';
import { useAuth } from '../../../src/lib/auth-context';
import { useOnReconnect } from '../../../src/lib/connectivity';
import { notify } from '../../../src/lib/dialog';
import { supabase } from '../../../src/lib/supabase';
import { Button } from '../../../src/ui/button';
import { Icon } from '../../../src/ui/icon';
import { Input } from '../../../src/ui/input';
import { Card, Chip, Row } from '../../../src/ui/layout';
import { Press } from '../../../src/ui/pressable';
import { EmptyState, ErrorState, SkeletonRow } from '../../../src/ui/states';
import { Text } from '../../../src/ui/text';

const methods: Array<{ id: string; label: string; icon: IconName }> = [
  { id: 'cash', label: 'Cash', icon: 'cash' },
  { id: 'mobile_money', label: 'Mobile money', icon: 'mobileMoney' },
  { id: 'bank_transfer', label: 'Bank transfer', icon: 'receipt' },
];

function entryLabel(entry: CreditEntry): string {
  switch (entry.entry_type) {
    case 'sale':
      return 'Credit sale';
    case 'payment':
      return 'Repayment';
    case 'adjustment':
      return 'Adjustment';
    case 'reversal':
      return 'Reversal';
    default:
      return entry.entry_type;
  }
}

export default function CustomerDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { businesses } = useAuth();
  const business = businesses[0]?.business ?? null;

  const [customer, setCustomer] = useState<Customer | null>(null);
  const [entries, setEntries] = useState<CreditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [paying, setPaying] = useState(false);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('cash');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!business || !id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    const { data: customerRow, error: customerError } = await getCustomer(
      supabase,
      business.id,
      id,
    );
    if (customerError) {
      setError(customerError);
      setLoading(false);
      return;
    }
    setCustomer(customerRow);
    if (customerRow) {
      const { data: ledger, error: ledgerError } = await listCreditEntries(
        supabase,
        business.id,
        customerRow.id,
      );
      if (ledgerError) setError(ledgerError);
      else setEntries(ledger);
    }
    setLoading(false);
  }, [business, id]);

  useEffect(() => {
    load();
  }, [load]);

  useOnReconnect(load);

  const balance = entries.reduce((sum, e) => sum + e.amount_minor, 0);
  const currency = entries[0]?.currency_code ?? 'USD';
  const amountMinor = Math.round(Number(amount.replace(/[^0-9.]/g, '')) * 100);

  async function repay() {
    if (!business || !customer || !Number.isFinite(amountMinor) || amountMinor <= 0 || busy) {
      return;
    }
    setBusy(true);
    const { error: payError } = await recordCreditPayment(supabase, {
      businessId: business.id,
      customerId: customer.id,
      operationId: newOperationId(),
      amountMinor,
      currencyCode: currency,
      method,
    });
    setBusy(false);
    if (payError) {
      const human = humanizeError(payError, 'save');
      notify(human.title, human.detail);
      return;
    }
    setAmount('');
    setPaying(false);
    await load();
  }

  if (!business) {
    return (
      <Screen>
        <EmptyState
          action={{ label: 'Create my business', onPress: () => router.push('/(merchant)/setup') }}
          detail="Customer records belong to a business."
          icon="business"
          title="Set up your business first"
        />
      </Screen>
    );
  }

  return (
    <Screen onRefresh={load}>
      <Press
        accessibilityLabel="Back to customers"
        accessibilityRole="button"
        onPress={() => router.back()}
        style={styles.back}
      >
        <Icon color={colors.ink} name="back" size={20} />
      </Press>

      {loading ? (
        <View style={{ gap: spacing[3], marginTop: spacing[4] }}>
          <SkeletonRow />
          <SkeletonRow />
        </View>
      ) : error ? (
        <ErrorState error={error} onRetry={load} />
      ) : !customer ? (
        <EmptyState
          detail="This customer may have been removed."
          icon="profile"
          title="Customer not found"
        />
      ) : (
        <>
          <View style={styles.header}>
            <View style={styles.avatar}>
              <Text role="headingLg" tone="brand">
                {customer.name.slice(0, 1).toUpperCase()}
              </Text>
            </View>
            <Text role="headingXl" style={{ marginTop: spacing[3] }}>
              {customer.name}
            </Text>
            <Text role="bodySm" tone="muted">
              {customer.phone ?? 'No phone'}
            </Text>
          </View>

          <Card style={styles.balanceCard} tone="forest">
            <Text role="label" style={{ color: colors.gold[500] }}>
              {balance > 0 ? 'OWES YOU' : 'BALANCE'}
            </Text>
            <Text role="display" tone="onDark" style={{ marginTop: spacing[2] }}>
              {formatMinor(Math.abs(balance), currency)}
            </Text>
            <Text role="bodySm" tone="onDarkMuted">
              {balance > 0 ? 'Outstanding on book' : 'Nothing owed'}
            </Text>
          </Card>

          {balance > 0 ? (
            <Card style={styles.payForm}>
              {!paying ? (
                <Button
                  fullWidth
                  icon="cash"
                  label="Record a repayment"
                  onPress={() => setPaying(true)}
                  variant="gold"
                />
              ) : (
                <View style={{ gap: spacing[3] }}>
                  <Input
                    keyboardType="decimal-pad"
                    label="Amount received"
                    onChangeText={setAmount}
                    placeholder="0.00"
                    value={amount}
                  />
                  <Row gap={spacing[2]} style={styles.methodRow}>
                    {methods.map((m) => (
                      <Chip
                        active={method === m.id}
                        icon={m.icon}
                        key={m.id}
                        label={m.label}
                        onPress={() => setMethod(m.id)}
                      />
                    ))}
                  </Row>
                  <Row gap={spacing[3]}>
                    <View style={{ flex: 1 }}>
                      <Button
                        disabled={!(amountMinor > 0)}
                        fullWidth
                        label={`Record ${amountMinor > 0 ? formatMinor(amountMinor, currency) : 'payment'}`}
                        loading={busy}
                        onPress={repay}
                      />
                    </View>
                    <Button label="Cancel" onPress={() => setPaying(false)} variant="ghost" />
                  </Row>
                </View>
              )}
            </Card>
          ) : null}

          <Text role="label" tone="brand" style={styles.ledgerLabel}>
            LEDGER
          </Text>
          {entries.length === 0 ? (
            <EmptyState
              compact
              detail="Credit sales and repayments will appear here."
              icon="receipt"
              title="No activity yet"
            />
          ) : (
            <View style={styles.list}>
              {entries.map((entry) => (
                <Card key={entry.id} style={styles.entry}>
                  <Row justify="space-between">
                    <View style={{ flex: 1 }}>
                      <Text role="body" style={{ fontWeight: '700' }}>
                        {entryLabel(entry)}
                      </Text>
                      <Text role="caption" tone="muted">
                        {new Date(entry.occurred_at).toLocaleDateString()}
                        {entry.note ? ` · ${entry.note}` : ''}
                      </Text>
                    </View>
                    <Text role="headingSm" tone={entry.amount_minor > 0 ? 'warning' : 'success'}>
                      {entry.amount_minor > 0 ? '+' : '−'}
                      {formatMinor(Math.abs(entry.amount_minor), entry.currency_code)}
                    </Text>
                  </Row>
                </Card>
              ))}
            </View>
          )}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  back: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    marginTop: spacing[2],
  },
  header: { alignItems: 'center', marginTop: spacing[6] },
  avatar: {
    width: 72,
    height: 72,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
    backgroundColor: colors.brand.tint,
  },
  balanceCard: { marginTop: spacing[5], padding: spacing[5] },
  payForm: { marginTop: spacing[4], padding: spacing[4] },
  methodRow: { flexWrap: 'wrap' },
  ledgerLabel: { marginTop: spacing[6], marginBottom: spacing[3] },
  list: { gap: spacing[2] },
  entry: { padding: spacing[3] },
});
