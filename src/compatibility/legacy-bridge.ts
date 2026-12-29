/** Strict adapter for the remaining classic-bootstrap state boundary. */
const REQUIRED_STATE_PORTS = Object.freeze([
  'getUser',
  'getActiveConversation',
  'setActiveConversation',
  'getConversations',
  'setConversations',
  'getMessages',
  'setMessages',
  'getReplyTarget',
  'setReplyTarget',
  'notify'
] as const);

export interface LegacyDatabaseClient {
  from(table: string): unknown;
}
export interface LegacyBridge {
  readonly db: LegacyDatabaseClient;
  readonly getUser: () => unknown;
  readonly getActiveConversation: () => unknown;
  readonly setActiveConversation: (value: unknown) => void;
  readonly getConversations: () => unknown;
  readonly setConversations: (value: unknown) => void;
  readonly getMessages: () => unknown;
  readonly setMessages: (value: unknown) => void;
  readonly getReplyTarget: () => unknown;
  readonly setReplyTarget: (value: unknown) => void;
  readonly notify: (message: string) => void;
}

export function createLegacyBridge(context: unknown): LegacyBridge {
  if (!context || typeof context !== 'object' || !('db' in context) || !(context as { db?: unknown }).db || typeof ((context as { db: { from?: unknown } }).db).from !== 'function') {
    throw new TypeError('Legacy bridge missing: Supabase client');
  }
  const record = context as Record<string, unknown>;
  for (const key of REQUIRED_STATE_PORTS) {
    if (typeof record[key] !== 'function') {
      throw new TypeError(`Legacy bridge missing: ${key}`);
    }
  }
  return Object.freeze({
    db: record.db as LegacyDatabaseClient,
    getUser: record.getUser as () => unknown,
    getConversations: record.getConversations as () => unknown,
    setConversations: record.setConversations as (value: unknown) => void,
    getActiveConversation: record.getActiveConversation as () => unknown,
    setActiveConversation: record.setActiveConversation as (value: unknown) => void,
    setReplyTarget: record.setReplyTarget as (value: unknown) => void,
    getReplyTarget: record.getReplyTarget as () => unknown,
    getMessages: record.getMessages as () => unknown,
    setMessages: record.setMessages as (value: unknown) => void,
    notify: record.notify as (message: string) => void
  });
}
