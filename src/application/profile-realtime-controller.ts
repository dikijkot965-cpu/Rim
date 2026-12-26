const PUBLIC_PROFILE_FIELDS = Object.freeze([
  'id', 'username', 'display_name', 'avatar_url', 'avatar_path', 'bio',
  'name_color', 'cover_path', 'profile_visibility', 'show_online'
]);

type ProfileRecord = Record<string, unknown> & { id?: string | number | null };
type ProfileRow = Record<string, unknown> & { id?: string | number | null };
type ProfileConversation = ProfileRecord & {
  type?: string;
  other_profile?: ProfileRecord | null;
  peer_profile?: ProfileRecord | null;
  other_user?: ProfileRecord | null;
  peer_user_id?: string | number | null;
  other_user_id?: string | number | null;
  members?: readonly ProfileRecord[];
  member_profiles?: readonly ProfileRecord[];
};
type ProfileMessage = ProfileRecord & { sender_id?: string | number | null };
type Profile = ProfileRecord & { id: string };

interface ProfileRealtimeChannel {
  on(
    event: 'postgres_changes',
    filter: {
      event: 'UPDATE';
      schema: 'public';
      table: 'profiles';
      filter: string;
      select: readonly string[];
    },
    callback: (payload: { new?: unknown }) => void
  ): ProfileRealtimeChannel;
  subscribe(callback?: (status: string) => void): ProfileRealtimeChannel;
}

interface ProfileRealtimeClient {
  channel(topic: string): ProfileRealtimeChannel;
  removeChannel?(channel: ProfileRealtimeChannel): Promise<unknown> | unknown;
}

interface ProfileRealtimeWindow {
  addEventListener?(type: string, listener: (event?: Event) => void): void;
  removeEventListener?(type: string, listener: (event?: Event) => void): void;
  dispatchEvent?(event: Event): boolean;
  CustomEvent?: new (type: string, options?: CustomEventInit<unknown>) => Event;
  __rimMessageListRenderer?: { updateProfile?(profile: Profile): void };
}

interface ProfileRealtimeLogger {
  warn?(event: string, context?: Record<string, unknown>): void;
}

interface ProfileRealtimeControllerOptions {
  client?: ProfileRealtimeClient | null;
  getUser?: () => { id?: string | number | null } | null | undefined;
  getConversations?: () => readonly ProfileConversation[];
  getActiveConversation?: () => ProfileConversation | null | undefined;
  getMessages?: () => readonly ProfileMessage[];
  conversationList?: { refresh?(options: { resolvePeers: boolean }): Promise<unknown> | unknown } | null;
  conversationShell?: { paintProvisionalHeader?(conversation: ProfileConversation): void } | null;
  avatarUrlFor?: (profile: Profile) => Promise<string | null>;
  applyPeerAvatar?: ((
    node: HTMLElement,
    profile: Profile,
    fallback: string,
    sequence: number
  ) => Promise<void> | void) | null;
  getHeaderSequence?: () => number;
  documentRef?: Pick<Document, 'getElementById'>;
  windowRef?: ProfileRealtimeWindow;
  logger?: ProfileRealtimeLogger | null;
}

function isRecord(value: unknown): value is ProfileRow {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizePublicProfile(row: unknown): Profile | null {
  if (!isRecord(row) || !row.id) return null;
  const profile: ProfileRecord = {};
  for (const field of PUBLIC_PROFILE_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(row, field)) profile[field] = row[field];
  }
  profile.id = String(row.id);
  return profile as Profile;
}

function peerIdFor(chat: ProfileConversation | null | undefined): string {
  const peer = chat?.other_profile || chat?.peer_profile || chat?.other_user || null;
  const value = peer?.id || chat?.peer_user_id || chat?.other_user_id;
  return value == null ? '' : String(value);
}

