import type { OwnPresenceOptions, OwnPresenceRpcClient } from '../../src/application/own-presence-controller.ts';
import { OwnPresenceController } from '../../src/application/own-presence-controller.ts';

const client: OwnPresenceRpcClient = {
  rpc: async name => { void name; return { data: null, error: null }; },
  from: table => ({
    update: values => {
      void table; void values;
      return { eq: async (column, value) => { void column; void value; return { error: null }; } };
    }
  })
};
const options: OwnPresenceOptions = {
  client,
  getUser: () => ({ id: 'user-1' }),
  intervalMs: 60_000,
  documentRef: null,
  windowRef: null
};
const controller = new OwnPresenceController(options);
const touch: Promise<void> = controller.touch();
void touch;
// @ts-expect-error only the server-authoritative presence RPC is allowed by this adapter
client.rpc('update_profile_last_seen');
