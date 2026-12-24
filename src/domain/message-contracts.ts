/**
 * Shared, compile-time-only contracts for the RIM messaging vertical slice.
 *
 * These declarations do not define a deployed Signal wire format. Runtime
 * payloads must still be validated at the trust boundary before use.
 */

export type Brand<T, Name extends string> = T & { readonly __brand: Name };

export type UserId = Brand<string, 'UserId'>;
export type ConversationId = Brand<string, 'ConversationId'>;
export type MessageId = Brand<string, 'MessageId'>;
export type ClientMessageId = Brand<string, 'ClientMessageId'>;
export type DeviceId = Brand<number, 'DeviceId'>;
export type OperationId = Brand<string, 'OperationId'>;
export type StorageObjectPath = Brand<string, 'StorageObjectPath'>;

export type E2EScopeType = 'direct' | 'group' | 'private_channel';
export type E2EMode = 'off' | 'pending' | 'required' | 'unavailable';

export interface E2EScopeContext {
  readonly conversationId: ConversationId;
  readonly scopeType: E2EScopeType;
  readonly scopeEpoch: number;
}

export type DeliveryState =
  | 'queued'
  | 'encrypting'
  | 'submitted'
  | 'accepted'
  | 'delivered'
  | 'read'
  | 'failed'
  | 'cancelled';

export interface MessageIdentity {
  readonly id: MessageId;
  readonly clientMessageId: ClientMessageId;
  readonly conversationId: ConversationId;
  readonly senderId: UserId;
  readonly createdAt: string;
}

export interface PlaintextMessageRecord extends MessageIdentity {
  readonly kind: 'text';
  readonly body: string;
  readonly replyToMessageId: MessageId | null;
}

/**
 * Server-visible metadata for an encrypted object. The media content key and
 * IV belong inside the Signal-encrypted message payload, never in this record.
 */
export interface EncryptedMediaDescriptorV1 {
  readonly version: 1;
  readonly algorithm: 'AES-256-GCM';
  readonly objectPath: StorageObjectPath;
  readonly contentType: string;
  readonly size: number;
  readonly sha256: string;
}

export interface EncryptedMessageRecord extends MessageIdentity, E2EScopeContext {
  readonly kind: 'e2e-text' | 'e2e-media';
  readonly protocolVersion: string;
  readonly ciphertext: string;
  readonly media?: EncryptedMediaDescriptorV1;
}

export interface E2EReactionEventV1 extends E2EScopeContext {
  /** Stable deduplication identity, reused for retries of this exact event. */
  readonly operationId: OperationId;
  readonly eventType: 'rim.chat.reaction.v1';
  readonly schemaVersion: 1;
  readonly targetMessageId: MessageId;
  readonly actorId: UserId;
  readonly emoji: string;
  /** Explicit state avoids ambiguous toggle behavior on duplicate delivery. */
  readonly active: boolean;
  readonly occurredAt: string;
}

/**
 * Proposed application-level request contract. This is not yet a supported
 * runtime capability and must not be sent until the E2E event handler exists.
 */
export interface E2EForwardRequestV1 {
  readonly operationId: OperationId;
  readonly source: {
    readonly scope: E2EScopeContext;
    readonly messageId: MessageId;
  };
  readonly target: E2EScopeContext;
  readonly attribution: 'show-original-sender' | 'hide-original-sender';
}

export interface Result<T, E = Error> {
  readonly ok: true;
  readonly value: T;
}

export interface Failure<E = Error> {
  readonly ok: false;
  readonly error: E;
}

export type RIMResult<T, E = Error> = Result<T, E> | Failure<E>;

export interface MessageDeliveryPort {
  sendText(input: {
    readonly conversationId: ConversationId;
    readonly clientMessageId: ClientMessageId;
    readonly body: string;
    readonly replyToMessageId?: MessageId | null;
  }): Promise<RIMResult<MessageIdentity>>;
}

export interface LocalE2EMessageStorePort {
  putMessage(message: EncryptedMessageRecord, options: { readonly expectedUserId: UserId }): Promise<void>;
  getMessage(
    scope: E2EScopeContext,
    messageId: MessageId,
    options: { readonly expectedUserId: UserId }
  ): Promise<EncryptedMessageRecord | null>;
}

export interface E2EEventTransportPort {
  sendEncrypted(input: {
    readonly scope: E2EScopeContext;
    readonly operationId: OperationId;
    readonly eventType: string;
    readonly payload: unknown;
  }): Promise<RIMResult<{ readonly accepted: boolean }>>;
}
