import { E2EDeviceRepository, type E2EDeviceIdentityVault } from '../../src/infrastructure/supabase/e2e-device-repository.ts';
import { E2EScopeRepository, type E2EScopeRepositoryOptions, type IncomingE2EMessageAuthorizationInput } from '../../src/infrastructure/supabase/e2e-scope-repository.ts';
import { evaluateE2EReadiness, normalizeE2EScope, type E2EScopeInput, type E2EReadiness } from '../../src/security/e2e/scope-policy.ts';

const scope: E2EScopeInput = { type: 'private_channel', id: 'channel-1', is_public: false };
const readiness: E2EReadiness = evaluateE2EReadiness({ scope, members: [{ user_id: 'u1' }], devices: [{ user_id: 'u1', status: 'active', algorithm_suite: 'OPEN-E2EE-SP1' }], transportReady: true });
const normalized = normalizeE2EScope(scope);
const options: E2EScopeRepositoryOptions = { protocolReady: true, isTransportReady: () => true };
const authorization: IncomingE2EMessageAuthorizationInput = { conversationId: 'c1', senderUserId: 'u1', localUserId: 'u2', recipientId: 'u2' };
const vault = null as unknown as E2EDeviceIdentityVault;
void E2EDeviceRepository;
void E2EScopeRepository;
void readiness;
void normalized;
void options;
void authorization;
void vault;
