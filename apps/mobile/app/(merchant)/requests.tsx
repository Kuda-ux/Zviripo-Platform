import { colors, radii, spacing } from '@comodities/ui';
import {
  listBusinessResponses,
  listOpenRequestsForMerchants,
  respondToRequest,
  updateResponseStatus,
  type BusinessResponseWithRequest,
  type Request,
} from '@comodities/database';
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
import { Card, Row } from '../../src/ui/layout';
import { Press } from '../../src/ui/pressable';
import { Input } from '../../src/ui/input';
import { EmptyState, ErrorState, SkeletonRow } from '../../src/ui/states';
import { Text } from '../../src/ui/text';

function timeAgo(iso: string): string {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

export default function MerchantRequestsScreen() {
  const { businesses } = useAuth();
  const business = businesses[0]?.business ?? null;

  const [requests, setRequests] = useState<Request[]>([]);
  const [myResponses, setMyResponses] = useState<BusinessResponseWithRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [messages, setMessages] = useState<Record<string, string>>({});
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!business) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    const [open, mine] = await Promise.all([
      listOpenRequestsForMerchants(supabase),
      listBusinessResponses(supabase, business.id),
    ]);
    if (open.error || mine.error) setError(open.error ?? mine.error);
    else {
      setRequests(open.data);
      setMyResponses(mine.data);
    }
    setLoading(false);
  }, [business]);

  useEffect(() => {
    load();
  }, [load]);

  useOnReconnect(load);

  const respondedIds = new Set(myResponses.map((r) => r.request_id));

  async function respond(request: Request) {
    if (!business || busyId) return;
    const message = (messages[request.id] ?? '').trim();
    if (!message) {
      notify('Add a message', 'Tell the customer how you can help.');
      return;
    }
    const priceText = (prices[request.id] ?? '').trim();
    const offerMinor = priceText ? Math.round(parseFloat(priceText) * 100) : undefined;
    if (priceText && (!Number.isFinite(offerMinor) || (offerMinor ?? 0) <= 0)) {
      notify('Check the price', 'Enter an amount like 10 or leave it blank.');
      return;
    }
    setBusyId(request.id);
    const { error: respondError } = await respondToRequest(supabase, {
      requestId: request.id,
      businessId: business.id,
      businessName: business.name,
      message,
      offerPriceMinor: offerMinor,
      currencyCode: offerMinor ? 'USD' : undefined,
    });
    setBusyId(null);
    if (respondError) {
      const human = humanizeError(respondError, 'save');
      notify(human.title, human.detail);
      return;
    }
    setMessages((m) => ({ ...m, [request.id]: '' }));
    setPrices((m) => ({ ...m, [request.id]: '' }));
    setExpanded(null);
    await load();
  }

  async function withdraw(response: BusinessResponseWithRequest) {
    await updateResponseStatus(supabase, response.id, 'withdrawn');
    await load();
  }

  if (!business) {
    return (
      <Screen>
        <EmptyState
          action={{ label: 'Create my business', onPress: () => router.push('/(merchant)/setup') }}
          detail="Requests are answered on behalf of a business."
          icon="business"
          title="Set up your business first"
        />
      </Screen>
    );
  }

  return (
    <Screen onRefresh={load}>
      <Text role="label" tone="brand" style={styles.label}>
        REQUESTS
      </Text>
      <Text role="headingXl">Customer requests</Text>
      <Text role="body" tone="muted" style={styles.lede}>
        Customers post what they need. Respond with an offer — they choose who to accept.
      </Text>

      {loading ? (
        <View style={styles.list}>
          <SkeletonRow />
          <SkeletonRow />
          <SkeletonRow />
        </View>
      ) : error ? (
        <ErrorState error={error} onRetry={load} />
      ) : (
        <>
          {requests.length === 0 ? (
            <EmptyState
              detail="When customers post requests, they appear here."
              icon="request"
              title="No open requests"
            />
          ) : (
            requests.map((request) => {
              const already = respondedIds.has(request.id);
              const isExpanded = expanded === request.id;
              return (
                <Card key={request.id} style={styles.card}>
                  <Press
                    accessibilityLabel={request.description}
                    accessibilityRole="button"
                    onPress={() => setExpanded(isExpanded ? null : request.id)}
                  >
                    <Row justify="space-between">
                      <View style={{ flex: 1 }}>
                        <Text role="headingSm">{request.description}</Text>
                        <Text role="caption" tone="muted" style={{ marginTop: spacing[1] }}>
                          {[
                            request.area,
                            request.budget_minor != null && request.currency_code
                              ? formatMinor(request.budget_minor, request.currency_code)
                              : null,
                            timeAgo(request.created_at),
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </Text>
                      </View>
                      {already ? (
                        <Text role="label" tone="muted" style={styles.status}>
                          ANSWERED
                        </Text>
                      ) : null}
                    </Row>
                  </Press>
                  {isExpanded ? (
                    <View style={styles.form}>
                      {already ? (
                        <Text role="bodySm" tone="muted">
                          You already responded to this request. You can update your offer below.
                        </Text>
                      ) : null}
                      <Input
                        label="Your offer"
                        multiline
                        onChangeText={(v) => setMessages((m) => ({ ...m, [request.id]: v }))}
                        placeholder="e.g. I can deliver 50kg within two days"
                        value={messages[request.id] ?? ''}
                      />
                      <Input
                        keyboardType="decimal-pad"
                        label="Price (optional)"
                        onChangeText={(v) => setPrices((m) => ({ ...m, [request.id]: v }))}
                        placeholder="e.g. 30"
                        value={prices[request.id] ?? ''}
                      />
                      <Button
                        disabled={!(messages[request.id] ?? '').trim()}
                        fullWidth
                        label={already ? 'Update response' : 'Send response'}
                        loading={busyId === request.id}
                        onPress={() => respond(request)}
                      />
                    </View>
                  ) : null}
                </Card>
              );
            })
          )}

          {myResponses.length > 0 ? (
            <>
              <Text role="label" tone="muted" style={styles.section}>
                MY RESPONSES
              </Text>
              {myResponses.map((response) => (
                <Card key={response.id} style={styles.card}>
                  <Row justify="space-between">
                    <View style={{ flex: 1 }}>
                      <Text role="headingSm">{response.request?.description ?? 'Request'}</Text>
                      <Text role="bodySm" style={{ marginTop: spacing[1] }}>
                        {response.message}
                      </Text>
                      <Text role="caption" tone="muted" style={{ marginTop: spacing[1] }}>
                        {response.status} · {timeAgo(response.created_at)}
                      </Text>
                    </View>
                    {response.status === 'sent' ? (
                      <Button
                        label="Withdraw"
                        onPress={() => withdraw(response)}
                        size="sm"
                        variant="ghost"
                      />
                    ) : null}
                  </Row>
                </Card>
              ))}
            </>
          ) : null}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  label: { marginTop: spacing[2] },
  lede: { marginTop: spacing[2] },
  list: { marginTop: spacing[5] },
  card: { marginTop: spacing[3] },
  form: { marginTop: spacing[4], gap: spacing[4] },
  status: { marginLeft: spacing[3] },
  section: { marginTop: spacing[6], marginBottom: spacing[1] },
});
