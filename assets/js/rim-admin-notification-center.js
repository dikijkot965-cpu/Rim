(() => {
  'use strict';
  if (window.__RIM_ADMIN_NOTIFICATION_CENTER__) return;
  window.__RIM_ADMIN_NOTIFICATION_CENTER__ = true;

  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  })[ch]);
  const context = () => window.__RIM_LEGACY_CONTEXT || null;
  const db = () => context()?.db || window.db || null;
  const user = () => context()?.getUser?.() || window.currentUser || null;
  const toast = message => {
    const node = document.createElement('div');
    node.className = 'rim-holiday-toast';
    node.setAttribute('role','status');
    node.textContent = String(message);
    document.body.append(node);
    window.setTimeout(() => node.remove(), 6500);
  };
  const safeImage = value => {
    try { const url = new URL(String(value || '')); return url.protocol === 'https:' ? url.href : ''; }
    catch { return ''; }
  };

  function showCampaign(campaign) {
    const mode = campaign.delivery_mode || 'popup';
    const image = safeImage(campaign.image_url);
    const title = esc(campaign.title);
    const body = esc(campaign.body).replace(/\n/g,'<br>');
    if (mode === 'message') {
      toast((campaign.title || 'Уведомление') + ' — ' + (campaign.body || ''));
      return;
    }
    const html = `<section class="rim-holiday-announcement rim-holiday-announcement--${esc(campaign.design || 'winter')}">
      <div class="rim-holiday-announcement-snow" aria-hidden="true">❄ ✦ ❄ ✧ ❄</div>
      <div class="rim-holiday-announcement-kicker">RIM · WINTER FESTIVAL</div>
      ${image ? `<img class="rim-holiday-announcement-image" src="${esc(image)}" alt="" loading="lazy">` : '<div class="rim-holiday-announcement-art" aria-hidden="true">🎄 ✨ 🎁</div>'}
      <h2>${title}</h2><p>${body}</p>
      <div class="rim-holiday-announcement-signoff">С теплом и праздничным настроением · РИМ</div>
      <div class="modal-actions"><button class="primary-btn" type="button" data-rim-enable-new-year>Включить новогоднюю тему 🎄</button><button class="action-btn" type="button" data-rim-dismiss-announcement>Позже</button></div>
    </section>`;
    if (typeof window.showModal === 'function') {
      window.showModal(html);
      const enable = document.querySelector('[data-rim-enable-new-year]');
      const dismiss = document.querySelector('[data-rim-dismiss-announcement]');
      if (enable) {
        if (document.body?.dataset?.theme === 'new-year') {
          enable.textContent = 'Новогодняя тема уже включена ✓';
          enable.disabled = true;
        }
        enable.addEventListener('click', async () => {
          enable.disabled = true;
          try {
            const result = await window.changeTheme?.('new-year');
            if (result?.ok) {
              window.closeModal?.();
              toast('Новогодняя тема включена. С праздником! 🎄');
            } else {
              enable.disabled = false;
              toast(result?.error?.message || 'Не удалось переключить оформление. Попробуйте через настройки.');
            }
          } catch (error) {
            enable.disabled = false;
            toast(error?.message || 'Не удалось переключить оформление.');
          }
        }, { once: true });
      }
      dismiss?.addEventListener('click', () => window.closeModal?.(), { once: true });
    } else toast((campaign.title || '') + ' ' + (campaign.body || ''));
    if (mode === 'both') window.setTimeout(() => toast((campaign.title || '') + ' — ' + (campaign.body || '')), 800);
  }

  const claimed = new Set();
  const inFlight = new Set();
  async function claimForCurrentUser() {
    const current = user();
    const client = db();
    if (!current?.id || !client?.rpc) return;
    const id = String(current.id);
    if (claimed.has(id) || inFlight.has(id)) return;
    const app = document.getElementById('app');
    if (!app || app.classList.contains('hidden')) return;
    inFlight.add(id);
    try {
      const { data, error } = await client.rpc('rim_claim_login_notification_campaigns');
      if (error) throw error;
      claimed.add(id);
      for (const campaign of Array.isArray(data) ? data : []) showCampaign(campaign);
    } catch (error) {
      console.warn('[RIM] Login notification claim failed:', error?.message || error);
    } finally {
      inFlight.delete(id);
    }
  }

  function campaignCard() {
    return `<div class="card rim-admin-notification-center" id="rimAdminNotificationCenter">
      <h3>🎄 Центр уведомлений</h3>
      <p class="feature-small">Уведомления доставляются при входе пользователя не раньше выбранного времени. Интервал и число показов учитываются отдельно для каждого аккаунта; кампании можно приостанавливать и возобновлять.</p>
      <label class="field-label">Заголовок</label><input class="field" maxlength="120" data-rim-campaign="title" placeholder="Заголовок уведомления">
      <label class="field-label">Текст</label><textarea class="field" rows="4" maxlength="4000" data-rim-campaign="body" placeholder="Текст уведомления"></textarea>
      <label class="field-label">Фотография</label><input class="field" type="file" accept="image/jpeg,image/png,image/webp,image/gif" data-rim-campaign="image">
      <div class="rim-page-grid">
        <label class="field-label">Дизайн<select class="field" data-rim-campaign="design"><option value="winter">Зимняя сказка</option><option value="aurora">Северное сияние</option><option value="imperial">Имперский</option><option value="minimal">Минималистичный</option></select></label>
        <label class="field-label">Формат<select class="field" data-rim-campaign="mode"><option value="popup">Всплывающее окно</option><option value="message">Уведомление в приложении</option><option value="both">Оба формата</option></select></label>
        <label class="field-label">Начало (не раньше)<input class="field" type="datetime-local" data-rim-campaign="starts"></label>
        <label class="field-label">Интервал повтора, минут<input class="field" type="number" min="0" max="525600" value="0" data-rim-campaign="interval"></label>
        <label class="field-label">Сколько раз на пользователя<input class="field" type="number" min="1" max="100" value="1" data-rim-campaign="count"></label>
      </div>
      <label class="field-label"><input type="checkbox" checked data-rim-campaign="active"> Включить сразу</label>
      <button class="primary-btn" type="button" data-rim-campaign-action="create">Создать уведомление</button>
      <button class="action-btn" type="button" data-rim-campaign-action="refresh">Обновить список</button>
      <div class="feature-small" data-rim-campaign-status role="status"></div>
      <div class="rim-admin-notification-list" data-rim-campaign-list>Загрузка кампаний…</div>
    </div>`;
  }

  async function loadCampaigns(root) {
    const client = db();
    const list = root?.querySelector('[data-rim-campaign-list]');
    if (!client || !list) return;
    list.textContent = 'Загрузка кампаний…';
    const { data, error } = await client.from('rim_admin_notification_campaigns')
      .select('id,title,design,delivery_mode,starts_at,repeat_interval_minutes,max_deliveries,is_active')
      .order('created_at',{ascending:false}).limit(100);
    if (error) { list.textContent = error.message || 'Не удалось загрузить кампании.'; return; }
    list.innerHTML = (data || []).map(row => `<div class="rim-admin-notification-row">
      <div><b>${esc(row.title)}</b><small>${row.is_active ? 'Активна' : 'Приостановлена'} · ${esc(row.delivery_mode)} · ${esc(new Date(row.starts_at).toLocaleString('ru-RU'))}</small>
      <small>Повтор: ${Number(row.repeat_interval_minutes)} мин. · показов: ${Number(row.max_deliveries)}</small></div>
      <button class="action-btn" type="button" data-rim-campaign-action="toggle" data-id="${esc(row.id)}" data-active="${row.is_active ? 'true':'false'}">${row.is_active ? 'Пауза':'Включить'}</button>
    </div>`).join('') || '<div class="empty-state">Кампаний пока нет.</div>';
  }

  async function createCampaign(root) {
    const client = db(); const current = user();
    const get = name => root.querySelector('[data-rim-campaign="' + name + '"]');
    const title = get('title')?.value?.trim() || '';
    const body = get('body')?.value?.trim() || '';
    const status = root.querySelector('[data-rim-campaign-status]');
    if (!title || !body) { status.textContent = 'Заполните заголовок и текст.'; return; }
    const interval = Number(get('interval')?.value || 0);
    const count = Number(get('count')?.value || 1);
    if (!Number.isInteger(interval) || interval < 0 || interval > 525600 || !Number.isInteger(count) || count < 1 || count > 100) {
      status.textContent = 'Проверьте интервал и количество показов.'; return;
    }
    status.textContent = 'Сохраняем кампанию…';
    let imageUrl = null;
    const file = get('image')?.files?.[0];
    if (file) {
      if (!['image/jpeg','image/png','image/webp','image/gif'].includes(file.type) || file.size > 5*1024*1024) {
        status.textContent = 'Изображение должно быть JPG, PNG, WEBP или GIF до 5 МБ.'; return;
      }
      const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g,'') || 'jpg';
      const path = String(current?.id || 'admin') + '/notifications/' + crypto.randomUUID() + '.' + ext;
      const upload = await client.storage.from('rim-advertising').upload(path,file,{contentType:file.type,upsert:false});
      if (upload.error) { status.textContent = upload.error.message; return; }
      imageUrl = client.storage.from('rim-advertising').getPublicUrl(path).data?.publicUrl || null;
    }
    const starts = get('starts')?.value;
    const startsAt = starts ? new Date(starts) : new Date();
    if (Number.isNaN(startsAt.getTime())) { status.textContent = 'Некорректная дата.'; return; }
    const { error } = await client.from('rim_admin_notification_campaigns').insert({
      title,body,image_url:imageUrl,design:get('design')?.value || 'winter',
      delivery_mode:get('mode')?.value || 'popup',starts_at:startsAt.toISOString(),
      repeat_interval_minutes:interval,max_deliveries:count,
      is_active:!!get('active')?.checked,created_by:current?.id
    });
    if (error) { status.textContent = error.message || 'Не удалось сохранить.'; return; }
    status.textContent = 'Кампания сохранена.';
    get('title').value='';get('body').value='';if(get('image'))get('image').value='';
    await loadCampaigns(root);
  }

  document.addEventListener('click', async event => {
    const button = event.target?.closest?.('[data-rim-campaign-action]');
    if (!button) return;
    const root = button.closest('#rimAdminNotificationCenter');
    if (!root) return;
    if (button.dataset.rimCampaignAction === 'create') {
      button.disabled = true;
      try { await createCampaign(root); } catch (error) { const status=root.querySelector('[data-rim-campaign-status]');if(status)status.textContent=error?.message||String(error); }
      finally { button.disabled = false; }
    } else if (button.dataset.rimCampaignAction === 'refresh') await loadCampaigns(root);
    else if (button.dataset.rimCampaignAction === 'toggle') {
      const active = button.dataset.active !== 'true';
      button.disabled = true;
      const { error } = await db().from('rim_admin_notification_campaigns')
        .update({is_active:active,updated_at:new Date().toISOString()}).eq('id',button.dataset.id);
      if (error) root.querySelector('[data-rim-campaign-status]').textContent = error.message;
      else await loadCampaigns(root);
      button.disabled = false;
    }
  });

  const observer = new MutationObserver(() => {
    const page = document.getElementById('rimFullPage');
    if (page && !page.querySelector('#rimAdminNotificationCenter') && window.isImperator?.()) {
      const body = page.querySelector('.rim-page-body');
      if (body) {
        body.insertAdjacentHTML('afterbegin', campaignCard());
        void loadCampaigns(body.querySelector('#rimAdminNotificationCenter'));
      }
    }
    void claimForCurrentUser();
  });
  const start = () => {
    if (!document.body) return;
    observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['class']});
    void claimForCurrentUser();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',start,{once:true});
  else start();
})();
