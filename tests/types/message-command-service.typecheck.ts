import { MessageCommandService, type MessageCommandServiceOptions, type MessageCommandContext } from '../../src/application/message-command-service.ts';

const options: MessageCommandServiceOptions = {
  repository: {
    insert: async () => ({ ok: true, value: { id: 'm1', conversation_id: 'c1', sender_id: 'u1', body: 'hello' } }),
    update: async () => ({ ok: true, value: null }),
    remove: async () => ({ ok: true, value: null }),
    react: async () => ({ ok: true, value: null })
  },
  getUser: () => ({ id: 'u1' }),
  getConversation: () => ({ id: 'c1', type: 'direct' })
};
const service = new MessageCommandService(options);
const context: MessageCommandContext = { user: { id: 'u1' }, conversation: { id: 'c1', type: 'direct' } };
const pending: Promise<unknown> = service.sendText('hello');
void context; void pending;

// @ts-expect-error a repository is required
new MessageCommandService({ getUser: () => ({ id: 'u1' }) });
// @ts-expect-error callbacks must be callable
const invalid: MessageCommandServiceOptions = { repository: {}, getUser: 'u1', getConversation: () => null };
void invalid;