export class ProfileRealtimeController {
  private readonly client: ProfileRealtimeClient | null | undefined;
  private readonly getUser: NonNullable<ProfileRealtimeControllerOptions['getUser']>;
  private readonly getConversations: NonNullable<ProfileRealtimeControllerOptions['getConversations']>;
  private readonly getActiveConversation: NonNullable<ProfileRealtimeControllerOptions['getActiveConversation']>;
  private readonly getMessages: NonNullable<ProfileRealtimeControllerOptions['getMessages']>;
  private readonly conversationList: ProfileRealtimeControllerOptions['conversationList'];
  private readonly conversationShell: ProfileRealtimeControllerOptions['conversationShell'];
  private readonly avatarUrlFor: NonNullable<ProfileRealtimeControllerOptions['avatarUrlFor']>;
  private readonly applyPeerAvatar: ProfileRealtimeControllerOptions['applyPeerAvatar'];
  private readonly getHeaderSequence: NonNullable<ProfileRealtimeControllerOptions['getHeaderSequence']>;
  private readonly document: ProfileRealtimeControllerOptions['documentRef'];
  private readonly window: ProfileRealtimeWindow | undefined;
  private readonly logger: ProfileRealtimeLogger | null | undefined;
  private readonly channels = new Map<string, ProfileRealtimeChannel>();
  private disposed = false;
  private readonly localProfileHandler: (event?: Event) => void;
  private readonly focusHandler: () => void;

  constructor({
    client,
    getUser = () => null,
    getConversations = () => [],
    getActiveConversation = () => null,
    getMessages = () => [],
    conversationList = null,
    conversationShell = null,
    avatarUrlFor: _avatarUrlFor = async () => null,
    applyPeerAvatar = null,
    getHeaderSequence = () => 0,
    documentRef = globalThis.document,
    windowRef = globalThis.window,
    logger = null
  }: ProfileRealtimeControllerOptions = {}) {
    this.client = client;
    this.getUser = getUser;
    this.getConversations = getConversations;
    this.getActiveConversation = getActiveConversation;
    this.getMessages = getMessages;
    this.conversationList = conversationList;
    this.conversationShell = conversationShell;
    this.avatarUrlFor = _avatarUrlFor;
    this.applyPeerAvatar = applyPeerAvatar;
    this.getHeaderSequence = getHeaderSequence;
    this.document = documentRef;
    this.window = windowRef;
    this.logger = logger;
    this.localProfileHandler = event => {
      const detail = (event as CustomEvent<{ profile?: unknown }> | undefined)?.detail;
      if (detail?.profile) this.applyProfile(detail.profile);
    };
    this.focusHandler = () => {
      if (this.disposed) return;
      void Promise.resolve(this.conversationList?.refresh?.({ resolvePeers: true })).catch(error =>
        this.warn('profiles.focus.refresh.failed', error)
      );
      void this.sync();
    };
  }

  private warn(event: string, error: unknown, context: Record<string, unknown> = {}): void {
    try {
      this.logger?.warn?.(event, {
        ...context,
        message: error instanceof Error ? error.message : String(error)
      });
    } catch { /* diagnostics must not interrupt realtime cleanup */ }
  }

  start(): void {
    if (this.disposed) return;
    this.window?.addEventListener?.('rim:profile-updated', this.localProfileHandler);
    this.window?.addEventListener?.('focus', this.focusHandler);
    void this.sync();
  }

