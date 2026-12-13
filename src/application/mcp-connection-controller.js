const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const SCOPE_LABELS = {
  'identity:read': 'Профиль: чтение',
  'conversations:metadata:read': 'Список обычных чатов (без секретных/E2E)',
  'messages:read': 'Текст сообщений обычных чатов (отдельное разрешение)',
  'finance:read': 'Виртуальные балансы: чтение',
  'exchange:read': 'Биржа: рынки, стакан и мои заявки'
};

export class MCPConnectionController {
  constructor({ service, documentRef = globalThis.document, windowRef = globalThis.window, notify = () => {} } = {}) {
    this.service = service;
    this.document = documentRef;
    this.window = windowRef;
    this.notify = notify;
    this.modal = null;
    this.click = this.#onClick.bind(this);
    this.submit = this.#onSubmit.bind(this);
    this.busy = false;
    this.modalGeneration = 0;
  }

  open() {
    this.dispose();
    const generation = ++this.modalGeneration;
    const html = `
      <section class="rim-mcp-settings">
        <header><span class="eyebrow">RIM DEVELOPER PLATFORM</span><h2 class="modal-title">MCP-подключения</h2>
          <p>Подключайте внешние AI-клиенты к RIM через Model Context Protocol. Токены ограничены правами и сроком действия.</p></header>
        <div class="rim-mcp-warning"><b>Только чтение в версии 1.</b> Текст сообщений доступен только при отдельном разрешении; секретные чаты и E2E-переписка всегда исключены. Переводы, выпуск валюты и торговые заявки через MCP запрещены.</div>
        <form class="rim-mcp-create" data-mcp-create>
          <label>Название подключения<input name="name" required minlength="3" maxlength="64" placeholder="Например, локальный AI-ассистент"></label>
          <label>Срок действия<select name="expires_in_days"><option value="30">30 дней</option><option value="90" selected>90 дней</option><option value="180">180 дней</option><option value="365">365 дней</option></select></label>
          <fieldset><legend>Разрешения</legend>
            ${Object.entries(SCOPE_LABELS).map(([scope,label]) => `<label class="rim-mcp-scope"><input type="checkbox" name="scopes" value="${esc(scope)}"><span>${esc(label)}</span></label>`).join('')}
          </fieldset>
          <button class="primary-btn" type="submit">＋ Создать MCP-токен</button>
        </form>
        <div class="rim-mcp-token-result" data-mcp-token hidden></div>
        <div class="rim-mcp-connections" data-mcp-connections><div class="rim-mcp-empty">Загрузка подключений…</div></div>
        <button class="action-btn" type="button" data-mcp-action="close">Закрыть</button>
      </section>`;
    this.window?.showModal?.(html);
    queueMicrotask(() => {
      if (generation !== this.modalGeneration) return;
      this.modal = this.document?.querySelector?.('#modalRoot .modal') || null;
      if (!this.modal) return;
      this.modal.removeEventListener('click', this.click);
      this.modal.addEventListener('click', this.click);
      this.modal.removeEventListener('submit', this.submit);
      this.modal.addEventListener('submit', this.submit);
      void this.refresh();
    });
  }

  async refresh() {
    const modal = this.modal;
    const generation = this.modalGeneration;
    const host = modal?.querySelector?.('[data-mcp-connections]');
    if (!host) return;
    host.innerHTML = '<div class="rim-mcp-empty">Загрузка подключений…</div>';
    try {
      const connections = await this.service.list();
      if (this.modal !== modal || generation !== this.modalGeneration) return;
      host.innerHTML = connections.length ? connections.map(item => {
        const revoked = !!item.revoked_at || Date.parse(item.expires_at) <= Date.now();
        const scopes = (item.scopes || []).map(scope => SCOPE_LABELS[scope] || scope).map(esc).join(' · ');
        return `<article class="rim-mcp-card">
          <div><b>${esc(item.name)}</b><span>${revoked ? 'Отключено / истекло' : 'Активно'}</span>
            <small>${scopes}</small><small>Истекает: ${esc(new Date(item.expires_at).toLocaleDateString('ru-RU'))} · Последнее использование: ${item.last_used_at ? esc(new Date(item.last_used_at).toLocaleString('ru-RU')) : 'ещё не использовалось'}</small></div>
          <div class="rim-mcp-card-actions">
            <button type="button" data-mcp-action="rotate" data-connection-id="${esc(item.id)}" ${revoked ? 'disabled' : ''}>Ротировать</button>
            <button type="button" data-mcp-action="revoke" data-connection-id="${esc(item.id)}" ${revoked ? 'disabled' : ''}>Отозвать</button>
          </div>
        </article>`;
      }).join('') : '<div class="rim-mcp-empty">Подключений пока нет. Создайте первое выше.</div>';
    } catch (error) {
      if (this.modal !== modal || generation !== this.modalGeneration) return;
      host.innerHTML = '<div class="rim-mcp-empty">Не удалось загрузить подключения: ' + esc(error?.message || '') + '</div>';
    }
  }

