import { resolveChatHeader, type ChatHeaderRepository, type ResolvedPeerProfile } from '../src/application/resolve-chat-header.ts';
const peer: ResolvedPeerProfile = { id: 'p1', username: 'peer', show_online: true };
const repository: ChatHeaderRepository = { getPeerPresence: async () => ({ ok: true, value: { show_online: true } }), getDirectPeer: async () => ({ ok: true, value: peer }) };
void resolveChatHeader({ conversation: { id: 'c1', type: 'direct', other_profile: peer }, user: { id: 'u1' }, repository });
// @ts-expect-error Peer identifiers cannot be objects.
const invalid: ResolvedPeerProfile = { id: { nested: true } };
void invalid;