  desiredProfileIds(): string[] {
    const ids = new Set<string>();
    const ownId = this.getUser()?.id;
    if (ownId) ids.add(String(ownId));
    for (const chat of this.getConversations() || []) {
      if (chat?.type === 'direct') {
        const id = peerIdFor(chat);
        if (id) ids.add(id);
      }
      for (const member of chat?.members || chat?.member_profiles || []) {
        const id = member?.id || member?.user_id;
        if (id) ids.add(String(id));
      }
    }
    const active = this.getActiveConversation();
    if (active?.type === 'direct') {
      const id = peerIdFor(active);
      if (id) ids.add(id);
    }
    for (const message of this.getMessages() || []) {
      if (message?.sender_id) ids.add(String(message.sender_id));
    }
    return [...ids]
      .filter(id => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
      .sort();
  }

  async sync(): Promise<void> {
    if (this.disposed || !this.client?.channel) return;
    const userId = String(this.getUser()?.id || '');
    if (!userId) {
      await this.removeAllChannels();
      return;
    }
    const ids = this.desiredProfileIds();
    const desired = new Map<string, { chunk: string[]; topic: string }>();
    for (let index = 0; index < ids.length; index += 40) {
      const chunk = ids.slice(index, index + 40);
      const key = chunk.join(',');
      desired.set(key, {
        chunk,
        topic: 'rim-profiles-' + userId.slice(0, 8) + '-' + index / 40
      });
    }
    for (const [key, channel] of this.channels) {
      if (desired.has(key)) continue;
      this.channels.delete(key);
      try {
        Promise.resolve(this.client.removeChannel?.(channel)).catch(error =>
          this.warn('profiles.realtime.remove.failed', error)
        );
      } catch (error) {
        this.warn('profiles.realtime.remove.failed', error);
      }
    }
    for (const [key, value] of desired) {
      if (this.channels.has(key)) continue;
      let channel: ProfileRealtimeChannel;
      try {
        channel = this.client.channel(value.topic).on('postgres_changes', {
          event: 'UPDATE',
          schema: 'public',
          table: 'profiles',
          filter: 'id=in.(' + value.chunk.join(',') + ')',
          select: [...PUBLIC_PROFILE_FIELDS]
        }, payload => {
          if (this.disposed || this.channels.get(key) !== channel) return;
          const profile = normalizePublicProfile(payload?.new);
          if (profile) this.applyProfile(profile);
        }).subscribe(status => {
          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            this.warn('profiles.realtime.status', status, { status, profileCount: value.chunk.length });
          }
        });
        this.channels.set(key, channel);
      } catch (error) {
        this.warn('profiles.realtime.subscribe.failed', error);
      }
    }
  }

  applyProfile(row: unknown): boolean {
    const profile = normalizePublicProfile(row);
    if (!profile || this.disposed) return false;
    const id = profile.id;
    const updateConversation = (chat: ProfileConversation | null | undefined): boolean => {
      if (!chat || peerIdFor(chat) !== id) return false;
      const merged: ProfileRecord = {
        ...(chat.other_profile || chat.peer_profile || chat.other_user || {}),
        ...profile
      };
      delete merged.last_seen_at;
      chat.other_profile = merged;
      if (chat.peer_profile) chat.peer_profile = merged;
      if (chat.other_user) chat.other_user = merged;
      return true;
    };
    for (const chat of this.getConversations() || []) updateConversation(chat);
    const active = this.getActiveConversation();
    const activeUpdated = updateConversation(active);
    try {
      Promise.resolve(this.conversationList?.refresh?.({ resolvePeers: false })).catch(error =>
        this.warn('profiles.list.refresh.failed', error)
      );
    } catch { /* list rendering is best effort */ }
    try { this.window?.__rimMessageListRenderer?.updateProfile?.(profile); } catch { /* optional renderer */ }
    if (activeUpdated && active) {
      try { this.conversationShell?.paintProvisionalHeader?.(active); } catch { /* optional header */ }
      const avatar = this.document?.getElementById?.('chatHeadAvatar');
      if (avatar && this.applyPeerAvatar) {
        try {
          Promise.resolve(this.applyPeerAvatar(
            avatar,
            profile,
            String(profile.display_name || profile.username || 'П'),
            this.getHeaderSequence()
          )).catch(error => this.warn('profiles.header.avatar.failed', error));
        } catch (error) {
          this.warn('profiles.header.avatar.failed', error);
        }
      }
    }
    try {
      const EventCtor = this.window?.CustomEvent || globalThis.CustomEvent;
      if (EventCtor) this.window?.dispatchEvent?.(
        new EventCtor('rim:peer-profile-updated', { detail: { profile } })
      );
    } catch { /* cross-window event dispatch is optional */ }
    return true;
  }

  async removeAllChannels(): Promise<void> {
    const channels = [...this.channels.values()];
    this.channels.clear();
    await Promise.all(channels.map(async channel => {
      try {
        await this.client?.removeChannel?.(channel);
      } catch (error) {
        this.warn('profiles.realtime.remove.failed', error);
      }
    }));
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    this.window?.removeEventListener?.('rim:profile-updated', this.localProfileHandler);
    this.window?.removeEventListener?.('focus', this.focusHandler);
    await this.removeAllChannels();
  }
}
