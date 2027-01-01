import {
  bindFeaturesSurface,
  type FeaturesSurfaceMessage,
  type FeaturesSurfaceOptions,
  type FeaturesSurfaceWindow
} from '../../src/composition/features-surface.ts';

const message: FeaturesSurfaceMessage = {
  id: 'message-1',
  conversation_id: 'conversation-1',
  sender_id: 'user-1',
  body: 'Тестовое сообщение'
};

const windowPort = {} as unknown as FeaturesSurfaceWindow;
const options: FeaturesSurfaceOptions = {
  client: {},
  getUser: () => ({ id: 'user-1' }),
  getMessages: () => [message],
  conversationList: {
    touchFavoritesActivity: () => {},
    ensureFavoritesRow: () => {}
  },
  windowRef: windowPort,
  lifecycle: { add: dispose => dispose }
};

const surface = bindFeaturesSurface(options);
void surface.favorites;
void surface.writer;
void surface.music;

// The message getter must retain the canonical message shape.
const messages: readonly FeaturesSurfaceMessage[] = options.getMessages?.() ?? [];
void messages;

// @ts-expect-error a message used by the favorites action must have an identity.
const invalidMessage: FeaturesSurfaceMessage = { body: 'missing id' };

// @ts-expect-error lifecycle cleanup must be callable.
const invalidOptions: FeaturesSurfaceOptions = { lifecycle: { add: 42 } };

void invalidMessage;
void invalidOptions;
