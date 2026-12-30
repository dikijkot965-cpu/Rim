import { Err, Ok } from '../../core/result.ts';
import { normalizeE2EScope, evaluateE2EReadiness, type E2EScopeInput } from '../../security/e2e/scope-policy.ts';



export interface E2EScopeRepositoryOptions {
  protocolReady?: boolean | ((scope: Record<string, any>) => boolean);
  isPeerExchangeVerified?: ((scope: Record<string, any>) => boolean) | null;
  isScopeVerified?: ((scope: Record<string, any>) => boolean) | null;
  isTransportReady?: ((scope: Record<string, any>) => boolean) | null;
}
export interface IncomingE2EMessageAuthorizationInput {
  conversationId?: string | number | null;
  scopeType?: string | null;
  senderUserId?: string | number | null;
  recipientId?: string | number | null;
  localUserId?: string | number | null;
  scopeEpoch?: number | string | null;
}

/** Supabase adapter for E2E eligibility and readiness. It never stores private keys. */
export class E2EScopeRepository {
  declare client: any;
  declare protocolReady: E2EScopeRepositoryOptions['protocolReady'];
  declare isPeerExchangeVerified: E2EScopeRepositoryOptions['isPeerExchangeVerified'];
  declare isTransportReady: E2EScopeRepositoryOptions['isTransportReady'];

  constructor(client: any, { protocolReady = false, isPeerExchangeVerified = null, isScopeVerified = null, isTransportReady = null }: E2EScopeRepositoryOptions = {}) {
    this.client = client;
    this.protocolReady = protocolReady;
    this.isPeerExchangeVerified = typeof isPeerExchangeVerified === 'function'
      ? isPeerExchangeVerified
      : typeof isScopeVerified === 'function' ? isScopeVerified : null;
    this.isTransportReady = isTransportReady;
  }

