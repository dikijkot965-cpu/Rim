import { PeerAvatarService, type AvatarStoragePort } from '../../src/application/peer-avatar-service.js';

const storage: AvatarStoragePort = {
  from: () => ({
    createSignedUrls: async paths => ({ data: paths.map(path => ({ path, signedUrl: 'https://cdn.example/' + path })) })
  })
};
const service = new PeerAvatarService({ storage, signedTtlMs: 60_000, signTtlSec: 900 });
const url: Promise<string | null> = service.urlFor({ id: 'peer-1', avatar_path: 'peer-1/avatar.png' });
void url;
service.setHeaderSequence(2);
service.dispose();

const rawArrayStorage: AvatarStoragePort = {
  from: () => ({
    createSignedUrls: async paths => paths.map(path => ({ path, signedUrl: 'https://cdn.example/' + path }))
  })
};
const rawArrayService = new PeerAvatarService({ storage: rawArrayStorage });
void rawArrayService.urlFor({ avatar_path: 'peer-1/avatar.png' });