  #showToken(token, title, modal = this.modal, generation = this.modalGeneration) {
    if (!modal || this.modal !== modal || generation !== this.modalGeneration) return false;
    const host = modal.querySelector?.('[data-mcp-token]');
    if (!host) return false;
    host.hidden = false;
    host.innerHTML = `<b>${esc(title)}</b><p>Токен виден только сейчас. Скопируйте его в настройку MCP-клиента; после закрытия окна RIM не сможет показать его повторно.</p><code data-mcp-token-value>${esc(token)}</code><button type="button" data-mcp-action="copy">Копировать токен</button>`;
    return true;
  }

  async #onSubmit(event) {
    const form = event.target?.closest?.('[data-mcp-create]');
    if (!form || this.busy) return;
    const modal = this.modal;
    const generation = this.modalGeneration;
    event.preventDefault();
    this.busy = true;
    const button = form.querySelector('button[type="submit"]');
    if (button) { button.disabled = true; button.textContent = 'Создаём…'; }
    try {
      const data = new FormData(form);
      const result = await this.service.create({
        name: data.get('name'),
        scopes: data.getAll('scopes'),
        expiresInDays: Number(data.get('expires_in_days'))
      });
      if (this.modal !== modal || generation !== this.modalGeneration) {
        try {
          if (!result?.connection?.id) throw new Error('Created MCP connection ID is missing.');
          await this.service.revoke(result.connection.id);
        } catch {
          this.notify('MCP-токен создан после закрытия окна, не был показан и не удалось автоматически отозвать подключение. Проверьте настройки MCP.');
        }
        return;
      }
      this.#showToken(result.token, 'MCP-подключение создано', modal, generation);
      form.reset();
      await this.refresh();
      if (this.modal === modal && generation === this.modalGeneration) {
        this.notify('MCP-токен создан. Сохраните его сейчас.');
      }
    } catch (error) {
      if (this.modal === modal && generation === this.modalGeneration) {
        this.notify('Не удалось создать MCP-подключение: ' + (error?.message || 'ошибка'));
      }
    } finally {
      this.busy = false;
      if (this.modal === modal && generation === this.modalGeneration && button) {
        button.disabled = false;
        button.textContent = '＋ Создать MCP-токен';
      }
    }
  }

  async #onClick(event) {
    const button = event.target?.closest?.('[data-mcp-action]');
    if (!button) return;
    const modal = this.modal;
    const generation = this.modalGeneration;
    const isCurrent = () => this.modal === modal && this.modalGeneration === generation;
    const action = button.dataset.mcpAction;
    if (action === 'close') { this.window?.closeModal?.(); this.dispose(); return; }
    if (action === 'copy') {
      const token = modal?.querySelector?.('[data-mcp-token-value]')?.textContent || '';
      try {
        await this.window?.navigator?.clipboard?.writeText(token);
        if (isCurrent()) this.notify('Токен скопирован.');
      } catch {
        if (isCurrent()) this.notify('Автокопирование недоступно. Выделите токен и скопируйте вручную.');
      }
      return;
    }
    const id = button.dataset.connectionId;
    if (action === 'revoke') {
      if (!this.window?.confirm?.('Немедленно отозвать MCP-токен? Все клиенты с ним потеряют доступ.')) return;
      button.disabled = true;
      try {
        await this.service.revoke(id);
        if (!isCurrent()) return;
        await this.refresh();
        if (isCurrent()) this.notify('MCP-токен отозван.');
      } catch (error) {
        if (isCurrent()) {
          button.disabled = false;
          this.notify('Не удалось отозвать токен: ' + (error?.message || ''));
        }
      }
      return;
    }
    if (action === 'rotate') {
      if (!this.window?.confirm?.('Ротировать токен? Старый токен перестанет работать немедленно.')) return;
      button.disabled = true;
      try {
        const result = await this.service.rotate(id);
        if (!isCurrent()) {
          try { await this.service.revoke(id); }
          catch {
            this.notify('Ротация завершилась после закрытия окна, но новый токен не был показан и не удалось автоматически отозвать подключение. Проверьте настройки MCP.');
          }
          return;
        }
        this.#showToken(result.token, 'Токен ротирован', modal, generation);
        await this.refresh();
        if (isCurrent()) this.notify('Старый MCP-токен отозван, новый создан.');
      } catch (error) {
        if (isCurrent()) {
          button.disabled = false;
          this.notify('Не удалось ротировать токен: ' + (error?.message || ''));
        }
      }
    }
  }

  dispose() {
    const modal = this.modal;
    this.modalGeneration += 1;
    modal?.removeEventListener?.('click', this.click);
    modal?.removeEventListener?.('submit', this.submit);
    const tokenHost = modal?.querySelector?.('[data-mcp-token]');
    if (tokenHost) {
      tokenHost.textContent = '';
      tokenHost.hidden = true;
    }
    this.modal = null;
  }
}
