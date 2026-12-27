import { Container } from '../../src/core/container.js';

interface AppBindings {
  readonly logger: { info(message: string): void };
  readonly auth: { signIn(): Promise<void> };
}
const container = new Container<AppBindings>();
const logger: AppBindings['logger'] = { info: message => { void message; } };
container.value('logger', logger);
container.factory('auth', current => ({
  async signIn() { current.get('logger').info('sign-in'); }
}));
const auth: AppBindings['auth'] = container.get('auth');
const exists: boolean = container.has('auth');
const objectTokenValue: unknown = container.get(Symbol('external'));
void auth; void exists; void objectTokenValue;

// @ts-expect-error unknown binding names are rejected by the typed overload.
container.get('database');
// @ts-expect-error unknown binding names are rejected by the typed overload.
container.has('database');
// @ts-expect-error values must match the declared binding.
container.value('logger', { signIn: async () => {} });
