import { colors, radii, spacing } from '@comodities/ui';
import {
  listBusinessEnquiries,
  listProductNames,
  listReplies,
  replyToEnquiry,
  setEnquiryStatus,
  type Enquiry,
  type EnquiryReply,
} from '@comodities/database';
import { humanizeError } from '@comodities/utils';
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

export default function MerchantEnquiriesScreen() {
  const { businesses, session } = useAuth();
  const business = businesses[0]?.business ?? null;

  const [enquiries, setEnquiries] = useState<Enquiry[]>([]);
  const [productNames, setProductNames] = useState<Record<string, string>>({});
  const [threads, setThreads] = useState<Record<string, EnquiryReply[]>>({});
  const [expanded, setExpanded] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!business) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    const { data, error: loadError } = await listBusinessEnquiries(supabase, business.id);
    if (loadError) {
      setError(loadError);
    } else {
      setEnquiries(data);
      const productIds = [...new Set(data.map((e) => e.product_id).filter(Boolean))] as string[];
      setProductNames(await listProductNames(supabase, productIds));
      const pairs = await Promise.all(
        data.map(async (e) => [e.id, (await listReplies(supabase, e.id)).data] as const),
      );
      setThreads(Object.fromEntries(pairs));
    }
    setLoading(false);
  }, [business]);

  useEffect(() => {
    load();
  }, [load]);

  useOnReconnect(load);

  async function reply(enquiry: Enquiry) {
    const text = (drafts[enquiry.id] ?? '').trim();
    if (!text || busyId) return;
    setBusyId(enquiry.id);
    const { error: replyError } = await replyToEnquiry(supabase, enquiry.id, text);
    setBusyId(null);
    if (replyError) {
      const human = humanizeError(replyError, 'save');
      notify(human.title, human.detail);
      return;
    }
    setDrafts((d) => ({ ...d, [enquiry.id]: '' }));
    await load();
  }

  async function close(enquiry: Enquiry) {
    await setEnquiryStatus(supabase, enquiry.id, 'closed');
    await load();
  }

  if (!business) {
    return (
      <Screen>
        <EmptyState
          action={{ label: 'Create my business', onPress: () => router.push('/(merchant)/setup') }}
          detail="Enquiries are answered on behalf of a business."
          icon="business"
          title="Set up your business first"
        />
      </Screen>
    );
  }

  return (
    <Screen onRefresh={load}>
      <Text role="label" tone="brand" style={styles.label}>
        ENQUIRIES
      </Text>
      <Text role="headingXl">Customer questions</Text>
      <Text role="body" tone="muted" style={styles.lede}>
        Buyers ask about your listings here. Reply to keep the conversation going.
      </Text>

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
          detail="When buyers ask about your listings, their questions appear here."
          icon="request"
          title="No enquiries yet"
        />
      ) : (
        enquiries.map((enquiry) => {
          const isExpanded = expanded === enquiry.id;
          const replies = threads[enquiry.id] ?? [];
          const productName = enquiry.product_id ? productNames[enquiry.product_id] : undefined;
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
                        productName,
                        enquiry.status === 'open' ? 'Open' : 'Closed',
                        `${replies.length} repl${replies.length === 1 ? 'y' : 'ies'}`,
                        timeAgo(enquiry.created_at),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  </View>
                  {enquiry.status === 'open' && replies.length === 0 ? (
                    <Text role="label" tone="warning" style={styles.badge}>
                      NEW
                    </Text>
                  ) : null}
                </Row>
              </Press>
              {isExpanded ? (
                <View style={styles.thread}>
                  <Card style={styles.bubble} tone="tint">
                    <Text role="bodySm">{enquiry.message}</Text>
                    <Text role="caption" tone="muted" style={{ marginTop: spacing[1] }}>
                      Customer · {timeAgo(enquiry.created_at)}
                    </Text>
                  </Card>
                  {replies.map((reply) => (
                    <Card key={reply.id} style={styles.bubble}>
                      <Text role="bodySm">{reply.message}</Text>
                      <Text role="caption" tone="muted" style={{ marginTop: spacing[1] }}>
                        {reply.sender_id === session?.user.id
                          ? 'You'
                          : reply.sender_id === enquiry.sender_id
                            ? 'Customer'
                            : 'Shop'}{' '}
                        · {timeAgo(reply.created_at)}
                      </Text>
                    </Card>
                  ))}
                  {enquiry.status === 'open' ? (
                    <>
                      <Input
                        label="Reply"
                        multiline
                        onChangeText={(v) => setDrafts((d) => ({ ...d, [enquiry.id]: v }))}
                        placeholder="Write a reply…"
                        value={drafts[enquiry.id] ?? ''}
                      />
                      <Row gap={spacing[3]}>
                        <View style={{ flex: 1 }}>
                          <Button
                            disabled={!(drafts[enquiry.id] ?? '').trim()}
                            fullWidth
                            label="Send reply"
                            loading={busyId === enquiry.id}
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
  lede: { marginTop: spacing[2] },
  list: { marginTop: spacing[5] },
  card: { marginTop: spacing[3] },
  thread: { marginTop: spacing[4], gap: spacing[3] },
  bubble: { padding: spacing[3], borderRadius: radii.lg },
  badge: { marginLeft: spacing[3] },
});
