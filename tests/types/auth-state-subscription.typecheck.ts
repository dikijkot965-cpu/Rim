import type { SupabaseClient } from '@supabase/supabase-js';
import {
  bindAuthStateSubscription,
  type AuthStateChangeHandler,
  type AuthStateClient,
  type AuthStateLogger
} from '../../src/core/auth-state-subscription.js';

const handler: AuthStateChangeHandler = (event, session) => {
  const eventName: string = event;
  const currentSession: unknown = session;
  void eventName;
  void currentSession;
};
const client: AuthStateClient = {
  auth: {
    onAuthStateChange(callback) {
      callback('SIGNED_IN', null);
      return { data: { subscription: { unsubscribe: () => undefined } } };
    }
  }
};
const logger: AuthStateLogger = { warn: (event, context) => { void event; void context.label; } };
const dispose: (() => void) | null = bindAuthStateSubscription(client, handler, logger);
dispose?.();

declare const supabaseClient: SupabaseClient;
bindAuthStateSubscription(supabaseClient, handler, console);

// @ts-expect-error auth state handlers must be callable.
bindAuthStateSubscription(client, 42);
