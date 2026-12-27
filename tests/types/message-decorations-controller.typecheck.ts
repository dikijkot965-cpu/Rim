import {
  MessageDecorationsController,
  type MessageDecorationMessage,
  type MessageDecorationsClient,
  type MessageDecorationsControllerOptions
} from '../../src/application/message-decorations-controller.ts';

const messages: readonly MessageDecorationMessage[] = [
  { id: 'message-1', attachment_path: 'user-1/conversation-1/file.jpg', attachment_kind: 'image' }
];

const options: MessageDecorationsControllerOptions = {
  client: {} as MessageDecorationsClient,
  getUser: () => ({ id: 'user-1' }),
  getMessages: () => messages,
  documentRef: document,
  windowRef: window as unknown as import('../../src/application/message-decorations-controller.ts').MessageDecorationsWindow
};

const controller = new MessageDecorationsController(options);
void controller.decorate();
controller.invalidate();
controller.dispose();

// @ts-expect-error DOM references must be actual Document instances.
new MessageDecorationsController({ documentRef: 42 });

// @ts-expect-error Every decorated message must have a stable identifier.
const invalidMessage: MessageDecorationMessage = { attachment_path: 'missing-id' };

void invalidMessage;
