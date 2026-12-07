import { Err, Ok } from '../../core/result.js';
import { normalizeE2EScope, evaluateE2EReadiness } from '../../security/e2e/scope-policy.js';

/** Supabase adapter for E2E eligibility and readiness. It never stores private keys. */
export class E2EScopeRepository {
  constructor(client, { protocolReady = false, isScopeVerified = null, isTransportReady = null } = {}) {
    this.client = client;
    this.protocolReady = protocolReady;
    this.isScopeVerified = isScopeVerified;
    this.isTransportReady = isTransportReady;
  }

  async getScope(scopeInput, userId) {
    let scope;
    try { scope = normalizeE2EScope(scopeInput); }
    catch (error) { return Err(error); }
    if (!userId) return Err(new Error('Для проверки E2E требуется авторизация.'));
    if (!scope.eligible) return Ok({ scope, enabled: false, readiness: { ready: false, reason: scope.reason } });

    const table = scope.type === 'private_channel' ? 'channels' : 'conversations';
    const fields = scope.type === 'private_channel'
      ? 'id,is_public,e2e_mode,e2e_epoch'
      : 'id,type,is_private,is_secret,e2e_mode,e2e_epoch';
    const result = await this.client.from(table).select(fields).eq('id', scope.id).maybeSingle();
    if (result.error) {
      // Before the E2E foundation migration exists, the database cannot mark
      // a conversation as required. Preserve legacy messaging only for the
      // precise missing-column/schema-cache error; all other lookup failures
      // fail closed in the caller.
      const code = String(result.error.code || '');
      const message = String(result.error.message || '');
      if ((code === '42703' || code === 'PGRST204') && /e2e_mode/i.test(message)) {
        return Ok({ scope, enabled: false, schemaUnavailable: true, readiness: { ready: false, reason: 'E2E-схема ещё не установлена.' } });
      }
      return Err(result.error);
    }
    if (!result.data) return Err(new Error('Переписка не найдена или недоступна.'));
    if (scope.type === 'direct' && result.data.is_secret !== true) {
      return Ok({ scope: { ...scope, ...result.data }, enabled: false, readiness: { ready: false, reason: 'E2E доступно только для отдельного секретного личного чата.' } });
    }

    const mode = result.data.e2e_mode;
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

    let invitationStatus = null;
    if (scope.type === 'direct') {
      const invitation = await this.getDirectInvitationStatus(scope.id);
      if (!invitation.ok) return invitation;
      invitationStatus = invitation.value;
      if (invitationStatus.accepted !== true) {
        const peerUserId = invitationStatus.peer_user_id
          || (members.data || []).map(row => String(row.user_id)).find(id => id !== String(userId))
          || null;
        return Ok({
          scope: { ...scope, ...result.data },
          enabled: true,
          pendingSecretRequest: true,
          invitationStatus,
          peerUserId,
          memberUserIds: [...new Set((members.data || []).map(row => String(row.user_id)).filter(Boolean))],
          readiness: Object.freeze({
            ready: false,
            transportReady: false,
            identityVerified: false,
            reason: 'Секретное приглашение ещё не принято собеседником. Передача сообщений заблокирована.'
          })
        });
      }
    }

    const devices = await this.client.rpc('rim_e2e_get_scope_device_readiness', {
      p_scope_type: scope.type,
      p_scope_id: scope.id
    });
    if (devices.error) return Err(devices.error);

    const readinessScope = { ...scopeInput, ...result.data };
    const protocolReady = typeof this.isScopeVerified === 'function'
      ? this.isScopeVerified(readinessScope) === true
      : typeof this.protocolReady === 'function'
        ? this.protocolReady(readinessScope) === true
        : this.protocolReady === true;
    const baseReadiness = evaluateE2EReadiness({ scope: readinessScope, members: members.data || [], devices: devices.data || [], protocolReady });
    // Transport readiness is intentionally distinct from peer identity verification.
    // If every member has an active compatible device and the production Signal
    // mailbox is connected, prekey-encrypted messages can be queued for offline
    // recipients. The separate challenge/ACK remains available for identity checks.
    const transportReady = Array.isArray(baseReadiness.missingUserIds)
      && baseReadiness.missingUserIds.length === 0
      && typeof this.isTransportReady === 'function'
      && this.isTransportReady(readinessScope) === true;
    const readiness = Object.freeze({ ...baseReadiness, transportReady, identityVerified: protocolReady });
    const peerUserId = scope.type === 'direct' ? (members.data || []).map(row => String(row.user_id)).find(id => id !== String(userId)) || null : null;
    return Ok({ scope: { ...scope, ...result.data }, enabled: result.data.e2e_mode === 'required', readiness, peerUserId, invitationStatus, memberUserIds: [...new Set((members.data || []).map(row => String(row.user_id)).filter(Boolean))] });
  }

