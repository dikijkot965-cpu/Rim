/** Единственная граница совместимости со старым интерфейсом. Новый код не обращается к legacy-глобалам напрямую. */
export function createLegacyBridge(context) {
  if (!context?.db) throw new Error('Legacy bridge missing: db');

  // These ports are consumed by the modular conversation, timeline and shell
  // surfaces. A silent no-op here can make a successful UI action diverge from
  // the lexical state still owned by the classic bootstrap.
  const requiredFns = [
    'getUser',
    'getActiveConversation',
    'setActiveConversation',
    'getConversations',
    'setConversations',
    'getMessages',
    'setMessages',
    'setReplyTarget'
  ];
  for (const key of requiredFns) {
    if (typeof context[key] !== 'function') {
      throw new Error(`Legacy bridge missing: ${key}`);
    }
  }

  return Object.freeze({
    db: context.db,
    getUser: context.getUser,
    getConversations: context.getConversations,
    setConversations: context.setConversations,
    getActiveConversation: context.getActiveConversation,
    setActiveConversation: context.setActiveConversation,
    setReplyTarget: context.setReplyTarget,
    getMessages: context.getMessages,
    setMessages: context.setMessages,
    getReplyTarget: typeof context.getReplyTarget === 'function' ? context.getReplyTarget : () => null,
    notify: typeof context.notify === 'function' ? context.notify : (message => console.info(message))
  });
}