  async getScope(scopeInput: E2EScopeInput, userId: string | number | null | undefined): Promise<any> {
    let scope;
    try { scope = normalizeE2EScope(scopeInput); }
    catch (error) { return Err(error); }
    if (!userId) return Err(new Error('Для проверки E2E требуется авторизация.'));
    const table = scope.type === 'private_channel'
      ? 'channels'
      : ['direct', 'group'].includes(scope.type) ? 'conversations' : null;
    if (!table) return Err(new Error(scope.reason || 'Тип переписки не поддерживает безопасную проверку E2E.'));

    const fields = scope.type === 'private_channel'
      ? 'id,is_public,e2e_mode,e2e_epoch'
      : 'id,type,is_private,is_secret,e2e_mode,e2e_epoch';
    const result = await this.client.from(table).select(fields).eq('id', scope.id).maybeSingle();
    if (result.error) {
      // A missing E2E column means the E2E foundation is not installed. That
      // can preserve legacy mode for ordinary conversations, but it must not
      // downgrade an existing secret direct chat to plaintext.
      const code = String(result.error.code || '');
      const message = String(result.error.message || '');
      if ((code === '42703' || code === 'PGRST204') && /e2e_mode/i.test(message)) {
        if (scope.type === 'direct') {
          const legacyDirect = await this.client.from('conversations')
            .select('id,is_secret').eq('id', scope.id).maybeSingle();
          if (legacyDirect.error) return Err(legacyDirect.error);
          if (!legacyDirect.data) return Err(new Error('Переписка не найдена или недоступна.'));
          if (legacyDirect.data.is_secret !== false) {
            return Err(new Error('Не удалось подтвердить, что личный чат обычный: E2E-схема недоступна, отправка остановлена.'));
          }
        }
        return Ok({ scope, enabled: false, schemaUnavailable: true, readiness: { ready: false, reason: 'E2E-схема ещё не установлена.' } });
      }
      return Err(result.error);
    }
    if (!result.data) return Err(new Error('Переписка не найдена или недоступна.'));
    if (scope.type !== 'private_channel' && result.data.type !== scope.type) {
      return Err(new Error('Тип переписки не совпадает с серверной записью. Проверка E2E остановлена.'));
    }

    // Client-supplied privacy flags are hints only. Re-evaluate eligibility
    // using the canonical privacy state read from Supabase before any fallback.
    scope = normalizeE2EScope({ ...scopeInput, ...result.data, type: scope.type, id: scope.id });
    const mode = result.data.e2e_mode;
    // Ineligible scopes may use plaintext only when the database explicitly
    // confirms "off". A corrupted pending/required state is a quarantine
    // condition, not permission to fall through to a legacy write.
    if (!scope.eligible) {
      if (mode === 'off') {
        return Ok({ scope: { ...scope, ...result.data }, enabled: false, readiness: { ready: false, reason: scope.reason } });
      }
      return Err(new Error('Режим E2E конфликтует с типом или приватностью переписки. Открытый текст не отправлен.'));
    }

    // Ordinary direct chats are plaintext-compatible only when the server
    // explicitly marks E2E off. "pending", "required" and unknown states are
    // inconsistent with an ordinary direct chat and must fail closed.
    if (scope.type === 'direct' && result.data.is_secret !== true) {
      if (result.data.is_secret !== false) {
        return Err(new Error('Не удалось подтвердить тип личной переписки. Открытый текст не отправлен.'));
      }
      if (mode === 'off') {
        return Ok({ scope: { ...scope, ...result.data }, enabled: false, readiness: { ready: false, reason: 'E2E доступно только для отдельного секретного личного чата.' } });
      }
      return Err(new Error('Обычный личный чат имеет несовместимое состояние E2E. Открытый текст не отправлен.'));
    }

    // A secret direct conversation must never fall back to plaintext, even if
    // its mode was corrupted or partially migrated to off/pending.
    if (scope.type === 'direct' && result.data.is_secret === true && mode !== 'required') {
      return Err(new Error('Секретный личный чат должен оставаться в режиме обязательного E2E. Отправка остановлена для предотвращения plaintext fallback.'));
    }

    // Plaintext is allowed only when the scope is explicitly off. Pending is
    // a quarantine state: setup is incomplete, so legacy text/media paths must
    // stop rather than silently extending the plaintext history.
    if (mode === 'pending') {
      return Ok({
        scope: { ...scope, ...result.data },
        enabled: true,
        pendingActivation: true,
        readiness: Object.freeze({
          ready: false,
          transportReady: false,
          reason: 'Настройка E2E ещё не завершена. Отправка открытого текста и вложений заблокирована.'
        })
      });
    }
    if (mode === 'off') {
      return Ok({ scope: { ...scope, ...result.data }, enabled: false, readiness: { ready: false, reason: null } });
    }
    if (mode !== 'required') return Err(new Error('Неизвестный режим E2E переписки. Отправка остановлена для предотвращения plaintext fallback.')); 

    const membershipTable = scope.type === 'private_channel' ? 'channel_members' : 'conversation_members';
    const membershipKey = scope.type === 'private_channel' ? 'channel_id' : 'conversation_id';
    const membership = await this.client.from(membershipTable).select('user_id').eq(membershipKey, scope.id).eq('user_id', userId).maybeSingle();
    if (membership.error) return Err(membership.error);
    if (!membership.data) return Err(new Error('Нет доступа к этой переписке.'));

    const members = await this.client.from(membershipTable).select('user_id').eq(membershipKey, scope.id);
    if (members.error) return Err(members.error);

    // Secret direct chats are created immediately for both members. No peer acceptance
    // is required; cryptographic readiness is evaluated from registered devices below.
    const devices = await this.client.rpc('rim_e2e_get_scope_device_readiness', {
      p_scope_type: scope.type,
      p_scope_id: scope.id
    });
    if (devices.error) return Err(devices.error);

    const readinessScope = { ...scopeInput, ...result.data };
    const peerExchangeVerified = typeof this.isPeerExchangeVerified === 'function'
      ? this.isPeerExchangeVerified(readinessScope) === true
      : typeof this.protocolReady === 'function'
        ? this.protocolReady(readinessScope) === true
        : this.protocolReady === true;
    // First evaluate only account/device readiness. The peer challenge/ACK is
    // a separate peer challenge/ACK check and must not block a first prekey-encrypted send.
    const deviceReadiness = evaluateE2EReadiness({
      scope: readinessScope,
      members: members.data || [],
      devices: devices.data || [],
      peerExchangeVerified: true,
      transportReady: true
    });
    const transportReady = Array.isArray(deviceReadiness.missingUserIds)
      && deviceReadiness.missingUserIds.length === 0
      && (typeof this.isTransportReady === 'function'
        ? this.isTransportReady(readinessScope) === true
        : peerExchangeVerified === true);
    const readiness = evaluateE2EReadiness({
      scope: readinessScope,
      members: members.data || [],
      devices: devices.data || [],
      peerExchangeVerified,
      transportReady
    });
    const peerUserId = scope.type === 'direct' ? (members.data || []).map((row: { user_id?: string | number | null }) => String(row.user_id)).find((id: string) => id !== String(userId)) || null : null;
    return Ok({ scope: { ...scope, ...result.data }, enabled: result.data.e2e_mode === 'required', readiness, peerUserId, memberUserIds: [...new Set((members.data || []).map((row: { user_id?: string | number | null }) => String(row.user_id)).filter(Boolean))] });
  }

