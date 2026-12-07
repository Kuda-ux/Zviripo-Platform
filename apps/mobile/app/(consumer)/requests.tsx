import { colors, copy, radii, spacing } from '@comodities/ui';
import {
  createRequest,
  listMyRequests,
  listOpenRequestsForMerchants,
  listRequests,
  listResponsesForRequest,
  updateRequestStatus,
  updateResponseStatus,
  type Request,
  type RequestResponse,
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
import { Icon } from '../../src/ui/icon';
import { Card, Row } from '../../src/ui/layout';
import { Press } from '../../src/ui/pressable';
import { Input } from '../../src/ui/input';
import { EmptyState, ErrorState, SkeletonRow } from '../../src/ui/states';
import { Text } from '../../src/ui/text';

function budgetLabel(request: Request): string | null {
  if (request.budget_minor == null || !request.currency_code) return null;
  return `Budget: ${formatMinor(request.budget_minor, request.currency_code)}`;
}

function timeAgo(iso: string): string {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

export default function RequestsScreen() {
  const { session } = useAuth();

  const [openRequests, setOpenRequests] = useState<Request[]>([]);
  const [myRequests, setMyRequests] = useState<Request[]>([]);
  const [responses, setResponses] = useState<Record<string, RequestResponse[]>>({});
  const [expanded, setExpanded] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const [posting, setPosting] = useState(false);
  const [description, setDescription] = useState('');
  const [area, setArea] = useState('');
  const [budget, setBudget] = useState('');
  const [currency, setCurrency] = useState<'USD' | 'ZWG'>('USD');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!session) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    const [open, mine] = await Promise.all([
      listRequests(supabase, { limit: 30 }),
      listMyRequests(supabase, session.user.id),
    ]);
    if (open.error || mine.error) {
      setError(open.error ?? mine.error);
    } else {
      // Open board excludes nothing server-side; hide own requests from it.
      setOpenRequests(open.data.filter((r) => r.requester_id !== session.user.id));
      setMyRequests(mine.data);
      const mineIds = mine.data.map((r) => r.id);
      const pairs = await Promise.all(
        mineIds.map(
          async (id) => [id, (await listResponsesForRequest(supabase, id)).data] as const,
        ),
      );
      setResponses(Object.fromEntries(pairs));
    }
    setLoading(false);
  }, [session]);

  useEffect(() => {
    load();
  }, [load]);

  useOnReconnect(load);

  async function post() {
    const trimmed = description.trim();
    if (!trimmed || busy) return;
    const budgetMinor = budget.trim() ? Math.round(parseFloat(budget) * 100) : undefined;
    if (budget.trim() && (!Number.isFinite(budgetMinor) || (budgetMinor ?? 0) <= 0)) {
      notify('Check the budget', 'Enter an amount like 25 or leave it blank.');
      return;
    }
    setBusy(true);
    const { error: createError } = await createRequest(supabase, {
      description: trimmed,
      area: area.trim() || undefined,
      budgetMinor,
      currencyCode: budgetMinor ? currency : undefined,
    });
    setBusy(false);
    if (createError) {
      const human = humanizeError(createError, 'save');
      notify(human.title, human.detail);
      return;
    }
    setDescription('');
    setBudget('');
    setPosting(false);
    await load();
  }

  async function respondTo(response: RequestResponse, action: 'accepted' | 'declined') {
    const request = myRequests.find((r) => r.id === response.request_id);
    await updateResponseStatus(supabase, response.id, action);
    if (action === 'accepted' && request) {
      await updateRequestStatus(supabase, request.id, 'fulfilled');
    }
    await load();
  }

  async function closeRequest(request: Request) {
    await updateRequestStatus(supabase, request.id, 'closed');
    await load();
  }

  if (!session) {
    return (
      <Screen>
        <EmptyState
          action={{ label: 'Sign in', onPress: () => router.push('/(auth)/sign-in') }}
          detail="Post what you need and local businesses can respond with offers."
          icon="request"
          title="Requests need an account"
        />
      </Screen>
    );
  }

  return (
    <Screen onRefresh={load}>
      <Row justify="space-between" style={styles.header}>
        <View>
          <Text role="label" tone="brand">
            REVERSE MARKETPLACE
          </Text>
          <Text role="headingXl">Requests</Text>
        </View>
        <Button icon="add" label="Post" onPress={() => setPosting((v) => !v)} variant="secondary" />
      </Row>
      <Text role="body" tone="muted" style={styles.lede}>
        Ask nearby businesses and providers for what you need — they respond with offers.
      </Text>

      {posting ? (
        <Card style={styles.form}>
          <Input
            label="What do you need?"
            multiline
            onChangeText={setDescription}
            placeholder="e.g. 50kg of maize seed, or a plumber for a burst pipe"
            value={description}
          />
          <Input
            autoCapitalize="words"
            label="Your area"
            onChangeText={setArea}
            placeholder="e.g. Borrowdale"
            value={area}
          />
          <Row gap={spacing[3]}>
            <View style={{ flex: 1 }}>
              <Input
                keyboardType="decimal-pad"
                label="Budget (optional)"
                onChangeText={setBudget}
                placeholder="e.g. 25"
                value={budget}
              />
            </View>
            <View style={styles.currencyToggle}>
              {(['USD', 'ZWG'] as const).map((code) => (
                <Press
                  accessibilityLabel={`Budget in ${code}`}
                  accessibilityRole="button"
                  key={code}
                  onPress={() => setCurrency(code)}
                  style={[styles.currencyOption, currency === code && styles.currencyActive]}
                >
                  <Text role="label" tone={currency === code ? 'onDark' : 'muted'}>
                    {code}
                  </Text>
                </Press>
              ))}
            </View>
          </Row>
          <Row gap={spacing[3]}>
            <View style={{ flex: 1 }}>
              <Button
                disabled={!description.trim()}
                fullWidth
                label="Post request"
                loading={busy}
                onPress={post}
              />
            </View>
            <Button label="Cancel" onPress={() => setPosting(false)} variant="ghost" />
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
      ) : (
        <>
          {myRequests.length > 0 ? (
            <>
              <Text role="label" tone="muted" style={styles.section}>
                MY REQUESTS
              </Text>
              {myRequests.map((request) => {
                const isOpen = request.status === 'open';
                const isExpanded = expanded === request.id;
                const requestResponses = responses[request.id] ?? [];
                return (
                  <Card key={request.id} style={styles.card}>
                    <Press
                      accessibilityLabel={`${request.description}. Status ${request.status}`}
                      accessibilityRole="button"
                      onPress={() => setExpanded(isExpanded ? null : request.id)}
                    >
                      <Row justify="space-between">
                        <View style={{ flex: 1 }}>
                          <Text role="headingSm">{request.description}</Text>
                          <Text role="caption" tone="muted" style={{ marginTop: spacing[1] }}>
                            {[request.area, budgetLabel(request), timeAgo(request.created_at)]
                              .filter(Boolean)
                              .join(' · ')}
                          </Text>
                        </View>
                        <Text role="label" tone={isOpen ? 'brand' : 'muted'} style={styles.status}>
                          {request.status.toUpperCase()}
                        </Text>
                      </Row>
                    </Press>
                    {isExpanded ? (
                      <View style={styles.responses}>
                        {requestResponses.length === 0 ? (
                          <Text role="bodySm" tone="muted">
                            No responses yet. Businesses nearby will see your request.
                          </Text>
                        ) : (
                          requestResponses.map((response) => (
                            <Card key={response.id} style={styles.response} tone="tint">
                              <Row justify="space-between">
                                <View style={{ flex: 1 }}>
                                  <Text role="headingSm">{response.business_name}</Text>
                                  <Text role="bodySm" style={{ marginTop: spacing[1] }}>
                                    {response.message}
                                  </Text>
                                  <Text
                                    role="caption"
                                    tone="muted"
                                    style={{ marginTop: spacing[1] }}
                                  >
                                    {response.offer_price_minor != null && response.currency_code
                                      ? `${formatMinor(response.offer_price_minor, response.currency_code)} offer · `
                                      : ''}
                                    {response.status}
                                  </Text>
                                </View>
                                {isOpen && response.status === 'sent' ? (
                                  <Row gap={spacing[2]}>
                                    <Button
                                      label="Accept"
                                      onPress={() => respondTo(response, 'accepted')}
                                      size="sm"
                                    />
                                    <Button
                                      label="Decline"
                                      onPress={() => respondTo(response, 'declined')}
                                      size="sm"
                                      variant="ghost"
                                    />
                                  </Row>
                                ) : null}
                              </Row>
                            </Card>
                          ))
                        )}
                        {isOpen ? (
                          <Button
                            label="Close request"
                            onPress={() => closeRequest(request)}
                            style={{ marginTop: spacing[3] }}
                            variant="ghost"
                          />
                        ) : null}
                      </View>
                    ) : null}
                  </Card>
                );
              })}
            </>
          ) : null}

          <Text role="label" tone="muted" style={styles.section}>
            OPEN REQUESTS
          </Text>
          {openRequests.length === 0 ? (
            <EmptyState
              detail="When customers post requests, they appear here."
              icon="request"
              title="No open requests"
            />
          ) : (
            openRequests.map((request) => (
              <Card key={request.id} style={styles.card}>
                <Text role="headingSm">{request.description}</Text>
                <Text role="caption" tone="muted" style={{ marginTop: spacing[1] }}>
                  {[request.area, budgetLabel(request), timeAgo(request.created_at)]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              </Card>
            ))
          )}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { marginTop: spacing[2] },
  lede: { marginTop: spacing[2] },
  form: { marginTop: spacing[5], gap: spacing[4] },
  list: { marginTop: spacing[5] },
  section: { marginTop: spacing[5], marginBottom: spacing[3] },
  card: { marginBottom: spacing[3] },
  responses: { marginTop: spacing[4], gap: spacing[2] },
  response: { padding: spacing[3] },
  status: { marginLeft: spacing[3] },
  currencyToggle: { flexDirection: 'row', gap: spacing[1], alignSelf: 'flex-end' },
  currencyOption: {
    minHeight: 48,
    minWidth: 56,
    paddingHorizontal: spacing[3],
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  currencyActive: { backgroundColor: colors.brand.forest, borderColor: colors.brand.forest },
});
