import { colors, radii, spacing } from '@comodities/ui';
import {
  createEnquiry,
  listMyEnquiries,
  listReplies,
  replyToEnquiry,
  setEnquiryStatus,
  type Enquiry,
  type EnquiryReply,
} from '@comodities/database';
import { humanizeError } from '@comodities/utils';
import { router, useLocalSearchParams } from 'expo-router';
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

export default function ConsumerEnquiriesScreen() {
  const { session } = useAuth();
  const params = useLocalSearchParams<{
    businessId?: string;
    productId?: string;
    businessName?: string;
    productName?: string;
  }>();

  const [enquiries, setEnquiries] = useState<Enquiry[]>([]);
  const [threads, setThreads] = useState<Record<string, EnquiryReply[]>>({});
  const [expanded, setExpanded] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [replyBusy, setReplyBusy] = useState<string | null>(null);

  const composeTarget = params.businessId
    ? {
        businessId: params.businessId,
        productId: params.productId,
        businessName: params.businessName ?? 'the seller',
        productName: params.productName,
      }
    : null;

  const load = useCallback(async () => {
    if (!session) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    const { data, error: loadError } = await listMyEnquiries(supabase);
    if (loadError) {
      setError(loadError);
    } else {
      setEnquiries(data);
      const pairs = await Promise.all(
        data.map(async (e) => [e.id, (await listReplies(supabase, e.id)).data] as const),
      );
      setThreads(Object.fromEntries(pairs));
    }
    setLoading(false);
  }, [session]);

  useEffect(() => {
    load();
  }, [load]);

  useOnReconnect(load);

  async function send() {
    if (!composeTarget || !message.trim() || busy) return;
    setBusy(true);
    const { error: sendError } = await createEnquiry(supabase, {
      businessId: composeTarget.businessId,
      productId: composeTarget.productId,
      message: message.trim(),
      subject: composeTarget.productName
        ? `Question about ${composeTarget.productName}`
        : undefined,
    });
    setBusy(false);
    if (sendError) {
      const human = humanizeError(sendError, 'save');
      notify(human.title, human.detail);
      return;
    }
    setMessage('');
    await load();
  }

  async function reply(enquiry: Enquiry) {
    const text = (replyDrafts[enquiry.id] ?? '').trim();
    if (!text || replyBusy) return;
    setReplyBusy(enquiry.id);
    const { error: replyError } = await replyToEnquiry(supabase, enquiry.id, text);
    setReplyBusy(null);
    if (replyError) {
      const human = humanizeError(replyError, 'save');
      notify(human.title, human.detail);
      return;
    }
    setReplyDrafts((d) => ({ ...d, [enquiry.id]: '' }));
    await load();
  }

  async function close(enquiry: Enquiry) {
    await setEnquiryStatus(supabase, enquiry.id, 'closed');
    await load();
  }

  if (!session) {
    return (
      <Screen>
        <EmptyState
          action={{ label: 'Sign in', onPress: () => router.push('/(auth)/sign-in') }}
          detail="Ask sellers questions about their listings."
          icon="request"
          title="Enquiries need an account"
        />
      </Screen>
    );
  }

  return (
    <Screen onRefresh={load}>
      <Text role="label" tone="brand" style={styles.label}>
        ENQUIRIES
      </Text>
      <Text role="headingXl">Questions to sellers</Text>

      {composeTarget ? (
        <Card style={styles.compose}>
          <Text role="headingSm">
            Ask {composeTarget.businessName}
            {composeTarget.productName ? ` about ${composeTarget.productName}` : ''}
          </Text>
          <Input
            label="Your question"
            multiline
            onChangeText={setMessage}
            placeholder="e.g. Is this still available? Can you deliver to Borrowdale?"
            value={message}
          />
          <Button
            disabled={!message.trim()}
            fullWidth
            label="Send question"
            loading={busy}
            onPress={send}
          />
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
      ) : enquiries.length === 0 ? (
        <EmptyState
          action={{
            label: 'Browse listings',
            onPress: () => router.push('/(consumer)/discover'),
          }}
          detail="Questions you send to sellers from a listing appear here with their replies."
          icon="request"
          title="No enquiries yet"
        />
      ) : (
        enquiries.map((enquiry) => {
          const isExpanded = expanded === enquiry.id;
          const replies = threads[enquiry.id] ?? [];
          return (
            <Card key={enquiry.id} style={styles.card}>
              <Press
                accessibilityLabel={enquiry.subject ?? enquiry.message}
                accessibilityRole="button"
                onPress={() => setExpanded(isExpanded ? null : enquiry.id)}
              >
                <Row justify="space-between">
                  <View style={{ flex: 1 }}>
                    <Text role="headingSm">{enquiry.subject ?? enquiry.message.slice(0, 60)}</Text>
                    <Text role="caption" tone="muted" style={{ marginTop: spacing[1] }}>
                      {[
                        enquiry.status === 'open' ? 'Open' : 'Closed',
                        `${replies.length} repl${replies.length === 1 ? 'y' : 'ies'}`,
                        timeAgo(enquiry.created_at),
                      ].join(' · ')}
                    </Text>
                  </View>
                  <Text role="label" tone={enquiry.status === 'open' ? 'brand' : 'muted'}>
                    {enquiry.status.toUpperCase()}
                  </Text>
                </Row>
              </Press>
              {isExpanded ? (
                <View style={styles.thread}>
                  <Card style={styles.bubble} tone="tint">
                    <Text role="bodySm">{enquiry.message}</Text>
                    <Text role="caption" tone="muted" style={{ marginTop: spacing[1] }}>
                      You · {timeAgo(enquiry.created_at)}
                    </Text>
                  </Card>
                  {replies.map((reply) => (
                    <Card key={reply.id} style={styles.bubble}>
                      <Text role="bodySm">{reply.message}</Text>
                      <Text role="caption" tone="muted" style={{ marginTop: spacing[1] }}>
                        {reply.sender_id === session.user.id
                          ? 'You'
                          : reply.sender_id === enquiry.sender_id
                            ? 'You'
                            : 'Seller'}{' '}
                        · {timeAgo(reply.created_at)}
                      </Text>
                    </Card>
                  ))}
                  {enquiry.status === 'open' ? (
                    <>
                      <Input
                        label="Reply"
                        multiline
                        onChangeText={(v) => setReplyDrafts((d) => ({ ...d, [enquiry.id]: v }))}
                        placeholder="Write a reply…"
                        value={replyDrafts[enquiry.id] ?? ''}
                      />
                      <Row gap={spacing[3]}>
                        <View style={{ flex: 1 }}>
                          <Button
                            disabled={!(replyDrafts[enquiry.id] ?? '').trim()}
                            fullWidth
                            label="Send reply"
                            loading={replyBusy === enquiry.id}
                            onPress={() => reply(enquiry)}
                            size="sm"
                          />
                        </View>
                        <Button
                          label="Close"
                          onPress={() => close(enquiry)}
                          size="sm"
                          variant="ghost"
                        />
                      </Row>
                    </>
                  ) : null}
                </View>
              ) : null}
            </Card>
          );
        })
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  label: { marginTop: spacing[2] },
  compose: { marginTop: spacing[5], gap: spacing[4] },
  list: { marginTop: spacing[5] },
  card: { marginTop: spacing[3] },
  thread: { marginTop: spacing[4], gap: spacing[3] },
  bubble: { padding: spacing[3], borderRadius: radii.lg },
});
