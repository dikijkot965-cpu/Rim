(() => {
  'use strict';
  if (window.__RIM_NEW_YEAR_REACTIONS__) return;
  window.__RIM_NEW_YEAR_REACTIONS__ = true;

  const HOLIDAY = [
    ['🎄','ёлка'],['🎁','подарок'],['🔴','красный шар'],['🟡','золотой шар'],['🟢','зелёный шар'],
    ['🦌','олень'],['⛄','снеговик'],['❄️','снежинка'],['☃️','снег'],['🌲','хвойная ель'],
    ['🎅','санта'],['🤶','миссис клаус'],['🧑‍🎄','новогодний персонаж'],['🛷','сани'],
    ['🔔','колокольчик'],['🕯️','свеча'],['🧦','рождественский носок'],['🎀','бант'],
    ['🍬','конфета'],['🍭','леденец'],['🍪','печенье'],['☕','горячий напиток'],
    ['🍫','шоколад'],['🥂','праздничный тост'],['🎉','конфетти'],['🎊','праздник'],
    ['🎆','фейерверк'],['✨','искры'],['🌟','звезда'],['🪅','пиньята'],['🧣','шарф'],
    ['🧤','варежки'],['🧶','вязаная шапка'],['🧸','плюшевый мишка'],['🏠','зимний домик'],
    ['🌌','северное сияние'],['🧊','лёд'],['🎇','бенгальский огонь']
  ];

  const escapeHtml = value => String(value).replace(/[&<>"']/g, ch => ({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  })[ch]);

  function enhancePicker(sheet) {
    const nav = sheet.querySelector('[data-rim-emoji-picker] .rim-emoji-categories');
    const grid = sheet.querySelector('[data-rim-emoji-picker] [data-rim-emoji-grid]');
    if (!nav || !grid || nav.querySelector('[data-rim-emoji-filter="new-year"]')) return;
    const category = document.createElement('button');
    category.type = 'button';
    category.className = 'rim-emoji-category rim-holiday-category';
    category.dataset.rimEmojiFilter = 'new-year';
    category.setAttribute('aria-pressed','false');
    category.textContent = '🎄 Новый год';
    nav.append(category);
    const fragment = document.createDocumentFragment();
    for (const [emoji,label] of HOLIDAY) {
      if ([...grid.querySelectorAll('[data-emoji]')].some(item => item.dataset.emoji === emoji)) continue;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'rim-emoji-choice rim-holiday-reaction';
      button.dataset.rimEmojiChoice = '1';
      button.dataset.rimMsgAction = 'react';
      button.dataset.messageId = sheet.querySelector('[data-rim-msg-action="react"]')?.dataset.messageId || '';
      button.dataset.emoji = emoji;
      button.dataset.emojiCategory = 'new-year';
      button.dataset.emojiSearch = label;
      button.title = label;
      button.setAttribute('aria-label', label);
      button.textContent = emoji;
      fragment.append(button);
    }
    grid.append(fragment);
  }

  function showFailure(sheet, message) {
    if (!sheet) { toast(message || 'Не удалось поставить реакцию. Проверьте соединение и повторите попытку.'); return; }
    let feedback = sheet.querySelector('[data-rim-reaction-status]');
    if (!feedback) {
      feedback = document.createElement('div');
      feedback.dataset.rimReactionStatus = '1';
      feedback.className = 'rim-reaction-feedback';
      feedback.setAttribute('role','alert');
      sheet.querySelector('.rim-msg-sheet-panel')?.prepend(feedback);
    }
    if (feedback) feedback.textContent = String(message || 'Не удалось поставить реакцию. Проверьте соединение и повторите попытку.');
  }

  document.addEventListener('click', async event => {
    const button = event.target?.closest?.('[data-rim-msg-action="react"], [data-rim-reaction]');
    if (!button || button.disabled) return;
    const sheet = button.closest('#rimMsgSheet');
    const messageId = button.dataset.messageId || '';
    const emoji = button.dataset.emoji || '';
    if (!messageId || !emoji || typeof window.reactToMessage !== 'function') return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    const controls = sheet ? [...sheet.querySelectorAll('[data-rim-msg-action="react"]')] : [button];
    controls.forEach(control => { control.disabled = true; control.setAttribute('aria-busy','true'); });
    try {
      const result = await window.reactToMessage(messageId, emoji);
      if (result?.ok) {
        if (sheet) sheet.remove();
      } else {
        controls.forEach(control => { control.disabled = false; control.removeAttribute('aria-busy'); });
        showFailure(sheet, result?.error?.message || result?.error);
      }
    } catch (error) {
      controls.forEach(control => { control.disabled = false; control.removeAttribute('aria-busy'); });
      showFailure(sheet, error?.message);
    }
  }, true);

  const observer = new MutationObserver(records => {
    for (const record of records) for (const node of record.addedNodes) {
      if (node.nodeType !== 1) continue;
      if (node.id === 'rimMsgSheet') enhancePicker(node);
      node.querySelectorAll?.('#rimMsgSheet').forEach(enhancePicker);
    }
  });
  const start = () => {
    if (!document.body) return;
    observer.observe(document.body, { childList:true, subtree:true });
    const existing = document.getElementById('rimMsgSheet');
    if (existing) enhancePicker(existing);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, {once:true});
  else start();
})();
