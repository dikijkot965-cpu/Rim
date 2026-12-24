import type {
  ClientMessageId,
  ConversationId,
  E2EReactionEventV1,
  EncryptedMediaDescriptorV1,
  MessageId,
  OperationId,
  UserId
} from '../../src/domain/message-contracts.js';
import type { ClientMessageId as RuntimeClientMessageId } from '../../src/domain/message.ts';

declare const conversationId: ConversationId;
declare const messageId: MessageId;
declare const actorId: UserId;
declare const operationId: OperationId;
declare const clientMessageId: ClientMessageId;
declare const runtimeClientMessageId: RuntimeClientMessageId;
const sharedClientMessageId: ClientMessageId = runtimeClientMessageId;

const validReaction: E2EReactionEventV1 = {
  conversationId,
  scopeType: 'direct',
  scopeEpoch: 1,
  operationId,
  eventType: 'rim.chat.reaction.v1',
  schemaVersion: 1,
  targetMessageId: messageId,
  actorId,
  emoji: '👍',
  active: true,
  occurredAt: new Date().toISOString()
};
void validReaction;
void clientMessageId;
void sharedClientMessageId;

// Branded identifiers must not be interchangeable with arbitrary strings.
// @ts-expect-error raw strings are not validated ConversationIds
const invalidConversationId: ConversationId = 'conversation-123';
// @ts-expect-error message and conversation identifiers are distinct domains
const invalidMessageId: MessageId = conversationId;
// @ts-expect-error a client operation ID cannot be substituted for a server message ID
const invalidOperationTarget: MessageId = operationId;
void invalidConversationId;
void invalidMessageId;
void invalidOperationTarget;

declare const encryptedMediaDescriptor: EncryptedMediaDescriptorV1;
// The relay-visible descriptor must never carry raw media decryption material.
// @ts-expect-error content keys remain inside Signal-encrypted payloads
encryptedMediaDescriptor.key;
// @ts-expect-error IV metadata remains inside the encrypted payload envelope
encryptedMediaDescriptor.iv;
