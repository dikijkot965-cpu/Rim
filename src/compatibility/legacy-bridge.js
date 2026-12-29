/** Strict adapter for the remaining classic-bootstrap state boundary. */
const REQUIRED_STATE_PORTS = Object.freeze(['getUser','getActiveConversation','setActiveConversation','getConversations','setConversations','getMessages','setMessages','getReplyTarget','setReplyTarget','notify']);
function isRecord(value) { return Boolean(value) && typeof value === 'object' && !Array.isArray(value); }
export function createLegacyBridge(context) {
  if (!isRecord(context) || !isRecord(context.db) || typeof context.db.from !== 'function') throw new TypeError('Legacy bridge missing: Supabase client');
  for (const key of REQUIRED_STATE_PORTS) if (typeof context[key] !== 'function') throw new TypeError(`Legacy bridge missing: ${key}`);
  return Object.freeze({ db: context.db, getUser: context.getUser, getConversations: context.getConversations, setConversations: context.setConversations, getActiveConversation: context.getActiveConversation, setActiveConversation: context.setActiveConversation, setReplyTarget: context.setReplyTarget, getReplyTarget: context.getReplyTarget, getMessages: context.getMessages, setMessages: context.setMessages, notify: context.notify });
}
