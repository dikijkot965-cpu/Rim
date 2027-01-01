import { Err, Ok } from '../../core/result.js';
import { compareConversationsByActivity } from '../../domain/conversation.js';

type Row = Record<string, any>;
type QueryResponse<T = Row[]> = { data: T | null; error: any; count?: number | null };
/** Supabase query builders are thenables; they are not native Promise instances. */
type Query<T = Row[]> = PromiseLike<QueryResponse<T>> & {
  select(columns: string, options?: Row): Query<T>;
  eq(column: string, value: unknown): Query<T>;
  in(column: string, values: readonly unknown[]): Query<T>;
  order(column: string, options: { ascending: boolean }): Query<T>;
  limit(count: number): Query<T>;
  range?(from: number, to: number): Query<T>;
  maybeSingle(): Promise<QueryResponse<Row>>;
  upsert(payload: unknown, options: Row): Promise<QueryResponse>;
  neq(column: string, value: unknown): Query<T>;
  gt(column: string, value: unknown): Query<T>;
  is(column: string, value: null | boolean): Query<T>;
};
export interface ConversationRepositoryClient { from(table: string): Query<Row[]>; }
export interface ConversationRepositoryOptions { readonly batchSize?: number; }
export interface ConversationReadState { readonly conversation_id: string; readonly last_read_at: string | null; }
export interface ConversationPeer extends Row {
  readonly id: string;
  readonly showOnline: boolean;
  last_seen_at: string | null;
}

const DEFAULT_BATCH_SIZE = 100;

function uniqueIds(values: readonly unknown[] | null | undefined): string[] {
  return [...new Set((values || []).filter(value => value != null && value !== '').map(String))];
}

function chunks<T>(values: readonly T[], size: number): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < values.length; index += size) result.push(values.slice(index, index + size));
  return result;
}

async function mapBatches<T, R>(
  batches: readonly T[][],
  mapper: (batch: T[], index: number) => R | PromiseLike<R>,
  concurrency = 4
): Promise<R[]> {
  const results = new Array<R>(batches.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(Math.max(1, concurrency), batches.length) }, async () => {
    while (cursor < batches.length) {
      const index = cursor++;
      results[index] = await mapper(batches[index], index);
    }
  });
  await Promise.all(workers);
  return results;
}

async function selectAllPages<T extends Row>(
  buildQuery: () => Query<T[]>,
  pageSize: number
): Promise<ReturnType<typeof Ok<T[]>> | ReturnType<typeof Err>> {
  const rows: T[] = [];
  for (let offset = 0; ; offset += pageSize) {
    const query = buildQuery();
    const response: QueryResponse<T[]> = typeof query.range === 'function'
      ? await query.range(offset, offset + pageSize - 1)
      : await query;
    if (response.error) return Err(response.error);
    const page = Array.isArray(response.data) ? response.data : [];
    rows.push(...page);
    // Query doubles without range support remain usable in unit tests and adapters.
    if (typeof query.range !== 'function' || page.length < pageSize) break;
  }
  return Ok(rows);
}

export class ConversationRepository {
  readonly client: ConversationRepositoryClient;
  readonly batchSize: number;

  constructor(client: ConversationRepositoryClient, { batchSize = DEFAULT_BATCH_SIZE }: ConversationRepositoryOptions = {}) {
    this.client = client;
    const parsed = Number(batchSize);
    this.batchSize = Number.isFinite(parsed) ? Math.min(500, Math.max(1, Math.trunc(parsed))) : DEFAULT_BATCH_SIZE;
  }

  /** Resolve a conversation only after confirming the requesting user's membership. */
  async getAccessibleConversation(conversationId: string | null | undefined, userId: string | null | undefined) {
    if (!conversationId || !userId) return Err(new Error('Conversation lookup requires both conversation and user IDs.'));
    const membership = await this.client.from('conversation_members').select('conversation_id')
      .eq('conversation_id', conversationId).eq('user_id', userId).maybeSingle();
    if (membership.error) return Err(membership.error);
    if (!membership.data) return Err(new Error('Переписка не найдена или нет доступа к ней.'));
    const conversation = await this.client.from('conversations')
      .select('id,type,title,description,created_at,last_message_at,created_by,is_private,avatar_path,is_secret,e2e_mode,e2e_epoch,e2e_protocol')
      .eq('id', conversationId).maybeSingle();
    if (conversation.error) return Err(conversation.error);
    if (!conversation.data) return Err(new Error('Переписка не найдена или нет доступа к ней.'));
    return Ok(conversation.data);
  }

