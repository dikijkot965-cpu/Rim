import type {
  FavoritesClient,
  FavoritesMessage,
  FavoritesTab,
  FavoritesUser,
  FavoritesWorkspaceOptions
} from '../../src/features/favorites-workspace.ts';

declare const client: FavoritesClient;

const user: FavoritesUser = { id: 'user-1' };
const message: FavoritesMessage = {
  id: 'message-1',
  conversation_id: 'conversation-1',
  sender_id: 'user-1',
  body: 'Saved message',
  created_at: '2027-01-02T00:00:00.000Z'
};
const options: FavoritesWorkspaceOptions = {
  db: client,
  getUser: () => user,
  writer: async () => undefined,
  logger: { error: () => undefined, warn: () => undefined },
  windowRef: { alert: () => undefined, confirm: () => true }
};
const validTab: FavoritesTab = 'messages';

// @ts-expect-error a favorite owner must have a stable identifier
const missingUserId: FavoritesUser = {};
// @ts-expect-error the tab union must reject unknown workspace sections
const invalidTab: FavoritesTab = 'archive';
// @ts-expect-error saved messages require a message identifier
const missingMessageId: FavoritesMessage = { body: 'no id' };

void options;
void message;
void validTab;
void missingUserId;
void invalidTab;
void missingMessageId;
