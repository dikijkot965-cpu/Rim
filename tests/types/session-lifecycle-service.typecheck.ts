import { SessionLifecycleService, type SessionLifecycleOptions } from '../../src/application/session-lifecycle-service.ts';

const options: SessionLifecycleOptions = {
  client: {
    auth: {
      signOut: async input => {
        const scope: 'local' = input.scope;
        return { error: null };
      },
      getSession: async () => ({ data: { session: null }, error: null })
    },
    removeChannel: async () => 'ok'
  },
  documentRef: { getElementById: id => id === 'authStatus' ? { textContent: '' } : null },
  windowRef: null,
  notify: message => { void message; },
  onBeforeSignOut: async () => undefined,
  onAfterSignOut: async () => undefined,
  lifecycleHookTimeoutMs: 1000,
  channelCleanupTimeoutMs: 1000
};
const service = new SessionLifecycleService(options);
const result: Promise<{ readonly ok: true; readonly value: true } | { readonly ok: false; readonly error: unknown }> = service.signOut();
void result;

const invalidScope = {
  auth: {
    // @ts-expect-error ordinary device sign-out must not request global revocation
    signOut: async (_input: { readonly scope: 'global' }) => ({ error: null })
  }
} satisfies NonNullable<SessionLifecycleOptions['client']>;
void invalidScope;
