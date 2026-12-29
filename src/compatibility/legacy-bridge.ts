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
export interface LegacyBridgeContext {
  readonly db?: { readonly from?: unknown } | null;
  readonly getUser?: unknown;
  readonly getActiveConversation?: unknown;
  readonly setActiveConversation?: unknown;
  readonly getConversations?: unknown;
  readonly setConversations?: unknown;
  readonly getMessages?: unknown;
  readonly setMessages?: unknown;
  readonly getReplyTarget?: unknown;
  readonly setReplyTarget?: unknown;
  readonly notify?: unknown;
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

export function createLegacyBridge(context: LegacyBridgeContext | null | undefined): LegacyBridge {
  if (!context?.db || typeof context.db.from !== 'function') {
    throw new TypeError('Legacy bridge missing: Supabase client');
  }

  for (const key of REQUIRED_STATE_PORTS) {
    if (typeof context[key] !== 'function') {
      throw new TypeError(`Legacy bridge missing: ${key}`);
    }
  }

  return Object.freeze({
    db: context.db as LegacyDatabaseClient,
    getUser: context.getUser as () => unknown,
    getConversations: context.getConversations as () => unknown,
    setConversations: context.setConversations as (value: unknown) => void,
    getActiveConversation: context.getActiveConversation as () => unknown,
    setActiveConversation: context.setActiveConversation as (value: unknown) => void,
    setReplyTarget: context.setReplyTarget as (value: unknown) => void,
    getReplyTarget: context.getReplyTarget as () => unknown,
    getMessages: context.getMessages as () => unknown,
    setMessages: context.setMessages as (value: unknown) => void,
    notify: context.notify as (message: string) => void
  });
}
