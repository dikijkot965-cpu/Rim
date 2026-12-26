import { paintDirectPeerHeader, type DirectPeerHeaderProfile } from '../src/application/paint-direct-peer-header.ts';

const peer: DirectPeerHeaderProfile = {
  id: 'peer-1',
  display_name: 'Peer',
  show_online: true,
  last_seen_at: new Date().toISOString()
};

void paintDirectPeerHeader({
  conversation: { id: 'conversation-1', type: 'direct', other_profile: peer },
  user: { id: 'user-1' },
  repository: {},
  resolveChatHeader: async ({ conversation }) => ({
    title: conversation.title || 'Peer',
    peer
  }),
  applyPeerAvatar: async (node, profile, fallback, sequence) => {
    void node;
    void profile?.id;
    const label: string = fallback;
    const token: number = sequence;
    void label;
    void token;
  },
  documentRef: { getElementById: () => null }
});

// @ts-expect-error Non-direct conversations are rejected by the caller-facing contract.
void paintDirectPeerHeader({ conversation: { id: 'group-1', type: 'group' }, resolveChatHeader: async () => ({ title: 'Group' }) });