  /** Membership-scoped conversation list for the chat sidebar. */
  async listForUser(userId: string | null | undefined) {
    if (!userId) return Err(new Error('Conversation list requires an authenticated user.'));
    const [members, channelMemberships, ownedChannels] = await Promise.all([
      selectAllPages(() => this.client.from('conversation_members').select('conversation_id').eq('user_id', userId)
        .order('conversation_id', { ascending: true }), this.batchSize),
      selectAllPages(() => this.client.from('channel_members').select('channel_id').eq('user_id', userId)
        .order('channel_id', { ascending: true }), this.batchSize),
      selectAllPages(() => this.client.from('channels').select('id').eq('owner_id', userId)
        .order('id', { ascending: true }), this.batchSize)
    ]);
    if (!members.ok) return members;
    if (!channelMemberships.ok) return channelMemberships;
    if (!ownedChannels.ok) return ownedChannels;

    const ids = uniqueIds(members.value.map((row: Row) => row.conversation_id));
    const channelIds = uniqueIds([
      ...channelMemberships.value.map((row: Row) => row.channel_id),
      ...ownedChannels.value.map((row: Row) => row.id)
    ]);
    const latestPostsPromise = channelIds.length
      ? mapBatches(chunks(channelIds, Math.min(this.batchSize, 200)), batch =>
        this.client.from('channel_posts').select('id,channel_id,body,image_path,created_at')
          .in('channel_id', batch).order('created_at', { ascending: false })
          .limit(Math.min(500, Math.max(50, batch.length * 3))))
      : Promise.resolve([]);
    const [conversationResponses, channelResponses, latestPostsResponse] = await Promise.all([
      mapBatches(chunks(ids, this.batchSize), batch => this.client.from('conversations')
        .select('id,type,title,description,created_at,last_message_at,created_by,is_private,avatar_path,is_secret,e2e_mode,e2e_epoch,e2e_protocol')
        .in('id', batch).order('created_at', { ascending: false })),
      mapBatches(chunks(channelIds, this.batchSize), batch => this.client.from('channels')
        .select('id,title,description,username,is_public,created_at,avatar_path,e2e_mode').in('id', batch)),
      latestPostsPromise
    ]);
    const conversationError = conversationResponses.find((response: QueryResponse) => response?.error)?.error;
    if (conversationError) return Err(conversationError);
    const channelError = channelResponses.find((response: QueryResponse) => response?.error)?.error;
    if (channelError) return Err(channelError);
    const conversations: Row[] = conversationResponses.flatMap((response: QueryResponse) => (response.data || []).map((conversation: Row) => ({
      ...conversation, _rimLastMessageAt: conversation.last_message_at || conversation.created_at
    })));
    conversations.push(...channelResponses.flatMap((response: QueryResponse) => (response.data || []).map((channel: Row) => ({
      ...channel, type: 'channel', _rimEntityKind: 'channel', is_private: channel.is_public === false
    }))));
    const latestPostsError = latestPostsResponse.find((response: QueryResponse) => response?.error)?.error;
    if (latestPostsError) return Err(latestPostsError);
    if (channelIds.length) {
      const latestByChannel = new Map<string, Row>();
      for (const response of latestPostsResponse as QueryResponse[]) {
        for (const post of response.data || []) {
          const id = String(post.channel_id);
          if (!latestByChannel.has(id)) latestByChannel.set(id, post);
        }
      }
      for (const channel of conversations) {
        if (channel._rimEntityKind !== 'channel') continue;
        const latest = latestByChannel.get(String(channel.id));
        if (!latest) continue;
        channel._rimLastMessageAt = latest.created_at;
        channel._rimLastMessageId = latest.id;
        channel._rimLastMessagePreview = String(latest.body || (latest.image_path ? 'Фото' : 'Публикация'))
          .replace(/\s+/g, ' ').trim().slice(0, 100);
      }
    }
    conversations.sort(compareConversationsByActivity);
    return Ok(conversations);
  }