  /**
   * Authorize decrypted application messages against the live RIM scope.
   * Signal authenticates the sender; this check confirms current membership.
   */
  async authorizeIncomingMessage({ conversationId, scopeType = null, senderUserId, recipientId = null, localUserId, scopeEpoch = null }: IncomingE2EMessageAuthorizationInput = {}): Promise<any> {
    const id = String(conversationId || '');
    const sender = String(senderUserId || '');
    const local = String(localUserId || '');
    if (!id || id.length > 128 || !sender || !local || sender === local) {
      return Err(new Error('Входящее E2E-сообщение не прошло проверку отправителя и переписки.'));
    }
    let normalizedType = scopeType == null || scopeType === '' ? null : String(scopeType);
    if (!normalizedType) {
      const conversation = await this.client.from('conversations').select('id,type').eq('id', id).maybeSingle();
      if (conversation.error) return Err(conversation.error);
      if (conversation.data?.type === 'direct' || conversation.data?.type === 'group') {
        normalizedType = conversation.data.type;
      } else {
        const channel = await this.client.from('channels').select('id').eq('id', id).maybeSingle();
        if (channel.error) return Err(channel.error);
        if (channel.data?.id) normalizedType = 'private_channel';
      }
      if (!normalizedType) return Err(new Error('Не удалось определить тип E2E-переписки для входящего сообщения.'));
    }
    const candidates = [normalizedType];
    if (candidates.some(type => !['direct', 'group', 'private_channel'].includes(type))) {
      return Err(new Error('Входящее E2E-сообщение содержит неизвестный тип переписки.'));
    }
    const recipients = String(recipientId || '').split(',').map(value => value.trim()).filter(Boolean);
    if (!recipients.includes(local)) return Err(new Error('Зашифрованный конверт не адресован этому участнику переписки.'));
    const expectedEpoch = scopeEpoch == null ? null : Number(scopeEpoch);
    if (expectedEpoch !== null && (!Number.isSafeInteger(expectedEpoch) || expectedEpoch < 0)) {
      return Err(new Error('Входящее E2E-сообщение содержит некорректную версию переписки.'));
    }
    for (const type of candidates) {
      const input = type === 'direct' ? { type, id, is_secret: true }
        : type === 'group' ? { type, id, is_private: true }
          : { type: 'private_channel', id, is_public: false };
      const checked = await this.getScope(input, local);
      if (!checked.ok) {
        if (!normalizedType && checked.error?.message === 'Переписка не найдена или недоступна.') continue;
        return Err(checked.error || new Error('Не удалось проверить входящую E2E-переписку.'));
      }
      const value = checked.value;
      if (value?.enabled !== true || value?.pendingActivation === true || value?.scope?.e2e_mode !== 'required') {
        return Err(new Error('Входящее E2E-сообщение относится к переписке, в которой E2E сейчас не активно.'));
      }
      const members = new Set((value.memberUserIds || []).map((member: unknown) => String(member)));
      if (!members.has(local) || !members.has(sender)) {
        return Err(new Error('Отправитель больше не является участником этой E2E-переписки.'));
      }
      if (expectedEpoch !== null && Number(value.scope?.e2e_epoch) !== expectedEpoch) {
        return Err(new Error('Версия E2E-переписки изменилась. Устаревшее сообщение отклонено.'));
      }
      return Ok({ scope: value.scope, memberUserIds: [...members], scopeType: type });
    }
    return Err(new Error('Не удалось найти активную E2E-переписку для входящего сообщения.'));
  }

  isProtocolReady(scope: Record<string, any>): boolean {
    if (typeof this.isPeerExchangeVerified === 'function') return this.isPeerExchangeVerified(scope) === true;
    if (typeof this.protocolReady === 'function') return this.protocolReady(scope) === true;
    return this.protocolReady === true;
  }

  async requestPending(scopeInput: E2EScopeInput): Promise<any> {
    let scope;
    try { scope = normalizeE2EScope(scopeInput); }
    catch (error) { return Err(error); }
    if (!scope.eligible) return Err(new Error(scope.reason));
    if (scope.type === 'direct') return Err(new Error('Обычный личный чат нельзя перевести в E2E. Создайте отдельный секретный чат.'));
    const result = await this.client.rpc('rim_e2e_request_scope_enable', { p_scope_type: scope.type, p_scope_id: scope.id });
    return result.error ? Err(result.error) : Ok(result.data);
  }

  async activateScope(scopeInput: E2EScopeInput): Promise<any> {
    let scope;
    try { scope = normalizeE2EScope(scopeInput); }
    catch (error) { return Err(error); }
    if (!scope.eligible) return Err(new Error(scope.reason));
    if (scope.type === 'direct') return Err(new Error('Секретный личный чат должен создаваться через защищённую процедуру создания, а не активироваться поверх существующего direct-чата.'));
    if (!this.isProtocolReady(scope)) return Err(new Error('E2E нельзя активировать до успешного зашифрованного обмена со всеми участниками этой переписки.'));
    const activation = await this.client.rpc('rim_e2e_activate_scope', { p_scope_type: scope.type, p_scope_id: scope.id });
    return activation.error ? Err(activation.error) : Ok(activation.data);
  }

  async requestEnable(scopeInput: E2EScopeInput): Promise<any> {
    let scope;
    try { scope = normalizeE2EScope(scopeInput); }
    catch (error) { return Err(error); }
    if (!scope.eligible) return Err(new Error(scope.reason));
    if (scope.type === 'direct') return Err(new Error('Обычный личный чат нельзя переводить в E2E. Создайте отдельный секретный чат.'));
    if (!this.isProtocolReady(scope)) return Err(new Error('E2E нельзя включить до проверки протокола шифрования и успешного зашифрованного обмена со всеми участниками этой переписки.'));
    const pending = await this.requestPending(scopeInput);
    if (!pending.ok) return pending;
    return this.activateScope(scopeInput);
  }
}
