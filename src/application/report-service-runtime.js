import { Err, Ok } from '../core/result.js';

const REPORT_REASONS = new Set(['spam', 'harassment', 'scam', 'inappropriate', 'other']);
const REPORT_TYPES = new Set(['message', 'channel', 'comment', 'group']);

function errorValue(error) {
  return error instanceof Error ? error : new Error(String(error || 'Неизвестная ошибка.'));
}

/** User reports boundary over the user_reports table. */
export class ReportService {
  constructor({
    client,
    getUser,
    notify = () => {},
    closeModal = null,
    documentRef = globalThis.document,
    showModal = null,
    windowRef = globalThis.window,
    logger = null
  } = {}) {
    this.client = client;
    this.getUser = getUser;
    this.notify = notify;
    this.closeModal = closeModal || (() => this.window?.closeModal?.());
    this.document = documentRef;
    this.showModal = showModal || ((html) => this.window?.showModal?.(html));
    this.window = windowRef;
    this.logger = logger;
    this.boundModalRoot = null;
    this.handleModalAction = event => {
      const button = event.target?.closest?.('[data-rim-report-action]');
      if (!button) return;
      if (button.dataset?.rimReportAction === 'close') this.#closeModal();
      else if (button.dataset?.rimReportAction === 'submit') {
        void this.submitFromDom().then(result => {
          if (!result?.ok) this.#safeNotify(result?.error?.message || 'Не удалось отправить жалобу.');
        }).catch(error => {
          this.#logFailure('submit', error);
          this.#safeNotify('Не удалось отправить жалобу.');
        });
      }
    };
  }

  #detachModal() {
    this.boundModalRoot?.removeEventListener?.('click', this.handleModalAction);
    this.boundModalRoot = null;
  }

  #closeModal() {
    this.#detachModal();
    try { this.closeModal?.(); } catch (error) { this.#logFailure('close_modal', error); }
  }

  #safeNotify(message) {
    try { this.notify(message); } catch (error) { this.#logFailure('notify', error); }
  }

  #logFailure(action, error) {
    try {
      this.logger?.warn?.('reports.action.failed', {
        action,
        message: error instanceof Error ? error.message : String(error)
      });
    } catch { /* logging must not change the report result */ }
  }

  #show(html) {
    this.#detachModal();
    this.showModal(html);
    const root = this.document?.getElementById?.('modalRoot');
    if (!root?.addEventListener) return;
    root.addEventListener('click', this.handleModalAction);
    this.boundModalRoot = root;
  }

  openForm(prefill = {}) {
    const username = String(prefill.username ?? '').trim().replace(/^@+/, '').slice(0, 32);
    const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[ch]);
    this.#show(`<h2 class="modal-title">⚑ Жалоба</h2>
      <label class="field-label">На кого жалоба (username)</label>
      <input class="field" id="reportUsername" maxlength="32" value="${esc(username)}" placeholder="username">
      <label class="field-label">Причина</label>
      <select class="field" id="reportReason">
        <option value="spam">Спам</option>
        <option value="harassment">Оскорбления или травля</option>
        <option value="scam">Мошенничество</option>
        <option value="inappropriate">Недопустимый контент</option>
        <option value="other">Другое</option>
      </select>
      <label class="field-label">Подробности</label>
      <textarea class="field" id="reportDetails" rows="4" maxlength="2000" placeholder="Опиши проблему"></textarea>
      <div class="modal-actions">
        <button class="action-btn" type="button" data-rim-report-action="close">Отмена</button>
        <button class="primary-btn" type="button" data-rim-report-action="submit">Отправить</button>
      </div>`);
  }

  async #persistReport(payload) {
    try {
      if (!this.client?.from) return Err(new Error('Сервис жалоб временно недоступен.'));
      const { error } = await this.client.from('user_reports').insert(payload);
      if (error) return Err(errorValue(error));
      this.#closeModal();
      this.#safeNotify('Жалоба передана модераторам.');
      return Ok(true);
    } catch (error) {
      this.#logFailure('persist', error);
      return Err(errorValue(error));
    }
  }

  async submitFromDom() {
    try {
      const user = this.getUser?.();
      if (!user?.id) return Err(new Error('Требуется вход в РИМ.'));
      const documentRef = this.document;
      if (!documentRef?.getElementById) return Err(new Error('Форма жалобы недоступна.'));
      const username = String(documentRef.getElementById('reportUsername')?.value || '').trim().replace(/^@+/, '').toLowerCase();
      const reason = String(documentRef.getElementById('reportReason')?.value || 'other').trim();
      const details = String(documentRef.getElementById('reportDetails')?.value || '').trim();
      if (!details) return Err(new Error('Добавь подробности жалобы.'));
      if (details.length > 2000) return Err(new Error('Подробности жалобы не должны превышать 2000 символов.'));
      if (!username) return Err(new Error('Укажи username пользователя, на которого подаёшь жалобу.'));
      if (!REPORT_REASONS.has(reason)) return Err(new Error('Выбери допустимую причину жалобы.'));
      if (!this.client?.from) return Err(new Error('Сервис жалоб временно недоступен.'));

      const { data: target, error: targetError } = await this.client
        .from('profiles')
        .select('id')
        .eq('username', username)
        .maybeSingle();
      if (targetError) return Err(errorValue(targetError));
      if (!target?.id) return Err(new Error('Пользователь не найден.'));
      if (String(target.id) === String(user.id)) return Err(new Error('Нельзя отправить жалобу на собственный аккаунт.'));

      return await this.#persistReport({
        reporter_id: user.id,
        reported_user_id: target.id,
        reason,
        details
      });
    } catch (error) {
      this.#logFailure('submit_from_dom', error);
      return Err(errorValue(error));
    }
  }

  async submitStructured({
    type = 'message',
    messageId = null,
    conversationId = null,
    channelId = null,
    commentId = null,
    reason = 'other',
    details
  } = {}) {
    try {
      const user = this.getUser?.();
      if (!user?.id) return Err(new Error('Требуется вход в РИМ.'));
      const text = String(details ?? '').trim();
      const why = String(reason ?? 'other').trim();
      if (!text) return Err(new Error('Добавьте подробности жалобы.'));
      if (text.length > 2000) return Err(new Error('Подробности жалобы не должны превышать 2000 символов.'));
      if (!REPORT_TYPES.has(type)) return Err(new Error('Не удалось определить тип объекта жалобы.'));
      if (!REPORT_REASONS.has(why)) return Err(new Error('Выбери допустимую причину жалобы.'));

      const targetId = type === 'channel' ? channelId
        : type === 'comment' ? commentId
        : type === 'group' ? conversationId
        : messageId;
      if (targetId === null || targetId === undefined || !String(targetId).trim()) {
        return Err(new Error('Не удалось определить объект жалобы.'));
      }

      return await this.#persistReport({
        reporter_id: user.id,
        reason: why,
        details: text,
        report_type: type,
        message_id: type === 'message' ? targetId : null,
        reported_conversation_id: conversationId || null,
        reported_channel_id: channelId || null,
        reported_comment_id: commentId || null
      });
    } catch (error) {
      this.#logFailure('submit_structured', error);
      return Err(errorValue(error));
    }
  }

  dispose() {
    this.#detachModal();
  }
}