  async getDirectInvitationStatus(conversationId) {
    if (!conversationId) return Err(new Error('Не указан секретный диалог.'));
    try {
      const result = await this.client.rpc('rim_e2e_get_direct_invitation_status', {
        p_conversation_id: conversationId
      });
      return result.error ? Err(result.error) : Ok(result.data || {});
    } catch (error) {
      return Err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  async acceptDirectInvitation(conversationId) {
    if (!conversationId) return Err(new Error('Не указан секретный диалог.'));
    try {
      const result = await this.client.rpc('rim_e2e_accept_direct_invitation', {
        p_conversation_id: conversationId
      });
      return result.error ? Err(result.error) : Ok(result.data || {});
    } catch (error) {
      return Err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  async cancelDirectInvitation(conversationId) {
    if (!conversationId) return Err(new Error('Не указан секретный диалог.'));
    try {
      const result = await this.client.rpc('rim_e2e_cancel_direct_invitation', {
        p_conversation_id: conversationId
      });
      return result.error ? Err(result.error) : Ok(result.data === true);
    } catch (error) {
      return Err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  async declineDirectInvitation(conversationId) {
    if (!conversationId) return Err(new Error('Не указан секретный диалог.'));
    try {
      const result = await this.client.rpc('rim_e2e_decline_direct_invitation', {
        p_conversation_id: conversationId
      });
      return result.error ? Err(result.error) : Ok(result.data === true);
    } catch (error) {
      return Err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  isProtocolReady(scope) {
    if (typeof this.isScopeVerified === 'function') return this.isScopeVerified(scope) === true;
    return typeof this.protocolReady === 'function' ? this.protocolReady(scope) === true : this.protocolReady === true;
  }

  async requestPending(scopeInput) {
    let scope;
    try { scope = normalizeE2EScope(scopeInput); }
    catch (error) { return Err(error); }
    if (!scope.eligible) return Err(new Error(scope.reason));
    if (scope.type === 'direct') return Err(new Error('Обычный личный чат нельзя перевести в E2E. Создайте отдельный секретный чат.'));
    const result = await this.client.rpc('rim_e2e_request_scope_enable', { p_scope_type: scope.type, p_scope_id: scope.id });
    return result.error ? Err(result.error) : Ok(result.data);
  }

  async activateScope(scopeInput) {
    let scope;
    try { scope = normalizeE2EScope(scopeInput); }
    catch (error) { return Err(error); }
    if (!scope.eligible) return Err(new Error(scope.reason));
    if (scope.type === 'direct') return Err(new Error('Секретный личный чат должен создаваться через защищённую процедуру создания, а не активироваться поверх существующего direct-чата.'));
    if (!this.isProtocolReady(scope)) return Err(new Error('E2E нельзя активировать до успешного зашифрованного обмена со всеми участниками этой переписки.'));
    const activation = await this.client.rpc('rim_e2e_activate_scope', { p_scope_type: scope.type, p_scope_id: scope.id });
    return activation.error ? Err(activation.error) : Ok(activation.data);
  }

  async requestEnable(scopeInput) {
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
