import { colors, radii, spacing } from '@comodities/ui';
import { getReceiptByToken, type ReceiptSummary } from '@comodities/database';
import { formatMinor } from '@comodities/utils';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { QrCode } from '../../src/components/qr-code';
import { Screen } from '../../src/components/screen';
import { shareUrl } from '../../src/lib/share';
import { supabase } from '../../src/lib/supabase';
import { appBaseUrl } from '../../src/lib/urls';
import { Button } from '../../src/ui/button';
import { Icon } from '../../src/ui/icon';
import { Card, Row } from '../../src/ui/layout';
import { Press } from '../../src/ui/pressable';
import { EmptyState, ErrorState, Skeleton } from '../../src/ui/states';
import { Text } from '../../src/ui/text';

export default function ReceiptScreen() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const [receipt, setReceipt] = useState<ReceiptSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(async () => {
    if (!token) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    const { data, error: loadError } = await getReceiptByToken(supabase, token);
    setReceipt(data);
    setError(loadError);
    setLoading(false);
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  const url = token ? `${appBaseUrl()}/receipt/${token}` : '';

  return (
    <SafeAreaView style={styles.safe}>
      <Screen>
        <Row justify="space-between" style={styles.header}>
          <View>
            <Text role="label" tone="brand">
              RECEIPT
            </Text>
            <Text role="headingXl">Sale receipt</Text>
          </View>
          <Press
            accessibilityLabel="Back"
            accessibilityRole="button"
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
            style={styles.back}
          >
            <Icon color={colors.ink} name="back" size={20} />
          </Press>
        </Row>

        {loading ? (
          <View style={{ gap: spacing[3], marginTop: spacing[5] }}>
            <Skeleton height={40} width="60%" />
            <Skeleton height={200} radius={radii.lg} />
            <Skeleton height={16} />
            <Skeleton height={16} width="70%" />
          </View>
        ) : error ? (
          <ErrorState error={error} onRetry={load} />
        ) : !receipt ? (
          <EmptyState
            detail="This receipt link is invalid or has expired. Ask the seller for a new one."
            icon="receipt"
            title="Receipt not found"
          />
        ) : (
          <>
            <Card style={styles.receipt}>
              <Text align="center" role="headingMd">
                {receipt.business_name}
              </Text>
              <Text align="center" role="caption" tone="muted">
                {[receipt.business_area, new Date(receipt.occurred_at).toLocaleString()]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
              <Text align="center" role="caption" tone="muted" style={{ marginTop: spacing[1] }}>
                {receipt.receipt_number}
              </Text>

              <View style={styles.divider} />

              {receipt.items.map((item, index) => (
                <Row key={index} justify="space-between" style={styles.itemRow}>
                  <Text role="bodySm" style={{ flex: 1 }}>
                    {item.quantity} × {item.product_name}
                  </Text>
                  <Text role="bodySm">
                    {formatMinor(item.line_total_minor, receipt.currency_code)}
                  </Text>
                </Row>
              ))}

              <View style={styles.divider} />

              {receipt.discount_minor > 0 ? (
                <Row justify="space-between" style={styles.itemRow}>
                  <Text role="bodySm" tone="muted">
                    Discount
                  </Text>
                  <Text role="bodySm" tone="muted">
                    −{formatMinor(receipt.discount_minor, receipt.currency_code)}
                  </Text>
                </Row>
              ) : null}
              <Row justify="space-between">
                <Text role="headingSm">Total</Text>
                <Text role="headingMd">
                  {formatMinor(receipt.total_minor, receipt.currency_code)}
                </Text>
              </Row>
              <Text role="caption" tone="muted" style={{ marginTop: spacing[2] }}>
                Status: {receipt.status}
              </Text>
            </Card>

            <Card style={styles.qrCard}>
              <QrCode size={180} value={url} />
              <Text align="center" role="caption" tone="muted" style={{ marginTop: spacing[3] }}>
                Scan to open this receipt on any device
              </Text>
            </Card>

            <Button
              fullWidth
              icon="forward"
              label="Share receipt"
              onPress={() =>
                shareUrl({
                  title: 'Zviripo receipt',
                  text: `Receipt ${receipt.receipt_number} from ${receipt.business_name}`,
                  path: `/receipt/${token}`,
                })
              }
              style={{ marginTop: spacing[4] }}
              variant="secondary"
            />
          </>
        )}
      </Screen>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.paper },
  header: { marginTop: spacing[2] },
  back: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  receipt: { marginTop: spacing[5], padding: spacing[5] },
  divider: {
    height: 1,
    backgroundColor: colors.border,
    marginVertical: spacing[3],
  },
  itemRow: { paddingVertical: spacing[1] },
  qrCard: { marginTop: spacing[4], alignItems: 'center', padding: spacing[5] },
});
