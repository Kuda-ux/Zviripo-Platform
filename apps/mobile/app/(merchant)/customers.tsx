import { colors, radii, spacing } from '@comodities/ui';
import { createCustomer, listCustomers, type CustomerWithBalance } from '@comodities/database';
import { formatMinor, humanizeError } from '@comodities/utils';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Screen } from '../../src/components/screen';
import { useAuth } from '../../src/lib/auth-context';
import { useOnReconnect } from '../../src/lib/connectivity';
import { notify } from '../../src/lib/dialog';
import { supabase } from '../../src/lib/supabase';
import { Button } from '../../src/ui/button';
import { Icon } from '../../src/ui/icon';
import { Input } from '../../src/ui/input';
import { Card, Row } from '../../src/ui/layout';
import { Press } from '../../src/ui/pressable';
import { EmptyState, ErrorState, SkeletonRow } from '../../src/ui/states';
import { Text } from '../../src/ui/text';

export default function CustomersScreen() {
  const { businesses } = useAuth();
  const business = businesses[0]?.business ?? null;

  const [customers, setCustomers] = useState<CustomerWithBalance[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!business) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    const { data, error: loadError } = await listCustomers(supabase, business.id);
    if (loadError) setError(loadError);
    else setCustomers(data);
    setLoading(false);
  }, [business]);

  useEffect(() => {
    load();
  }, [load]);

  useOnReconnect(load);

  async function add() {
    if (!business || !name.trim() || busy) return;
    setBusy(true);
    const { error: createError } = await createCustomer(supabase, {
      businessId: business.id,
      name: name.trim(),
      phone: phone.trim() || undefined,
    });
    setBusy(false);
    if (createError) {
      const human = humanizeError(createError, 'save');
      notify(human.title, human.detail);
      return;
    }
    setName('');
    setPhone('');
    setAdding(false);
    await load();
  }

  const totalOwed = customers.reduce((sum, c) => sum + Math.max(0, c.balance_minor), 0);
  const currency = customers.find((c) => c.balance_currency)?.balance_currency ?? 'USD';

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
      <Row justify="space-between" style={styles.header}>
        <View>
          <Text role="label" tone="brand">
            ON BOOK
          </Text>
          <Text role="headingXl">Customers</Text>
        </View>
        <Button icon="add" label="Add" onPress={() => setAdding((v) => !v)} variant="secondary" />
      </Row>

      <Card style={styles.summary} tone="forest">
        <Text role="label" style={{ color: colors.gold[500] }}>
          OUTSTANDING
        </Text>
        <Text role="headingLg" tone="onDark" style={{ marginTop: spacing[2] }}>
          {formatMinor(totalOwed, currency)}
        </Text>
        <Text role="bodySm" tone="onDarkMuted">
          owed across {customers.filter((c) => c.balance_minor > 0).length} customers
        </Text>
      </Card>

      {adding ? (
        <Card style={styles.form}>
          <Input
            autoCapitalize="words"
            label="Customer name"
            onChangeText={setName}
            placeholder="e.g. Mai Chipo"
            value={name}
          />
          <Input
            keyboardType="phone-pad"
            label="Phone (optional)"
            onChangeText={setPhone}
            placeholder="077…"
            value={phone}
          />
          <Row gap={spacing[3]}>
            <View style={{ flex: 1 }}>
              <Button
                disabled={!name.trim()}
                fullWidth
                label="Save customer"
                loading={busy}
                onPress={add}
              />
            </View>
            <Button label="Cancel" onPress={() => setAdding(false)} variant="ghost" />
          </Row>
        </Card>
      ) : null}

      {loading ? (
        <View style={styles.list}>
          <SkeletonRow />
          <SkeletonRow />
          <SkeletonRow />
        </View>
      ) : error ? (
        <ErrorState error={error} onRetry={load} />
      ) : customers.length === 0 ? (
        <EmptyState
          action={{ label: 'Add your first customer', onPress: () => setAdding(true) }}
          detail="Customers who buy on credit (“on book”) appear here with what they owe."
          icon="people"
          title="No customers yet"
        />
      ) : (
        <View style={styles.list}>
          {customers.map((customer) => (
            <Press
              accessibilityLabel={`${customer.name}, balance ${formatMinor(customer.balance_minor, customer.balance_currency ?? currency)}`}
              accessibilityRole="button"
              key={customer.id}
              onPress={() =>
                router.push({ pathname: '/(merchant)/customer/[id]', params: { id: customer.id } })
              }
            >
              <Card style={styles.row}>
                <Row justify="space-between">
                  <View style={styles.avatar}>
                    <Text role="headingSm" tone="brand">
                      {customer.name.slice(0, 1).toUpperCase()}
                    </Text>
                  </View>
                  <View style={{ flex: 1, marginLeft: spacing[3] }}>
                    <Text role="headingSm">{customer.name}</Text>
                    <Text role="caption" tone="muted">
                      {customer.phone ?? 'No phone'}
                    </Text>
                  </View>
                  <View style={styles.balance}>
                    <Text role="headingSm" tone={customer.balance_minor > 0 ? 'warning' : 'muted'}>
                      {customer.balance_minor > 0
                        ? formatMinor(customer.balance_minor, customer.balance_currency ?? currency)
                        : 'Settled'}
                    </Text>
                    {customer.balance_minor > 0 ? (
                      <Text role="caption" tone="muted">
                        owes
                      </Text>
                    ) : null}
                  </View>
                  <Icon color={colors.muted} name="forward" size={18} />
                </Row>
              </Card>
            </Press>
          ))}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { marginTop: spacing[2] },
  summary: { marginTop: spacing[5], padding: spacing[5] },
  form: { marginTop: spacing[4], gap: spacing[4] },
  list: { marginTop: spacing[4], gap: spacing[3] },
  row: { padding: spacing[3] },
  avatar: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
    backgroundColor: colors.brand.tint,
  },
  balance: { alignItems: 'flex-end', marginRight: spacing[2] },
});
