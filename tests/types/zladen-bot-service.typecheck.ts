import { ZladenBotService, type ZladenBotResult, type ZladenSupabaseClient } from '../../src/application/zladen-bot-service.ts';

const client: ZladenSupabaseClient = {
  functions: {
    invoke: async (_name, _options) => ({ data: { ok: true, result: { installed: true } }, error: null })
  }
};
const service = new ZladenBotService({ client, getUser: () => ({ id: 'user-1' }) });
const result: Promise<ZladenBotResult> = service.install();
void service.setState('active');
void service.updateOwnerProfile({ display_name: 'Злыдя', avatar_path: 'user-1/avatar.webp' });
// @ts-expect-error system bot states are a closed domain.
void service.setState('removed');
void result;