  async getDirectPeers(conversationIds: readonly unknown[], currentUserId: string | null | undefined, { includePresence = true }: { includePresence?: boolean } = {}) {
    const ids = uniqueIds(conversationIds);
    if (!ids.length || !currentUserId) return Ok({} as Record<string, ConversationPeer | null>);
    const peerByConversation = new Map<string, string>();
    const memberResponses = await mapBatches(chunks(ids, this.batchSize), batch =>
      this.client.from('conversation_members').select('conversation_id,user_id').in('conversation_id', batch));
    const memberError = memberResponses.find((response: QueryResponse) => response?.error)?.error;
    if (memberError) return Err(memberError);
    for (const members of memberResponses as QueryResponse[]) {
      for (const row of members.data || []) {
        if (String(row.user_id) === String(currentUserId)) continue;
        const conversationId = String(row.conversation_id);
        if (!peerByConversation.has(conversationId)) peerByConversation.set(conversationId, String(row.user_id));
      }
    }
    const peerIds = uniqueIds([...peerByConversation.values()]);
    if (!peerIds.length) return Ok({} as Record<string, ConversationPeer | null>);
    const byId = new Map<string, ConversationPeer>();
    const profileResponses = await mapBatches(chunks(peerIds, this.batchSize), batch =>
      this.client.from('profiles').select('id,username,display_name,avatar_url,avatar_path,name_color,cover_path,profile_visibility,show_online').in('id', batch));
    const profileError = profileResponses.find((response: QueryResponse) => response?.error)?.error;
    if (profileError) return Err(profileError);
    for (const profiles of profileResponses as QueryResponse[]) {
      for (const profile of profiles.data || []) {
        byId.set(String(profile.id), { ...profile, id: String(profile.id), showOnline: profile.show_online === true, last_seen_at: null });
      }
    }
    if (includePresence) {
      const visibleIds = [...byId.values()].filter(profile => profile.showOnline).map(profile => String(profile.id));
      const presenceResponses = await mapBatches(chunks(visibleIds, this.batchSize), batch =>
        this.client.from('profiles').select('id,last_seen_at').in('id', batch));
      const presenceError = presenceResponses.find((response: QueryResponse) => response?.error)?.error;
      if (presenceError) return Err(presenceError);
      for (const presence of presenceResponses as QueryResponse[]) {
        for (const row of presence.data || []) {
          const profile = byId.get(String(row.id));
          if (profile) profile.last_seen_at = row.last_seen_at || null;
        }
      }
    }
    const result: Record<string, ConversationPeer | null> = {};
    for (const [conversationId, peerId] of peerByConversation) result[conversationId] = byId.get(peerId) || null;
    return Ok(result);
  }

  async getReadStates(conversationIds: readonly unknown[], userId: string | null | undefined) {
    const ids = uniqueIds(conversationIds);
    if (!ids.length || !userId) return Ok([]);
    const rows: Row[] = [];
    for (const batch of chunks(ids, this.batchSize)) {
      const response = await this.client.from('conversation_read_state').select('conversation_id,last_read_at')
        .eq('user_id', userId).in('conversation_id', batch);
      if (response.error) return Err(response.error);
      rows.push(...(response.data || []));
    }
    return Ok(rows as ConversationReadState[]);
  }

  async countUnreadMessages(conversationId: string | null | undefined, userId: string | null | undefined, lastReadAt: string | null = null) {
    if (!conversationId || !userId) return Ok(0);
    let query = this.client.from('chat_messages').select('id', { count: 'exact', head: true })
      .eq('conversation_id', conversationId).neq('sender_id', userId).is('deleted_at', null);
    if (lastReadAt) query = query.gt('created_at', lastReadAt);
    const response = await query;
    return response.error ? Err(response.error) : Ok(response.count || 0);
  }

  async getLatestMessage(conversationId: string | null | undefined) {
    if (!conversationId) return Ok(null);
    const response = await this.client.from('chat_messages')
      .select('id,conversation_id,sender_id,body,image_path,sticker_id,created_at')
      .eq('conversation_id', conversationId).is('deleted_at', null).order('created_at', { ascending: false })
      .order('id', { ascending: false }).limit(1).maybeSingle();
    return response.error ? Err(response.error) : Ok(response.data || null);
  }

  async markRead(payload: Row) {
    const response = await this.client.from('conversation_read_state')
      .upsert(payload, { onConflict: 'user_id,conversation_id' });
    return response.error ? Err(response.error) : Ok(true);
  }

  async getPeerPresence(peerId: string | null | undefined) {
    if (!peerId) return Ok(null);
    const response = await this.client.from('profiles').select('id,last_seen_at,show_online').eq('id', peerId).maybeSingle();
    if (response.error) return Err(response.error);
    const row = response.data;
    if (!row) return Ok(null);
    return Ok({ showOnline: row.show_online === true, last_seen_at: row.show_online === true ? (row.last_seen_at || null) : null });
  }

  async getDirectPeer(conversationId: string, currentUserId: string) {
    const result = await this.getDirectPeers([conversationId], currentUserId, { includePresence: true });
    if (!result.ok) return result;
    return Ok(result.value[String(conversationId)] || null);
  }
}
