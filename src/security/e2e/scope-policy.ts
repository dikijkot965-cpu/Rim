/**
 * RIM E2E scope policy.
 * Send readiness is separate from optional peer challenge/ACK verification.
 */
export const E2E_PROTOCOL_PROFILE = 'OPEN-E2EE-SP1' as const;
export const E2E_SCOPE_TYPES = Object.freeze(['direct', 'group', 'private_channel'] as const);
export type E2EScopeType = typeof E2E_SCOPE_TYPES[number];

export interface E2EScopeInput {
  type?: string | null;
  scopeType?: string | null;
  id?: string | number | null;
  scopeId?: string | number | null;
  is_private?: boolean;
  isPrivate?: boolean;
  is_public?: boolean;
  isPublic?: boolean;
  [key: string]: unknown;
}
export interface NormalizedE2EScope {
  type: string;
  id: string;
  eligible: boolean;
  reason?: string;
}
export interface E2EParticipant {
  user_id?: string | number | null;
  userId?: string | number | null;
  status?: string | null;
  protocol_profile?: string | null;
  algorithm_suite?: string | null;
}
export interface E2EReadiness {
  ready: boolean;
  transportReady: boolean;
  peerExchangeVerified: boolean;
  reason: string | null | undefined;
  missingUserIds?: string[];
  scope: NormalizedE2EScope;
}
export interface E2EReadinessOptions {
  scope?: E2EScopeInput;
  members?: E2EParticipant[];
  devices?: E2EParticipant[];
  protocolReady?: boolean;
  peerExchangeVerified?: boolean;
  transportReady?: boolean;
}
export interface EncryptedMessageEnvelope {
  encryption_version?: number;
  encrypted_payload?: unknown;
  body?: string | null;
}
export interface EncryptedEnvelopeOptions {
  scope?: E2EScopeInput;
  protocolReady?: boolean;
  transportReady?: boolean;
}

export function normalizeE2EScope(input: E2EScopeInput = {}): NormalizedE2EScope {
  const type = String(input.type || input.scopeType || '').trim().toLowerCase();
  const id = String(input.id || input.scopeId || '').trim();
  if (!id || id.length > 128) throw new Error('Для E2E требуется корректный идентификатор переписки.');

  if (type === 'direct') return Object.freeze({ type, id, eligible: true });
  if (type === 'group') {
    if (input.is_private !== true && input.isPrivate !== true) {
      return Object.freeze({ type, id, eligible: false, reason: 'E2E разрешено только в приватных группах.' });
    }
    return Object.freeze({ type, id, eligible: true });
  }
  if (type === 'channel' || type === 'private_channel') {
    if (input.is_public === true || input.isPublic === true) {
      return Object.freeze({ type: 'private_channel', id, eligible: false, reason: 'Публичные каналы не поддерживают E2E.' });
    }
    if (input.is_public !== false && input.isPublic !== false) {
      return Object.freeze({ type: 'private_channel', id, eligible: false, reason: 'Не удалось подтвердить приватность канала.' });
    }
    return Object.freeze({ type: 'private_channel', id, eligible: true });
  }
  return Object.freeze({ type, id, eligible: false, reason: 'Этот тип переписки не поддерживает E2E.' });
}

export function evaluateE2EReadiness(options: E2EReadinessOptions = {}): E2EReadiness {
  const {
    scope = {},
    members = [],
    devices = [],
    protocolReady = false,
    peerExchangeVerified = protocolReady,
    transportReady = peerExchangeVerified
  } = options;
  const normalized = normalizeE2EScope(scope);
  if (!normalized.eligible) {
    return Object.freeze({ ready: false, transportReady: false, peerExchangeVerified: peerExchangeVerified === true, reason: normalized.reason, scope: normalized });
  }
  const memberIds = [...new Set(members.map(row => String(row?.user_id ?? row?.userId ?? '')).filter(Boolean))];
  if (!memberIds.length) {
    return Object.freeze({ ready: false, transportReady: false, peerExchangeVerified: peerExchangeVerified === true, reason: 'Список участников пуст.', scope: normalized });
  }
  const activeByUser = new Set(devices
    .filter(row => row?.status === 'active' && (row?.protocol_profile ?? row?.algorithm_suite) === E2E_PROTOCOL_PROFILE)
    .map(row => String(row.user_id ?? row.userId ?? '')));
  const missing = memberIds.filter(id => !activeByUser.has(id));
  if (missing.length) {
    return Object.freeze({
      ready: false,
      transportReady: false,
      peerExchangeVerified: peerExchangeVerified === true,
      reason: 'Не все участники зарегистрировали совместимые E2E-устройства.',
      missingUserIds: missing,
      scope: normalized
    });
  }
  if (normalized.type !== 'direct' && peerExchangeVerified !== true) {
    return Object.freeze({
      ready: false,
      transportReady: true,
      peerExchangeVerified: false,
      reason: 'Для приватных групп и каналов требуется проверка обмена участниками.',
      missingUserIds: [],
      scope: normalized
    });
  }
  if (transportReady !== true) {
    return Object.freeze({
      ready: false,
      transportReady: false,
      peerExchangeVerified: peerExchangeVerified === true,
      reason: 'Зашифрованный транспорт Signal Relay ещё не подключён.',
      missingUserIds: [],
      scope: normalized
    });
  }
  return Object.freeze({
    ready: true,
    transportReady: true,
    peerExchangeVerified: peerExchangeVerified === true,
    reason: null,
    missingUserIds: [],
    scope: normalized
  });
}

export function assertEncryptedMessageEnvelope(
  message: EncryptedMessageEnvelope | null | undefined,
  { scope, protocolReady = false, transportReady = protocolReady }: EncryptedEnvelopeOptions = {}
): true {
  const normalized = normalizeE2EScope(scope);
  if (!normalized.eligible) throw new Error(normalized.reason || 'E2E недоступно для этой переписки.');
  if (!transportReady) throw new Error('Отправка заблокирована: защищённый E2E-транспорт не готов.');
  if (!message || message.encryption_version !== 1 || !message.encrypted_payload || typeof message.encrypted_payload !== 'object') {
    throw new Error('Отправка заблокирована: отсутствует корректный зашифрованный конверт.');
  }
  if (typeof message.body === 'string' && message.body.length) {
    throw new Error('Отправка заблокирована: в E2E-переписке нельзя передавать открытый текст.');
  }
  return true;
}
