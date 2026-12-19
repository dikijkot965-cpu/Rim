import { escapeHtml } from '../core/html.js';
/**
 * Composition: imperial session + admin command window routes.
 */
import { ImperialSessionController } from '../application/imperial-session-controller.js';
import { AdminCommandService } from '../application/admin-command-service.js';

function reportAdminCommand(result, { notify, logger } = {}) {
  if (!result) return result;
  if (!result.ok) {
    const message = result.error?.message || result.error || 'Админ-операция не выполнена.';
    notify?.(String(message));
    logger?.warn?.('admin.command.failed', { message: String(message) });
  }
  return result;
}

function escHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[ch]);
}

/**
 * @param {object} deps
 */
export function bindAdminSurface({
  client,
  e2eDiagnostics = null,
  getUser,
  notify,
  logger,
  container,
  lifecycle,
  documentRef = globalThis.document,
  windowRef = globalThis.window
} = {}) {
  const win = windowRef;
  const doc = documentRef;

  const imperialSession = new ImperialSessionController({
    client,
    getUser,
    logger
  });
  container?.value?.('imperialSession', imperialSession);
  win.__RIM_IMPERIAL_SESSION_OWNED = true;
  win.loadImperialRole = () => imperialSession.loadRole();
  win.isImperator = () => imperialSession.isImperator();
  lifecycle?.add?.(() => {
    win.__RIM_IMPERIAL_SESSION_OWNED = false;
    imperialSession.dispose?.();
  });

  const adminCommands = new AdminCommandService({
    client,
    getUser,
    canManage: () => imperialSession.isImperator(),
    notify,
    logger
  });
  container?.value?.('adminCommands', adminCommands);
  win.__RIM_ADMIN_COMMANDS_OWNED = true;

  const report = result => reportAdminCommand(result, { notify, logger });
  const adminClickHandler = event => {
    const button = event.target?.closest?.('[data-rim-admin-action]');
    if (!button) return;
    const action = button.dataset?.rimAdminAction;
    const userId = button.dataset?.userId || '';
    if (action === 'set-role') void win.rimAdminSetRole?.(userId);
    else if (action === 'show-sessions') void win.rimAdminShowUserSessions?.(userId);
    else if (action === 'revoke-session') void win.rimAdminRevokeSession?.(button.dataset.sessionId || '');
    else if (action === 'close-page') void win.rimClosePage?.();
    else if (action === 'save-ad') void win.rimSaveAd?.();
    else if (action === 'load-stats') void win.rimLoadStats?.();
    else if (action === 'load-e2e') void win.rimLoadE2EDiagnostics?.();
    else if (action === 'run-system-diagnostics') void win.rimRunSystemDiagnostics?.();
    else if (action === 'load-system-diagnostics') void win.rimLoadSystemDiagnosticsHistory?.();
    else if (action === 'run-security-audit') void win.rimRunSecurityAudit?.();
    else if (action === 'load-security-audit') void win.rimLoadSecurityAuditHistory?.();
    else if (action === 'finance-open') void win.rimOpenImperialFinance?.();
    else if (action === 'rin-limits-load') void win.rimAdminLoadRinLimits?.();
    else if (action === 'rin-limits-save') void win.rimAdminSaveRinLimits?.();
    else if (action === 'users-search') void win.rimAdminUsersMode?.('search');
    else if (action === 'users-load') void win.rimLoadAdminUsers?.();
    else if (action === 'users-hide') void win.rimAdminUsersMode?.('hidden');
    else if (action === 'notification-create') void win.rimAdminCreateNotification?.();
    else if (action === 'notification-toggle') void win.rimAdminToggleNotification?.(button.dataset.campaignId || '', button.dataset.active !== 'true');
    else if (action === 'notification-refresh') void win.rimLoadNotificationCampaigns?.();
  };
  const adminChangeHandler = event => {
    const control = event.target?.closest?.('[data-rim-admin-change="ads-enabled"]');
    if (control) void win.rimToggleAds?.(!!control.checked);
  };
  const adminInputHandler = event => {
    const control = event.target?.closest?.('[data-rim-admin-input="ad-channel-search"]');
    if (control) void win.rimFindAdChannels?.();
  };
  doc?.addEventListener?.('click', adminClickHandler);
  doc?.addEventListener?.('change', adminChangeHandler);
  doc?.addEventListener?.('input', adminInputHandler);
  lifecycle?.add?.(() => {
    doc?.removeEventListener?.('click', adminClickHandler);
    doc?.removeEventListener?.('change', adminChangeHandler);
    doc?.removeEventListener?.('input', adminInputHandler);
  });

  win.rimToggleAds = async enabled => {
    const result = report(await adminCommands.toggleAds(enabled));
    if (result?.ok) {
      const status = doc.getElementById('rimAdsGlobalStatus');
      if (status) status.textContent = enabled ? 'Реклама включена.' : 'Реклама отключена.';
      const checkbox = doc.getElementById('rimAdsEnabled');
      if (checkbox) checkbox.checked = !!enabled;
      notify?.(enabled ? 'Реклама включена.' : 'Вся реклама отключена.');
    } else {
      const checkbox = doc.getElementById('rimAdsEnabled');
      if (checkbox) checkbox.checked = !enabled;
    }
    return result;
  };

  win.rimAdminSetRole = async id => {
    const role = doc.getElementById('rimRole-' + id)?.value;
    const result = report(await adminCommands.setUserRole(id, role));
    if (result?.ok) {
      notify?.('Роль изменена.');
      if (typeof win.rimLoadAdminUsers === 'function') await win.rimLoadAdminUsers();
      if (typeof win.adminUsersLoad === 'function') await win.adminUsersLoad();
    }
    return result;
  };

  win.rimSaveAd = async () => {
    const selected = doc.querySelector('input[name="rimAdChannel"]:checked')?.value || null;
    const result = report(await adminCommands.saveAd({
      title: doc.getElementById('rimAdTitle')?.value,
      body: doc.getElementById('rimAdBody')?.value,
      url: doc.getElementById('rimAdUrl')?.value,
      channelId: selected,
      imageFile: doc.getElementById('rimAdImage')?.files?.[0] || null,
      amount: doc.getElementById('rimAdAmount')?.value,
      paymentStatus: doc.getElementById('rimAdPayment')?.value || 'unpaid'
    }));
    if (result?.ok) {
      if (result.value?.warning) notify?.(result.value.warning);
      else notify?.('Рекламная кампания создана.');
      await win.rimLoadAdsAdmin?.();
    }
    return result;
  };

  win.rimLoadAdsAdmin = async () => {
    const out = doc.getElementById('rimAdsList');
    if (!out) return;
    const result = await adminCommands.listCampaigns();
    if (!result.ok) {
      out.textContent = 'Не удалось загрузить кампании: ' + (result.error?.message || result.error);
      return result;
    }
    const ads = result.value || [];
    if (!ads.length) {
      out.innerHTML = '<div class="empty-state">Кампаний пока нет.</div>';
      return result;
    }
    out.innerHTML = ads.map(ad => {
      const title = escHtml(ad.title || 'Кампания');
      const status = escHtml(ad.status || '');
      return `<div class="card"><b>${title}</b><div class="feature-small">${status}</div></div>`;
    }).join('');
    return result;
  };

  win.rimAdminSendNotice = async () => {
    const result = report(await adminCommands.sendNotice({
      username: doc.getElementById('rimNoticeUsername')?.value,
      title: doc.getElementById('rimNoticeTitle')?.value,
      body: doc.getElementById('rimNoticeBody')?.value
    }));
    if (result?.ok) {
      notify?.(`Обращение отправлено: ${result.value} получателей.`);
      const u = doc.getElementById('rimNoticeUsername');
      const t = doc.getElementById('rimNoticeTitle');
      const b = doc.getElementById('rimNoticeBody');
      if (u) u.value = '';
      if (t) t.value = '';
      if (b) b.value = '';
    }
    return result;
  };


  win.rimAdminCreateNotification = async () => {
    const result = report(await adminCommands.createNotificationCampaign({
      title: doc.getElementById('rimCampaignTitle')?.value,
      body: doc.getElementById('rimCampaignBody')?.value,
      imageFile: doc.getElementById('rimCampaignImage')?.files?.[0] || null,
      imageUrl: doc.getElementById('rimCampaignImageUrl')?.value,
      design: doc.getElementById('rimCampaignDesign')?.value || 'winter',
      deliveryMode: doc.getElementById('rimCampaignMode')?.value || 'popup',
      startsAt: doc.getElementById('rimCampaignStartsAt')?.value || new Date().toISOString(),
      repeatIntervalMinutes: doc.getElementById('rimCampaignInterval')?.value || 0,
      maxDeliveries: doc.getElementById('rimCampaignCount')?.value || 1,
      active: !!doc.getElementById('rimCampaignActive')?.checked
    }));
    if (result?.ok) {
      notify?.('Кампания уведомлений сохранена.');
      const title = doc.getElementById('rimCampaignTitle');
      const body = doc.getElementById('rimCampaignBody');
      const image = doc.getElementById('rimCampaignImage');
      if (title) title.value = '';
      if (body) body.value = '';
      if (image) image.value = '';
      await win.rimLoadNotificationCampaigns?.();
    }
    return result;
  };

  win.rimLoadNotificationCampaigns = async () => {
    const out = doc.getElementById('rimNotificationCampaignList');
    if (!out) return;
    out.textContent = 'Загрузка кампаний…';
    const result = report(await adminCommands.listNotificationCampaigns());
    if (!result?.ok) { out.textContent = 'Не удалось загрузить кампании.'; return result; }
    const rows = result.value || [];
    if (!rows.length) { out.textContent = 'Кампаний пока нет.'; return result; }
    out.innerHTML = rows.map(row => {
      const title = escHtml(row.title);
      const state = row.is_active ? 'Активна' : 'Приостановлена';
      const date = escHtml(new Date(row.starts_at).toLocaleString('ru-RU'));
      const mode = escHtml(row.delivery_mode);
      return `<div class="rim-admin-user"><div><b>${title}</b><small>${state} · ${mode} · начало: ${date}</small><small>Повтор: ${Number(row.repeat_interval_minutes)} мин. · показов: ${Number(row.max_deliveries)}</small></div><button class="action-btn" type="button" data-rim-admin-action="notification-toggle" data-campaign-id="${escHtml(row.id)}" data-active="${row.is_active ? 'true' : 'false'}">${row.is_active ? 'Приостановить' : 'Включить'}</button></div>`;
    }).join('');
    return result;
  };

  win.rimAdminToggleNotification = async (id, active) => {
    const result = report(await adminCommands.setNotificationCampaignActive(id, active));
    if (result?.ok) {
      notify?.(active ? 'Кампания включена.' : 'Кампания приостановлена.');
      await win.rimLoadNotificationCampaigns?.();
    }
    return result;
  };

  win.rimRunSystemDiagnostics = async () => {
    const out = doc.getElementById('rimSystemDiagnostics');
    const button = doc.querySelector('[data-rim-admin-action="run-system-diagnostics"]');
    if (!out) return;
    await imperialSession.loadRole?.();
    if (!imperialSession.isImperator()) { out.textContent = 'Доступ закрыт.'; return; }
    if (!client?.functions?.invoke) { out.textContent = 'Supabase Edge Functions недоступны.'; return; }
    if (button) button.disabled = true;
    out.textContent = 'Выполняется read-only проверка. Результат будет сохранён в журнале…';
    try {
      const { data, error } = await client.functions.invoke('rim-auto-lab', { body: { action: 'run' } });
      if (error) {
        let message = error.message || 'Не удалось запустить диагностику.';
        try { const payload = await error.context?.json?.(); if (payload?.error) message = payload.error; } catch { /* keep the SDK error */ }
        throw new Error(message);
      }
      const result = data?.result;
      if (!data?.ok || !result?.persisted || !result?.run_id) {
        throw new Error(data?.error || 'Лаборатория не подтвердила сохранение результата.');
      }
      out.replaceChildren();
      const summary = doc.createElement('p');
      summary.textContent = `Статус: ${result.status}. Проверок: ${result.summary?.total ?? 0}; успешно: ${result.summary?.passed ?? 0}; предупреждений: ${result.summary?.warnings ?? 0}; ошибок: ${result.summary?.errors ?? 0}. Запуск: ${result.run_id}.`;
      out.append(summary);
      for (const check of Array.isArray(result.checks) ? result.checks : []) {
        const row = doc.createElement('div');
        row.className = 'rim-admin-user';
        const label = doc.createElement('b');
        label.textContent = `${check.status === 'ok' ? '✓' : check.status === 'warning' ? '!' : '×'} ${String(check.label || check.key || check.id || 'Проверка')}`;
        const detail = doc.createElement('small');
        detail.textContent = String(check.detail || (check.count == null ? '' : `Записей: ${check.count}`));
        row.append(label, detail);
        out.append(row);
      }
      const saved = doc.createElement('small');
      saved.className = 'rim-update-muted';
      saved.textContent = `Сохранено: ${result.created_at || 'время не указано'} · ID ${result.run_id}`;
      out.append(saved);
      return result;
    } catch (error) {
      out.textContent = `Ошибка диагностики: ${error?.message || error}`;
      logger?.warn?.('admin.system_diagnostics.failed', { message: String(error?.message || error).slice(0, 180) });
      return null;
    } finally {
      if (button) button.disabled = false;
    }
  };

  win.rimLoadSystemDiagnosticsHistory = async () => {
    const out = doc.getElementById('rimSystemDiagnosticsHistory');
    if (!out) return;
    await imperialSession.loadRole?.();
    if (!imperialSession.isImperator()) { out.textContent = 'Доступ закрыт.'; return; }
    if (!client?.functions?.invoke) { out.textContent = 'Supabase Edge Functions недоступны.'; return; }
    out.textContent = 'Загрузка сохранённых запусков…';
    try {
      const { data, error } = await client.functions.invoke('rim-auto-lab', { body: { action: 'list' } });
      if (error) throw new Error(error.message || 'Не удалось загрузить историю диагностики.');
      const runs = data?.result?.runs;
      if (!data?.ok || !Array.isArray(runs)) throw new Error(data?.error || 'Лаборатория вернула некорректную историю.');
      out.replaceChildren();
      if (!runs.length) { out.textContent = 'Сохранённых запусков пока нет.'; return runs; }
      for (const run of runs) {
        const row = doc.createElement('div');
        row.className = 'rim-admin-user';
        const title = doc.createElement('b');
        title.textContent = `${String(run.status || 'unknown').toUpperCase()} · ${String(run.created_at || '')}`;
        const summary = doc.createElement('small');
        summary.textContent = `Проверок: ${run.summary?.total ?? 0}; успешно: ${run.summary?.passed ?? 0}; предупреждений: ${run.summary?.warnings ?? 0}; ошибок: ${run.summary?.errors ?? 0}`;
        const id = doc.createElement('small');
        id.textContent = `ID: ${String(run.id || '')}`;
        row.append(title, summary, id);
        out.append(row);
      }
      return runs;
    } catch (error) {
      out.textContent = `Не удалось загрузить историю: ${error?.message || error}`;
      logger?.warn?.('admin.system_diagnostics.history_failed', { message: String(error?.message || error).slice(0, 180) });
      return null;
    }
  };

  win.rimRunSecurityAudit = async () => {
    const out = doc.getElementById('rimSecurityAudit');
    const button = doc.querySelector('[data-rim-admin-action="run-security-audit"]');
    if (!out) return;
    await imperialSession.loadRole?.();
    if (!imperialSession.isImperator()) { out.textContent = 'Доступ закрыт.'; return; }
    if (!client?.functions?.invoke) { out.textContent = 'Supabase Edge Functions недоступны.'; return; }
    if (button) button.disabled = true;
    out.textContent = 'Выполняется read-only аудит каталога PostgreSQL…';
    try {
      const { data, error } = await client.functions.invoke('rim-security-lab', { body: { action: 'run' } });
      if (error) {
        let message = error.message || 'Не удалось запустить аудит безопасности.';
        try { const payload = await error.context?.json?.(); if (payload?.error) message = payload.error; } catch { /* keep the SDK error */ }
        throw new Error(message);
      }
      const result = data?.result;
      if (!data?.ok || !result?.persisted || !result?.run_id) throw new Error(data?.error || 'Лаборатория не подтвердила сохранение отчёта.');
      out.replaceChildren();
      const summary = doc.createElement('p');
      summary.textContent = `Статус: ${result.status}. Проверок: ${result.summary?.total ?? 0}; успешно: ${result.summary?.passed ?? 0}; предупреждений: ${result.summary?.warnings ?? 0}; ошибок: ${result.summary?.errors ?? 0}. ID: ${result.run_id}.`;
      out.append(summary);
      for (const check of Array.isArray(result.checks) ? result.checks : []) {
        const row = doc.createElement('div'); row.className = 'rim-admin-user';
        const label = doc.createElement('b');
        label.textContent = `${check.status === 'ok' ? '✓' : check.status === 'warning' ? '!' : '×'} ${String(check.label || check.key || 'Проверка')}`;
        const detail = doc.createElement('small');
        detail.textContent = `${check.count == null ? '' : `Записей: ${check.count}. `}${String(check.detail || '')}`;
        row.append(label, detail); out.append(row);
      }
      const saved = doc.createElement('small'); saved.className = 'rim-update-muted';
      saved.textContent = `Сохранено: ${result.created_at || 'время не указано'} · ${result.run_id}`;
      out.append(saved); return result;
    } catch (error) {
      out.textContent = `Ошибка аудита безопасности: ${error?.message || error}`;
      logger?.warn?.('admin.security_audit.failed', { message: String(error?.message || error).slice(0, 180) });
      return null;
    } finally { if (button) button.disabled = false; }
  };

  win.rimLoadSecurityAuditHistory = async () => {
    const out = doc.getElementById('rimSecurityAuditHistory');
    if (!out) return;
    await imperialSession.loadRole?.();
    if (!imperialSession.isImperator()) { out.textContent = 'Доступ закрыт.'; return; }
    if (!client?.functions?.invoke) { out.textContent = 'Supabase Edge Functions недоступны.'; return; }
    out.textContent = 'Загрузка истории аудитов…';
    try {
      const { data, error } = await client.functions.invoke('rim-security-lab', { body: { action: 'list' } });
      if (error) throw new Error(error.message || 'Не удалось загрузить историю аудитов.');
      const runs = data?.result?.runs;
      if (!data?.ok || !Array.isArray(runs)) throw new Error(data?.error || 'Лаборатория вернула некорректную историю.');
      out.replaceChildren();
      if (!runs.length) { out.textContent = 'Сохранённых аудитов пока нет.'; return runs; }
      for (const run of runs) {
        const row = doc.createElement('div'); row.className = 'rim-admin-user';
        const title = doc.createElement('b'); title.textContent = `${String(run.status || 'unknown').toUpperCase()} · ${String(run.created_at || '')}`;
        const summary = doc.createElement('small'); summary.textContent = `Проверок: ${run.summary?.total ?? 0}; успешно: ${run.summary?.passed ?? 0}; предупреждений: ${run.summary?.warnings ?? 0}; ошибок: ${run.summary?.errors ?? 0}`;
        const id = doc.createElement('small'); id.textContent = `ID: ${String(run.id || '')}`;
        row.append(title, summary, id);
        const checks = Array.isArray(run.checks) ? run.checks : [];
        if (checks.length) {
          const details = doc.createElement('details');
          const toggle = doc.createElement('summary');
          toggle.textContent = `Проверки (${checks.length})`;
          details.append(toggle);
          for (const check of checks) {
            const item = doc.createElement('small');
            const marker = check.status === 'ok' ? '✓' : check.status === 'warning' ? '!' : '×';
            item.textContent = `${marker} ${String(check.label || check.key || 'Проверка')}: ${check.count == null ? '—' : check.count}. ${String(check.detail || '')}`;
            details.append(item);
          }
          row.append(details);
        }
        out.append(row);
      }
      return runs;
    } catch (error) {
      out.textContent = `Не удалось загрузить историю аудитов: ${error?.message || error}`;
      logger?.warn?.('admin.security_audit.history_failed', { message: String(error?.message || error).slice(0, 180) });
      return null;
    }
  };

  win.rimLoadE2EDiagnostics = async () => {
    const out = doc.getElementById('rimE2EDiagnostics');
    if (!out) return;
    await imperialSession.loadRole?.();
    if (!imperialSession.isImperator()) { out.textContent = 'Доступ закрыт.'; return; }
    out.textContent = 'Загрузка событий E2E…';
    try {
      const rows = await e2eDiagnostics?.listRecent?.({ limit: 100 });
      if (!rows) throw new Error('Диагностический сборщик не подключён.');
      const counts = new Map();
      for (const row of rows) { const key = `${row.event}:${row.status}`; counts.set(key, (counts.get(key) || 0) + 1); }
      const summary = [...counts.entries()].sort((a,b) => b[1]-a[1]).map(([key,count]) => `<span class="rim-update-muted">${escapeHtml(key)}: <b>${count}</b></span>`).join(' · ');
      const errors = rows.filter(row => row.status === 'error').length;
      const warnings = rows.filter(row => row.status === 'warning').length;
      const latencies = rows.map(row => Number(row.latency_ms)).filter(value => Number.isFinite(value) && value >= 0);
      const averageLatency = latencies.length ? Math.round(latencies.reduce((sum, value) => sum + value, 0) / latencies.length) : null;
      const healthSummary = `<div class="rim-update-muted">Ошибок: <b>${errors}</b> · предупреждений: <b>${warnings}</b> · средняя измеренная задержка: <b>${averageLatency == null ? '—' : `${averageLatency} ms`}</b></div>`;
      const labRuns = new Map();
      for (const row of rows) {
        const runId = String(row.metadata?.runId || '');
        if (!runId || !['lab_test_started','lab_test_sent','lab_test_received','lab_test_failed'].includes(row.event)) continue;
        const run = labRuns.get(runId) || { runId, scopeType: row.metadata?.scopeType || 'unknown', started: false, sent: false, received: false, failed: false, latest: row.created_at };
        run.started ||= row.event === 'lab_test_started';
        run.sent ||= row.event === 'lab_test_sent';
        run.received ||= row.event === 'lab_test_received';
        run.failed ||= row.event === 'lab_test_failed' || row.status === 'error';
        if (String(row.created_at || '') > String(run.latest || '')) run.latest = row.created_at;
        if (row.metadata?.scopeType) run.scopeType = row.metadata.scopeType;
        labRuns.set(runId, run);
      }
      const scopeLabels = { direct: 'Секретный ЛС', group: 'Приватная группа', private_channel: 'Закрытый канал' };
      const labRunsHtml = [...labRuns.values()].sort((a,b) => String(b.latest).localeCompare(String(a.latest))).slice(0,10).map(run => {
        const state = run.failed ? 'Ошибка' : run.received ? 'Расшифровка подтверждена' : run.sent ? 'Отправлено · ждём получателя' : run.started ? 'Запуск без отправки' : 'Неизвестно';
        return `<div class="rim-admin-user"><div><b>${escapeHtml(state)} · ${escapeHtml(scopeLabels[run.scopeType] || run.scopeType)}</b><small>${escapeHtml(run.latest)} · запуск ${escapeHtml(run.runId.slice(0,8))}</small></div></div>`;
      }).join('');
      const labSummary = `<div style="margin:10px 0"><b>Результаты E2E-испытаний</b>${labRunsHtml || '<div class="empty-state">Сохранённых испытаний пока нет.</div>'}</div>`;
      const details = rows.slice(0, 30).map(row => `<div class="rim-admin-user"><div><b>${escapeHtml(row.event)} · ${escapeHtml(row.status)}</b><small>${escapeHtml(row.created_at)} · user ${escapeHtml(String(row.user_id).slice(0,8))} · device ${escapeHtml(row.device_id)}</small><small>${escapeHtml(row.code || row.metadata?.phase || row.metadata?.verification || '—')} · ${row.latency_ms == null ? '—' : `${escapeHtml(row.latency_ms)} ms`}</small></div></div>`).join('');
      out.innerHTML = `${healthSummary}${labSummary}<div class="rim-update-muted">Последние ${rows.length} событий. Сводка: ${summary || 'событий пока нет'}</div>${details || '<div class="empty-state">Диагностических событий пока нет.</div>'}`;
      return rows;
    } catch (error) { out.textContent = `Не удалось загрузить E2E-диагностику: ${error?.message || error}`; }
  };

  win.rimLoadStats = async () => {
    const out = doc.getElementById('rimStats');
    if (!out) return;
    out.innerHTML = '<div class="loading">Загрузка статистики…</div>';
    const result = await adminCommands.dashboardStats({ days: 14 });
    if (!result.ok) {
      out.innerHTML = `<div class="notice">${escHtml(result.error?.message || result.error || 'ошибка')}</div>`;
      return result;
    }
    const data = result.value.stats || {};
    const items = [
      ['Аккаунты', data.users_total],
      ['Новые за 7 дней', data.users_new_7d],
      ['Новые за 30 дней', data.users_new_30d],
      ['Активны за 24 часа', data.users_active_24h],
      ['Активны за 30 дней · оценка MAU', data.users_active_30d],
      ['С паролем RIM', data.users_with_password],
      ['С секретной фразой', data.users_with_recovery_phrase],
      ['С кодами восстановления', data.users_with_recovery_codes],
      ['Попытки восстановления за 24 ч.', data.recovery_attempts_24h],
      ['Активные сеансы', data.sessions_active],
      ['Сеансы за 24 часа', data.sessions_24h],
      ['Каналы', data.channels_total],
      ['Группы', data.groups_total],
      ['Личные чаты', data.direct_chats_total],
      ['Сообщения', data.messages_total],
      ['Комментарии', data.comments_total],
      ['Опросы', data.polls_total],
      ['Голоса', data.poll_votes_total],
      ['Новые жалобы', data.reports_new],
      ['Рекламные кампании', data.ads_total],
      ['Показы рекламы за 24 ч.', data.ad_impressions_24h],
      ['Переходы за 24 ч.', data.ad_clicks_24h],
      ['События аналитики за 24 ч.', data.events_24h],
      ['Треки в облаке', data.music_tracks_total],
      ['Запуски музыки', data.music_plays_total],
      ['Время музыки', Math.floor(Number(data.music_listened_seconds || 0) / 3600) + ' ч'],
      ['Вход через Telegram', data.auth_providers?.telegram || 0],
      ['Вход через Google', data.auth_providers?.google || 0],
      ['Вход через почту', data.auth_providers?.email || 0],
      ['Оплачено по договорам', Number(data.paid_contracts_total || 0).toLocaleString('ru-RU') + ' ₽']
    ];
    win.__rimAnalyticsRows = result.value.series || [];
    const formatBytes = value => {
      const bytes = Math.max(0, Number(value) || 0);
      if (bytes < 1024) return `${bytes} Б`;
      const units = ['КБ', 'МБ', 'ГБ', 'ТБ'];
      let size = bytes / 1024; let unit = 0;
      while (size >= 1024 && unit < units.length - 1) { size /= 1024; unit += 1; }
      return `${size.toLocaleString('ru-RU', { maximumFractionDigits: 1 })} ${units[unit]}`;
    };
    const usageCard = (label, used, limit) => {
      const safeUsed = Math.max(0, Number(used) || 0);
      const safeLimit = Math.max(1, Number(limit) || 1);
      const percent = Math.min(100, safeUsed / safeLimit * 100);
      const status = percent >= 90 ? 'critical' : percent >= 75 ? 'warning' : 'normal';
      return `<div class="rim-usage-card" data-usage-state="${status}"><div class="rim-usage-head"><b>${label}</b><strong>${formatBytes(safeUsed)} / ${formatBytes(safeLimit)}</strong></div><div class="rim-usage-track"><span style="width:${percent.toFixed(2)}%"></span></div><div class="feature-small">${percent.toLocaleString('ru-RU', { maximumFractionDigits: 1 })}% занято · ${formatBytes(Math.max(0, safeLimit-safeUsed))} свободно</div></div>`;
    };
    const usage = `<section class="rim-admin-usage"><div class="rim-admin-section-title">Ресурсы проекта Supabase</div><div class="rim-usage-grid">${usageCard('База данных', data.database_size_bytes, data.database_quota_bytes)}${usageCard('Файловое хранилище', data.storage_bytes, data.storage_quota_bytes)}</div><div class="feature-small">Объектов Storage: ${escapeHtml(data.storage_objects ?? '—')} · Публичных таблиц: ${escapeHtml(data.public_tables ?? '—')}. Квоты отображаются как справочные значения тарифа Free; фактические биллинговые показатели и трафик сверяйте в панели Supabase.</div></section>`;
    const bucketRows = Array.isArray(data.storage_by_bucket) ? data.storage_by_bucket : [];
    const bucketHtml = bucketRows.length ? `<div class="rim-admin-bucket-list">${bucketRows.map(bucket => `<div><span>${escapeHtml(bucket.bucket_id)}</span><b>${formatBytes(bucket.bytes)} · ${escapeHtml(bucket.objects)} объектов</b></div>`).join('')}</div>` : '';
    const tableRows = Array.isArray(data.database_table_sizes) ? data.database_table_sizes : [];
    const tableHtml = tableRows.length ? `<section class="rim-admin-usage"><div class="rim-admin-section-title">Крупнейшие таблицы базы</div><div class="rim-admin-bucket-list">${tableRows.map(table => `<div><span>${escapeHtml(table.schema)}.${escapeHtml(table.table)}</span><b>${formatBytes(table.bytes)}</b></div>`).join('')}</div></section>` : '';
    const quotaNote = `<div class="feature-small">Оценка MAU — число пользователей с входом за последние 30 дней, а не официальный биллинговый счётчик. Метрики egress, вызовов Edge Functions и Realtime требуют платформенного Usage API; текущий тарифный SQL-доступ их не раскрывает.</div>`;
    out.innerHTML = `<div class="rim-stats-grid">${items.map(([label, value]) =>
      `<div class="rim-stat-item"><div class="feature-small">${escapeHtml(label)}</div><b>${escapeHtml(value ?? '—')}</b></div>`
    ).join('')}</div>${usage}${bucketHtml}${tableHtml}${quotaNote}`;
    return result;
  };

  function renderAdminUserRow(x, { sessionsButton = false } = {}) {
    const id = escHtml(x.user_id);
    const role = x.role || 'user';
    const sessions = sessionsButton
      ? `<button class="action-btn" type="button" data-rim-admin-action="show-sessions" data-user-id="${id}">Сеансы</button>`
      : '';
    const actionLabel = sessionsButton ? 'Роль' : 'Сохранить';
    const providers = Array.isArray(x.providers) && x.providers.length ? x.providers.map(value => escHtml(value)).join(', ') : 'не определён';
    const passwordState = x.has_password ? 'пароль установлен' : 'без пароля';
    const recoveryState = x.recovery_phrase_enabled ? 'фраза настроена' : 'фразы нет';
    const codesState = x.recovery_codes_enabled ? 'коды настроены' : 'кодов нет';
    return `<div class="rim-admin-user"><div><b>${escHtml(x.display_name || x.username || 'Пользователь')}</b><small>@${escHtml(x.username || '—')} · ${escHtml(x.email || 'email скрыт')}</small><small class="rim-admin-user-security">Вход: ${providers} · ${passwordState} · ${recoveryState} · ${codesState}</small></div><div class="rim-admin-user-actions"><select class="field" id="rimRole-${id}"><option value="user" ${role === 'user' ? 'selected' : ''}>Пользователь</option><option value="moderator" ${role === 'moderator' ? 'selected' : ''}>Модератор</option><option value="admin" ${role === 'admin' ? 'selected' : ''}>Администратор</option><option value="superadmin" ${role === 'superadmin' ? 'selected' : ''}>Суперадмин</option></select><button class="action-btn" type="button" data-rim-admin-action="set-role" data-user-id="${id}">${actionLabel}</button>${sessions}</div></div>`;
  }

  win.rimLoadAdminUsers = async () => {
    const out = doc.getElementById('rimAdminUsersList');
    if (!out) return;
    out.textContent = 'Загрузка пользователей…';
    const result = await adminCommands.listUsers({ limit: 150, offset: 0 });
    if (!result.ok) {
      out.textContent = 'Не удалось получить пользователей: ' + (result.error?.message || result.error);
      return result;
    }
    const rows = result.value || [];
    if (!rows.length) {
      out.innerHTML = '<div class="empty-state">Пользователей нет.</div>';
      return result;
    }
    out.innerHTML = rows.map(x => renderAdminUserRow(x)).join('');
    return result;
  };

  win.rimFindAdChannels = async () => {
    const out = doc.getElementById('rimAdChannelResults');
    if (!out) return;
    const q = doc.getElementById('rimAdSearch')?.value || '';
    const result = await adminCommands.findAdChannels(q);
    if (!result.ok) {
      out.innerHTML = `<div class="feature-small">${escHtml(result.error?.message || result.error)}</div>`;
      return result;
    }
    const rows = result.value || [];
    if (!rows.length) {
      out.innerHTML = '<div class="empty-state">Каналы не найдены.</div>';
      return result;
    }
    out.innerHTML = rows.map(c =>
      `<label class="rim-search-result"><input type="radio" name="rimAdChannel" value="${escHtml(c.id)}"><span><b>${escHtml(c.title)}</b><small class="feature-small">${c.username ? '@' + escHtml(c.username) : ''}</small></span></label>`
    ).join('');
    return result;
  };

  win.rimAdminUsersMode = async mode => {
    const out = doc.getElementById('rimAdminUsersList');
    if (mode === 'hidden') {
      if (out) out.innerHTML = '<div class="rim-update-muted">Список скрыт.</div>';
      return;
    }
    if (mode === 'search') return win.rimAdminUsersSearch?.();
    return win.rimLoadAdminUsers?.();
  };

  win.rimAdminUsersSearch = async () => {
    const out = doc.getElementById('rimAdminUsersList');
    if (!out) return;
    const q = doc.getElementById('rimAdminUserSearch')?.value || '';
    out.textContent = 'Поиск…';
    const result = await adminCommands.searchUsers(q);
    if (!result.ok) {
      out.innerHTML = `<div class="notice">${escHtml(result.error?.message || result.error)}</div>`;
      return result;
    }
    const rows = result.value || [];
    if (!rows.length) {
      out.innerHTML = '<div class="empty-state">Пользователи не найдены.</div>';
      return result;
    }
    out.innerHTML = rows.map(x => renderAdminUserRow(x, { sessionsButton: true })).join('');
    return result;
  };

  win.rimAdminShowUserSessions = async userId => {
    const result = await adminCommands.listSessions(userId);
    if (!result.ok) {
      notify?.(String(result.error?.message || result.error));
      return result;
    }
    const when = (v) => {
      try { return v ? new Date(v).toLocaleString('ru-RU') : '—'; } catch { return '—'; }
    };
    const rows = result.value || [];
    const html = `<h2 class="modal-title">Активные сеансы пользователя</h2>${rows.map(s => `
    <div class="rim-group-member"><div><b>${escHtml(s.display_name || s.username || s.email || 'Пользователь')}</b>
    <div class="rim-update-muted">${escHtml(s.user_agent || 'Устройство неизвестно')}</div>
    <div class="rim-update-muted">IP: ${escHtml(s.ip || '—')} · Активность: ${when(s.updated_at)}</div></div>
    <button class="action-btn danger-btn" type="button" data-rim-admin-action="revoke-session" data-session-id="${escHtml(s.session_id)}">Завершить</button></div>`).join('') || '<div class="empty-state">Активных сеансов нет.</div>'}`;
    win.showModal?.(html);
    return result;
  };

  win.rimAdminRevokeSession = async id => {
    const result = report(await adminCommands.revokeSession(id));
    if (result?.ok && !result.value?.cancelled) {
      notify?.('Сеанс завершён.');
      win.closeModal?.();
    }
    return result;
  };



  win.rimAdminLoadRinLimits = async () => {
    const out = doc.getElementById('rimRinLimitsStatus');
    if (out) out.textContent = 'Загрузка лимитов РИН…';
    const { data, error } = await client.functions.invoke('rim-rin', { body: { action: 'admin_get_policy' } });
    if (error || data?.error) {
      if (out) out.textContent = error?.message || data?.error || 'Не удалось загрузить лимиты.';
      return { ok: false, error: error || data?.error };
    }
    const policy = data?.result?.policy || data?.policy;
    if (!policy) { if (out) out.textContent = 'Сервер не вернул настройки лимитов.'; return { ok: false }; }
    const browser = doc.getElementById('rimRinBrowserLimit');
    const server = doc.getElementById('rimRinServerLimit');
    if (browser) browser.value = String(policy.browser_daily_limit);
    if (server) server.value = String(policy.server_daily_limit);
    if (out) out.textContent = 'Лимиты загружены. Последнее изменение: ' + new Date(policy.updated_at).toLocaleString('ru-RU');
    return { ok: true, value: policy };
  };

  win.rimAdminSaveRinLimits = async () => {
    const browser = Number(doc.getElementById('rimRinBrowserLimit')?.value);
    const server = Number(doc.getElementById('rimRinServerLimit')?.value);
    const out = doc.getElementById('rimRinLimitsStatus');
    if (!Number.isInteger(browser) || browser < 1 || browser > 1000 || !Number.isInteger(server) || server < 1 || server > 1000) {
      if (out) out.textContent = 'Укажите целые значения от 1 до 1000.';
      return { ok: false };
    }
    const { data, error } = await client.functions.invoke('rim-rin', {
      body: { action: 'admin_update_policy', browser_daily_limit: browser, server_daily_limit: server }
    });
    if (error || data?.error) {
      if (out) out.textContent = error?.message || data?.error || 'Не удалось сохранить лимиты.';
      return { ok: false, error: error || data?.error };
    }
    const policy = data?.result?.policy || data?.policy;
    if (out) out.textContent = 'Сохранено: браузер — ' + policy.browser_daily_limit + ', сервер — ' + policy.server_daily_limit + ' генераций в сутки.';
    notify?.('Лимиты генераций РИН обновлены.');
    return { ok: true, value: policy };
  };

  win.rimAdmin = async () => {
    await imperialSession.loadRole?.();
    if (!imperialSession.isImperator()) {
      notify?.('Доступ закрыт: требуется роль superadmin.');
      return;
    }
    const open = win.fullPage || ((title, body) => {
      const main = doc.querySelector('.main') || doc.body;
      doc.getElementById('rimFullPage')?.remove();
      const root = doc.createElement('section');
      root.className = 'rim-fullpage';
      root.id = 'rimFullPage';
      root.innerHTML = `<header class="rim-page-head"><button type="button" class="icon-btn" data-rim-admin-action="close-page">‹</button><div class="rim-page-title">${escapeHtml(title)}</div><button type="button" class="icon-btn" data-rim-admin-action="close-page">×</button></header><div class="rim-page-body">${body}</div>`;
      main.appendChild(root);
    });
    open('Императорская панель', `
      <div class="card">
        <h3>Финансовое управление</h3>
        <p class="feature-small">Эмиссия внутренних валют, реквизиты пополнения и проверка финансовых заявок. Доступ к операциям дополнительно проверяется сервером.</p>
        <button class="primary-btn" style="width:100%;margin-top:8px" type="button" data-rim-admin-action="finance-open">Открыть финансовое управление</button>
      </div>
      <div class="card">
        <h3>Управление рекламой</h3>
        <p class="feature-small">Кампании, баннеры, ссылки и оплата (вручную).</p>
        <label class="field-label"><input type="checkbox" id="rimAdsEnabled" data-rim-admin-change="ads-enabled"> Реклама включена глобально</label>
        <div id="rimAdsGlobalStatus" class="feature-small" style="margin-top:8px"></div>
        <input id="rimAdSearch" class="field" placeholder="Найти канал по @username или названию" data-rim-admin-input="ad-channel-search" style="margin-top:10px">
        <div id="rimAdChannelResults" class="ils-list"></div>
        <label class="field-label">Изображение рекламы</label>
        <input id="rimAdImage" class="field" type="file" accept="image/*">
        <label class="field-label">Ссылка перехода</label>
        <input id="rimAdUrl" class="field" type="url" placeholder="https://...">
        <label class="field-label">Сумма договора (₽)</label>
        <input id="rimAdAmount" class="field" type="number" min="0" step="0.01" value="0">
        <label class="field-label">Оплата</label>
        <select id="rimAdPayment" class="field">
          <option value="unpaid">Не оплачено</option>
          <option value="pending">Ожидается</option>
          <option value="paid">Оплачено</option>
          <option value="refunded">Возврат</option>
        </select>
        <button class="primary-btn" style="width:100%;margin-top:8px" type="button" data-rim-admin-action="save-ad">Сохранить рекламу</button>
      </div>
      <div class="card" id="rimAdminNotificationCenter" style="margin-top:12px">
        <h3>Центр уведомлений РИМа</h3>
        <p class="feature-small">Создавайте персональные уведомления при входе пользователя. Повторные показы учитываются отдельно для каждого аккаунта. Кампании можно приостанавливать и возобновлять.</p>
        <label class="field-label">Заголовок</label>
        <input id="rimCampaignTitle" class="field" maxlength="120" placeholder="Например: Праздничное оформление уже доступно">
        <label class="field-label">Текст</label>
        <textarea id="rimCampaignBody" class="field" rows="4" maxlength="4000" placeholder="Текст уведомления"></textarea>
        <label class="field-label">Изображение</label>
        <input id="rimCampaignImage" class="field" type="file" accept="image/jpeg,image/png,image/webp,image/gif">
        <label class="field-label">Или URL изображения</label>
        <input id="rimCampaignImageUrl" class="field" type="url" placeholder="https://...">
        <div class="rim-page-grid">
          <label class="field-label">Дизайн<select id="rimCampaignDesign" class="field"><option value="winter">Зимняя сказка</option><option value="aurora">Северное сияние</option><option value="imperial">Имперский</option><option value="minimal">Минималистичный</option></select></label>
          <label class="field-label">Доставка<select id="rimCampaignMode" class="field"><option value="popup">Всплывающее окно</option><option value="message">Уведомление в приложении</option><option value="both">Оба способа</option></select></label>
          <label class="field-label">Начало (не раньше)<input id="rimCampaignStartsAt" class="field" type="datetime-local"></label>
          <label class="field-label">Интервал повтора, минут<input id="rimCampaignInterval" class="field" type="number" min="0" max="525600" value="0"></label>
          <label class="field-label">Количество показов на пользователя<input id="rimCampaignCount" class="field" type="number" min="1" max="100" value="1"></label>
        </div>
        <label class="field-label"><input id="rimCampaignActive" type="checkbox" checked> Кампания активна</label>
        <button class="primary-btn" style="width:100%;margin-top:8px" type="button" data-rim-admin-action="notification-create">Создать кампанию</button>
        <button class="action-btn" style="width:100%;margin-top:8px" type="button" data-rim-admin-action="notification-refresh">Обновить кампании</button>
        <div id="rimNotificationCampaignList" style="margin-top:12px">Нажмите «Обновить кампании».</div>
      </div>
      <div class="card" style="margin-top:12px">
        <h3>Статистика РИМа</h3>
        <button class="action-btn" type="button" data-rim-admin-action="load-stats">Обновить статистику</button>
        <div id="rimStats" style="margin-top:8px">Нажмите «Обновить статистику».</div>
      </div>
      <div class="card" style="margin-top:12px">
        <h3>Системная лаборатория · автоматическая диагностика</h3>
        <p class="feature-small">Read-only проверка доступности основных таблиц и целостности системного бота. Не выполняет эксплуатацию уязвимостей и не заменяет аудит безопасности. Каждый запуск сохраняется в журнале диагностики.</p>
        <button class="action-btn" type="button" data-rim-admin-action="run-system-diagnostics">Запустить диагностику</button>
        <button class="action-btn" type="button" data-rim-admin-action="load-system-diagnostics">История запусков</button>
        <div id="rimSystemDiagnostics" style="margin-top:8px">Запусков пока нет или журнал ещё не загружен.</div>
        <div id="rimSystemDiagnosticsHistory" style="margin-top:8px">История ещё не загружена.</div>
      </div>
      <div class="card" style="margin-top:12px">
        <h3>Лаборатория безопасности · read-only аудит</h3>
        <p class="feature-small">Проверяет каталоги PostgreSQL, права API, SECURITY DEFINER, search_path, RLS и права последовательностей. Не запускает эксплуатацию уязвимостей, не изменяет данные и не читает содержимое переписок. Каждый отчёт сохраняется отдельно.</p>
        <button class="action-btn" type="button" data-rim-admin-action="run-security-audit">Запустить аудит безопасности</button>
        <button class="action-btn" type="button" data-rim-admin-action="load-security-audit">История аудитов</button>
        <div id="rimSecurityAudit" style="margin-top:8px">Аудит ещё не запускался.</div>
        <div id="rimSecurityAuditHistory" style="margin-top:8px">История ещё не загружена.</div>
      </div>
      <div class="card" style="margin-top:12px">
        <h3>Лаборатория E2E · автоматическая диагностика</h3>
        <p class="feature-small">События Signal SDK, Relay, шифрования и расшифровки. Содержимое сообщений, ключи и ciphertext сюда не записываются.</p>
        <button class="action-btn" type="button" data-rim-admin-action="load-e2e">Обновить диагностику</button>
        <div id="rimE2EDiagnostics" style="margin-top:8px">Загрузка…</div>
      </div>
      <div class="card" style="margin-top:12px">
        <h3>Пользователи</h3>
        <input id="rimAdminUserSearch" class="field" placeholder="Поиск по username / имени / email">
        <div style="display:flex;gap:8px;margin:8px 0;flex-wrap:wrap">
          <button class="action-btn" type="button" data-rim-admin-action="users-search">Найти</button>
          <button class="action-btn" type="button" data-rim-admin-action="users-load">Показать всех</button>
          <button class="action-btn" type="button" data-rim-admin-action="users-hide">Свернуть</button>
        </div>
        <div id="rimAdminUsersList" class="ils-list"><div class="rim-update-muted">Введите запрос или покажите всех.</div></div>
      </div>
    `);
    void win.rimLoadE2EDiagnostics?.();
    void win.rimLoadSecurityAuditHistory?.();
    void win.rimLoadNotificationCampaigns?.();
  };

  lifecycle?.add?.(() => { win.__RIM_ADMIN_COMMANDS_OWNED = false; });
  logger?.info?.('composition.adminSurface.bound', {});
  return { imperialSession, adminCommands };
}
