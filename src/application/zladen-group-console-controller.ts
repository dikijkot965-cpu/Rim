import { escapeHtml } from '../core/html.ts';

export type ZladenTriggerMatchType = 'contains' | 'starts_with' | 'equals';
export type ZladenTriggerActionType = 'reply' | 'grant';
export interface ZladenTriggerCommandInput { readonly name: string; readonly matchType: ZladenTriggerMatchType; readonly matchValue: string; readonly actionType: ZladenTriggerActionType; readonly actionValue: string; }
export interface ZladenJoinTriggerCommandInput { readonly name: string; readonly text: string; }
export interface ZladenConsoleUser { readonly id?: string | number | null; }
export interface ZladenConsoleGroup { readonly id?: string | number; readonly type?: string; readonly title?: string | null; readonly created_by?: string | number | null; readonly e2e_mode?: string | null; readonly is_secret?: boolean; readonly [key: string]: any; }
export interface ZladenConsoleWindow { showModal?(html: string): void; closeModal?(): void; rimGroupAddZladen?(conversationId: string | number): Promise<{ readonly ok?: boolean } | null | undefined>; openConversation?(conversationId: string | number): Promise<unknown> | unknown; loadMessages?(): Promise<unknown> | unknown; }
export interface ZladenConsoleQueryResult<T = Record<string, any>> { readonly data: T | null; readonly error: { readonly message?: string } | null; }
export interface ZladenConsoleQueryBuilder {
  select(columns: string): ZladenConsoleQueryBuilder;
  eq(column: string, value: unknown): ZladenConsoleQueryBuilder;
  maybeSingle(): Promise<ZladenConsoleQueryResult>;
  insert(values: Record<string, unknown>): ZladenConsoleQueryBuilder;
}
export interface ZladenConsoleClient {
  from(table: string): ZladenConsoleQueryBuilder;
  rpc(name: string, args: Record<string, unknown>): Promise<ZladenConsoleQueryResult<ConsoleAnalytics>>;
}
export interface ZladenConsoleOptions { readonly client?: ZladenConsoleClient; readonly getUser?: () => ZladenConsoleUser | null | undefined; readonly zladenService?: { getPublicProfile?: () => Promise<{ readonly ok?: boolean; readonly value?: { readonly username?: string | null } | null }> } | null; readonly notify?: (message: string) => void; readonly documentRef?: Pick<Document, 'querySelector'>; readonly windowRef?: ZladenConsoleWindow; readonly logger?: { warn?: (event: string, details?: Record<string, unknown>) => void } | null; }
type ConsoleForm = HTMLFormElement & { dataset: DOMStringMap & { zcf?: string; submitting?: string } };
type ConsoleAnalytics = Record<string, any>;
function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string') return error.message;
  return String(error);
}

const QUICK_COMMANDS = [
  ['Меню', 'меню', 'Команды, доступные в этой группе.'],
  ['Помощь', 'помощь', 'Краткая справка по Злыде.'],
  ['Статистика', 'статистика', 'Сводка по участникам и модерации.'],
  ['Правила', 'правила', 'Показывает правила группы.'],
  ['Администраторы', 'админы', 'Владелец и администраторы группы.'],
  ['Предупреждения', 'предупреждения', 'Активные предупреждения.'],
  ['Команды', 'команды', 'Список доступных команд.'],
  ['Баланс', 'баланс', 'Ваши внутренние игровые жетоны.'],
  ['Проверка связи', 'пинг', 'Проверяет, отвечает ли Злыдя.'],
  ['Информация', 'инфо', 'Название группы и число участников.']
];

const COMMAND_DESCRIPTIONS = Object.fromEntries(QUICK_COMMANDS.map(([label, command, description]) => [command, description]));

const field = (value: unknown, max: number, label: string): string => {
  const text = String(value ?? '').trim();
  if (!text || text.length > max || /[\r\n|]/.test(text)) {
    throw new Error(label + ': заполните поле (до ' + max + ' символов), без переносов строк и символа |.');
  }
  return text;
};

/** Russian words are first-class commands; slash-prefixed legacy commands remain accepted. */
const RUSSIAN_COMMAND_ROOTS = new Set([
  ...QUICK_COMMANDS.map(([, command]) => command),
  'бан', 'разбан', 'мут', 'размут', 'кик', 'варн', 'предупреждение',
  'снятьпредупреждения', 'профиль', 'анкета', 'кто', 'описание', 'тег',
  'приватность', 'репутация', 'награды', 'выдатьнаграду', 'инфо', 'информация',
  'ид', 'айди', 'фильтр', 'клан', 'триггер', 'триггеры', 'антиспам',
  'ранг', 'должность', 'жалоба', 'жалобы', 'опрос', 'голос', 'результаты',
  'закрытьопрос', 'ежедневно', 'ежедневная', 'магазин', 'купить', 'инвентарь',
  'рынок', 'продать', 'купитьлот', 'отменитьлот', 'викторина', 'ответ', 'топ',
  'перевод', 'начислить', 'заметка', 'заметки', 'закладка', 'закладки',
  'убратьзакладку', 'псевдоним', 'псевдонимы',
  'команда', 'удалитькоманду', 'правакоманд', 'кубик', 'брось', 'рандом', 'выбери',
  'даилинет', 'процент', 'пара', 'паравсем', 'игры', 'игрыстатистика',
  'игрытоп', 'сказать', 'дайпять', 'пять', 'рукопожатие', 'поздравь',
  'похвали', 'извинись', 'обними', 'погладь', 'чай', 'приветствие',
  'установитьправила', 'помоги', 'злыдя', 'возможности', 'администраторы',
  'предупреди', 'мой', 'моя', 'фильтры', 'кланы', 'напоминание', 'напомни'
]);

export function isZladenCommandText(value: unknown): boolean {
  const text = String(value ?? '').trim();
  if (!text || text.length > 1000 || /[\\\r\n\u0000-\u001F]/.test(text)) return false;
  if (/^[/!.][^\s]+(?:\s|$)/i.test(text)) return true;
  const root = text.split(/\s+/, 1)[0].toLowerCase();
  return RUSSIAN_COMMAND_ROOTS.has(root);
}

export function buildZladenTriggerCommand({ name, matchType, matchValue, actionType, actionValue }: ZladenTriggerCommandInput): string {
  const triggerName = field(name, 80, 'Название триггера');
  const value = field(matchValue, 160, 'Фраза-триггер');
  if (value.length < 2) throw new Error('Фраза-триггер должна содержать минимум два символа.');
  if (!['contains', 'starts_with', 'equals'].includes(matchType)) throw new Error('Неизвестный тип совпадения.');
  let action;
  if (actionType === 'reply') action = 'reply:' + field(actionValue, 1000, 'Ответ триггера');
  else if (actionType === 'grant') {
    const rawPoints = String(actionValue ?? '').trim();
    const points = Number(rawPoints);
    if (!/^\d+$/.test(rawPoints) || !Number.isInteger(points) || points < 1 || points > 1000) {
      throw new Error('Награда должна быть от 1 до 1000 жетонов.');
    }
    action = 'grant:' + points;
  } else throw new Error('Неизвестное действие триггера.');
  return 'триггер добавить ' + triggerName + ' | ' + matchType + ':' + value + ' | ' + action;
}

export function buildZladenJoinTriggerCommand({ name, text }: ZladenJoinTriggerCommandInput): string {
  return 'триггер приветствие ' + field(name, 80, 'Название триггера') + ' | reply:' + field(text, 1000, 'Приветствие');
}

export class ZladenGroupConsoleController {
  private readonly client: ZladenConsoleClient;
  private readonly getUser: ZladenConsoleOptions['getUser'];
  private readonly zladenService: ZladenConsoleOptions['zladenService'];
  private readonly notify: NonNullable<ZladenConsoleOptions['notify']>;
  private readonly document: ZladenConsoleOptions['documentRef'];
  private readonly window: ZladenConsoleWindow | undefined;
  private readonly logger: ZladenConsoleOptions['logger'];
  group: ZladenConsoleGroup | null = null;
  root: HTMLElement | null = null;
  connecting = false;
  generation = 0;
  readonly onClick: (event: Event) => void;
  readonly onSubmit: (event: Event) => void;

  constructor({ client, getUser, zladenService = null, notify = () => {}, documentRef = globalThis.document, windowRef = globalThis.window as unknown as ZladenConsoleWindow, logger = null }: ZladenConsoleOptions = {}) {
    this.client = client as ZladenConsoleClient;
    this.getUser = getUser;
    this.zladenService = zladenService;
    this.notify = notify;
    this.document = documentRef;
    this.window = windowRef;
    this.logger = logger;
    this.onClick = event => {
      void this.#click(event).catch(error => {
        this.logger?.warn?.('zladen.console.click_failed', { message: errorMessage(error) });
        this.#say('Не удалось выполнить действие Злыди. Попробуйте ещё раз.');
      });
    };
    this.onSubmit = event => {
      void this.#submit(event).catch(error => {
        this.logger?.warn?.('zladen.console.submit_failed', { message: errorMessage(error) });
        this.#say('Не удалось сохранить команду Злыди. Проверьте соединение и повторите попытку.');
      });
    };
  }

  async open(conversationId: string | number): Promise<boolean> {
    this.dispose();
    const generation = this.generation;
    const user = this.getUser?.();
    if (!user?.id) return this.#say('Для управления Злыдей войдите в РИМ.');

    const result = await this.client.from('conversations')
      .select('id,type,title,created_by,e2e_mode,is_secret')
      .eq('id', conversationId)
      .maybeSingle();
    if (generation !== this.generation) return false;
    const group = result.data;
    if (result.error || !group || group.type !== 'group') return this.#say('Группа не найдена.');
    if (['required', 'pending'].includes(group.e2e_mode) || group.is_secret === true) {
      return this.#say('Злыдя отключён в защищённых беседах E2E. Добавление и команды недоступны.');
    }

    const member = await this.client.from('conversation_members')
      .select('role')
      .eq('conversation_id', conversationId)
      .eq('user_id', user.id)
      .maybeSingle();
    if (generation !== this.generation) return false;
    if (member.error || (!member.data && String(group.created_by) !== String(user.id))) {
      return this.#say('Вы не состоите в этой группе.');
    }
    if (String(group.created_by) !== String(user.id) && !['owner', 'admin'].includes(member.data?.role)) {
      return this.#say('Подключать бота и управлять им могут владелец и администраторы группы.');
    }

    this.group = group;
    const botJoined = await this.#isBotMember(conversationId);
    if (generation !== this.generation) return false;
    this.window?.showModal?.(this.#html(group, botJoined));
    this.root = this.document?.querySelector?.('[data-rim-zladen-console]') as HTMLElement | null;
    this.root?.addEventListener?.('click', this.onClick);
    this.root?.addEventListener?.('submit', this.onSubmit);
    void this.#refreshAnalytics(conversationId, generation);
    return true;
  }

  async #isBotMember(conversationId: string | number): Promise<boolean> {
    try {
      const profile = await this.zladenService?.getPublicProfile?.();
      const username = profile?.value?.username;
      if (!profile?.ok || !username) return false;
      const bot = await this.client.from('profiles').select('id').eq('username', username).maybeSingle();
      if (bot.error || !bot.data?.id) return false;
      const membership = await this.client.from('conversation_members')
        .select('user_id')
        .eq('conversation_id', conversationId)
        .eq('user_id', bot.data.id)
        .maybeSingle();
      return !!membership.data;
    } catch (error) {
      this.logger?.warn?.('zladen.console.bot_check_failed', { message: errorMessage(error) });
      return false;
    }
  }

  #html(group: ZladenConsoleGroup, botJoined: boolean): string {
    const title = escapeHtml(group.title || 'Группа');
    const status = botJoined
      ? '<div class="rim-zc-status is-ready"><span class="rim-zc-status-dot"></span><div><b>Злыдя подключён</b><small>Команды и права проверяются сервером.</small></div></div>'
      : '<div class="rim-zc-status is-pending"><span class="rim-zc-status-dot"></span><div><b>Злыдя пока не в группе</b><small>Подключение займёт один шаг. Права модератора автоматически не выдаются.</small></div></div>';
    const connect = botJoined ? '' : '<section class="rim-zc-onboarding"><div class="rim-zc-step"><span>1</span><div><b>Добавьте Злыдю</b><small>Системный бот появится в списке участников группы.</small></div></div><div class="rim-zc-step"><span>2</span><div><b>Проверьте приветствие</b><small>Злыдя отправит отдельное сообщение о подключении.</small></div></div><div class="rim-zc-step"><span>3</span><div><b>Отправьте «меню»</b><small>Бот покажет доступные команды.</small></div></div><button class="rim-zc-primary" type="button" data-zc="connect">Подключить Злыдю к группе</button></section>';
    const commandDisabled = botJoined ? '' : ' disabled';
    const buttons = QUICK_COMMANDS.map(([label, command, description]) =>
      '<button type="button" data-zc="preset" data-command="' + escapeHtml(command) + '"' + commandDisabled + '>' +
      '<span class="rim-zc-command-icon" aria-hidden="true">›</span><span class="rim-zc-command-copy"><b>' + escapeHtml(label) +
      '</b><small>' + escapeHtml(description) + '</small></span><code>' + escapeHtml(command) + '</code></button>'
    ).join('');
    const filterDisabled = botJoined ? '' : ' disabled';
    const filterButtons = [
      ['Фильтры: состояние', 'фильтр статус'],
      ['Запретить ссылки', 'фильтр ссылки вкл'],
      ['Разрешить ссылки', 'фильтр ссылки выкл'],
      ['Список фильтров', 'фильтр слова']
    ].map(([label, command]) =>
      '<button type="button" data-zc="preset" data-command="' + escapeHtml(command) + '"' + filterDisabled + '>' +
      '<span class="rim-zc-command-icon" aria-hidden="true">›</span><span class="rim-zc-command-copy"><b>' +
      escapeHtml(label) + '</b><small>Настройка серверного фильтра группы</small></span></button>'
    ).join('');

    return '<section class="rim-zladen-console" data-rim-zladen-console role="dialog" aria-modal="true" aria-labelledby="rim-zc-title">' +
      '<style>' +
      '.rim-zladen-console{max-height:min(88dvh,900px);overflow:auto;padding:clamp(14px,3vw,24px);color:var(--text);background:var(--panel);border:1px solid var(--border);border-radius:20px;box-sizing:border-box}' +
      '.rim-zc-head{display:flex;align-items:flex-start;gap:14px;margin-bottom:18px}.rim-zc-brand{display:grid;place-items:center;flex:0 0 52px;width:52px;height:52px;border-radius:16px;background:linear-gradient(145deg,var(--gold),var(--gold2));color:#21190c;font-size:26px;font-weight:900}' +
      '.rim-zc-head-copy{flex:1;min-width:0}.rim-zc-kicker{font-size:10px;letter-spacing:.16em;color:var(--gold);font-weight:800}.rim-zc-head h2{margin:4px 0;font-size:clamp(20px,4vw,27px)}.rim-zc-head p{margin:0;color:var(--muted);overflow-wrap:anywhere}' +
      '.rim-zc-close{border:1px solid var(--border);border-radius:11px;background:var(--panel2);color:inherit;padding:9px 12px}' +
      '.rim-zc-status{display:flex;gap:11px;align-items:center;padding:13px;border:1px solid var(--border);border-radius:14px;background:var(--panel2);margin:14px 0}.rim-zc-status b,.rim-zc-status small{display:block}.rim-zc-status small{margin-top:3px;color:var(--muted);line-height:1.4}.rim-zc-status-dot{width:10px;height:10px;border-radius:50%;background:#c58a36;flex:none}.rim-zc-status.is-ready .rim-zc-status-dot{background:#399b70}' +
      '.rim-zc-onboarding,.rim-zc-card{padding:16px;margin:12px 0;border:1px solid var(--border);border-radius:16px;background:var(--panel2)}.rim-zc-step{display:flex;gap:11px;align-items:flex-start;margin:5px 0 15px}.rim-zc-step>span{display:grid;place-items:center;flex:none;width:26px;height:26px;border-radius:9px;background:var(--surface);color:var(--gold);font-weight:800}.rim-zc-step b,.rim-zc-step small{display:block}.rim-zc-step small{color:var(--muted);margin-top:3px;line-height:1.4}' +
      '.rim-zc-primary,.rim-zc-form button{width:100%;padding:12px 15px;border:0;border-radius:12px;background:var(--gold);color:#21190c;font-weight:800}.rim-zc-primary:disabled{opacity:.55}' +
      '.rim-zc-section-head{display:flex;justify-content:space-between;align-items:baseline;gap:10px;margin-bottom:12px}.rim-zc-section-head h3{margin:0;font-size:16px}.rim-zc-section-head small{color:var(--muted)}' +
      '.rim-zc-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.rim-zc-grid button{display:flex;align-items:center;gap:9px;min-width:0;text-align:left;padding:11px;border:1px solid var(--border);border-radius:12px;background:var(--panel);color:inherit}.rim-zc-grid button:disabled{opacity:.5}.rim-zc-command-icon{display:grid;place-items:center;flex:none;width:27px;height:27px;border-radius:9px;background:var(--surface);color:var(--gold);font-size:20px}.rim-zc-command-copy{flex:1;min-width:0}.rim-zc-command-copy b,.rim-zc-command-copy small{display:block}.rim-zc-command-copy small{margin-top:3px;color:var(--muted);font-size:11px;line-height:1.3}.rim-zc-grid code{font-size:11px;color:var(--gold);white-space:nowrap}' +
      '.rim-zc-form{display:grid;gap:9px}.rim-zc-form input,.rim-zc-form select,.rim-zc-form textarea{width:100%;box-sizing:border-box;padding:11px;border:1px solid var(--border);border-radius:11px;background:var(--bg);color:inherit}.rim-zc-form textarea{min-height:76px;resize:vertical}.rim-zc-note{font-size:12px;color:var(--muted);line-height:1.5;margin:9px 0 0}.rim-zc-command-help{padding:12px;border-radius:12px;background:var(--panel);font-size:13px;line-height:1.65;overflow-wrap:anywhere}.rim-zc-command-help code{color:var(--gold)}' +
      '.rim-zc-analytics-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}.rim-zc-analytics-stat{padding:10px;border:1px solid var(--border);border-radius:12px;background:var(--panel)}.rim-zc-analytics-stat b{display:block;font-size:20px;font-variant-numeric:tabular-nums}.rim-zc-analytics-stat small{display:block;margin-top:3px;color:var(--muted);font-size:11px}.rim-zc-analytics-list{display:grid;gap:7px;margin-top:12px}.rim-zc-analytics-row{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;padding:8px 0;border-bottom:1px solid var(--border)}.rim-zc-analytics-row:last-child{border-bottom:0}.rim-zc-analytics-row b{font-size:12px}.rim-zc-analytics-row small{display:block;color:var(--muted);font-size:11px;margin-top:3px}' +
      '@media(max-width:520px){.rim-zc-analytics-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.rim-zc-grid{grid-template-columns:1fr}.rim-zc-grid button{padding:12px}.rim-zc-grid code{margin-left:auto}.rim-zladen-console{border-radius:16px}}' +
      '</style>' +
      '<header class="rim-zc-head"><div class="rim-zc-brand" aria-hidden="true">З</div><div class="rim-zc-head-copy"><div class="rim-zc-kicker">RIM · СИСТЕМНЫЙ ПОМОЩНИК</div><h2 id="rim-zc-title">Злыдя в группе</h2><p>' + title + '</p></div><button class="rim-zc-close" type="button" data-zc="close" aria-label="Закрыть">✕</button></header>' +
      status + connect +
      '<section class="rim-zc-card" data-zc-analytics><div class="rim-zc-section-head"><h3>Аналитика группы</h3><small>За всё время</small></div><p class="rim-zc-note">Загружаем сводку…</p></section>' +
      '<section class="rim-zc-card"><div class="rim-zc-section-head"><h3>Быстрые команды</h3><small>Русский ввод</small></div><div class="rim-zc-grid">' + buttons + '</div><p class="rim-zc-note">Ответы Злыди отправляются отдельными сообщениями и привязываются к исходной команде. В E2E-защищённых беседах бот не работает.</p></section>' +
      '<section class="rim-zc-card"><div class="rim-zc-section-head"><h3>Модерация</h3><small>Только для администраторов</small></div><div class="rim-zc-command-help"><code>бан @username причина</code><br><code>разбан @username</code><br><code>мут @username 10 причина</code><br><code>размут @username</code><br><code>кик @username</code><br><code>варн @username причина</code><br><code>предупреждения @username</code></div><p class="rim-zc-note">Команды не дают Злыде дополнительных прав: он использует только полномочия, проверенные на сервере.</p></section>' +
      '<section class="rim-zc-card"><div class="rim-zc-section-head"><h3>Фильтры: состояние</h3><small>Настройки обычной группы</small></div><div class="rim-zc-grid">' + filterButtons + '</div>' +
      '<form class="rim-zc-form" data-zcf="filter-word"><select name="action"' + filterDisabled + '><option value="add">Добавить запрещённую фразу</option><option value="del">Удалить фразу</option></select><input name="term" required minlength="2" maxlength="64" placeholder="Фраза, 2–64 символа"' + filterDisabled + '><button type="submit"' + filterDisabled + '>Сохранить фразу</button></form>' +
      '<p class="rim-zc-note">До 50 фраз. Фильтры работают на сервере, не применяются к E2E-беседам и не блокируют сообщения владельца и администраторов.</p></section>' +
      '<section class="rim-zc-card"><div class="rim-zc-section-head"><h3>Автоматизация</h3><small>Для администраторов</small></div><form class="rim-zc-form" data-zcf="trigger"><input name="name" required maxlength="80" placeholder="Название триггера"><select name="matchType"><option value="contains">Содержит фразу</option><option value="starts_with">Начинается с</option><option value="equals">Полное совпадение</option></select><input name="matchValue" required maxlength="160" placeholder="Фраза-триггер"><select name="actionType"><option value="reply">Ответить текстом</option><option value="grant">Начислить внутренние жетоны</option></select><textarea name="actionValue" required maxlength="1000" placeholder="Текст ответа или количество жетонов 1–1000"></textarea><button type="submit">Создать триггер</button></form></section>' +
      '<section class="rim-zc-card"><div class="rim-zc-section-head"><h3>Приветствие участников</h3></div><form class="rim-zc-form" data-zcf="join"><input name="name" required maxlength="80" placeholder="Название приветствия"' + commandDisabled + '><textarea name="text" required maxlength="1000" placeholder="Текст приветствия"' + commandDisabled + '></textarea><button type="submit"' + commandDisabled + '>Создать приветствие</button></form></section>' +
      '<section class="rim-zc-card"><div class="rim-zc-section-head"><h3>Своя команда</h3></div><form class="rim-zc-form" data-zcf="command"><input name="command" required maxlength="1000" placeholder="Например: меню или триггер список"' + commandDisabled + '><button type="submit"' + commandDisabled + '>Отправить команду</button></form><p class="rim-zc-note">Поддерживаются русские команды и прежний формат со слешем. Жетоны — внутренняя игровая единица.</p></section></section>';
  }

  async #refreshAnalytics(conversationId: string | number, generation = this.generation): Promise<void> {
    const target = this.root?.querySelector?.('[data-zc-analytics]');
    if (!target || !this.client?.rpc) return;
    try {
      const result = await this.client.rpc('rim_zladen_get_group_analytics', {
        p_conversation_id: conversationId
      });
      if (result.error) throw result.error;
      if (generation !== this.generation || String(this.group?.id) !== String(conversationId)) return;
      const currentTarget = this.root?.querySelector?.('[data-zc-analytics]');
      if (currentTarget !== target) return;
      const stats: ConsoleAnalytics = result.data || {};
      const number = (value: unknown): string => new Intl.NumberFormat('ru-RU').format(Number(value) || 0);
      const date = (value: unknown): string => {
        const timestamp = Date.parse(String(value ?? ''));
        return Number.isFinite(timestamp)
          ? new Date(timestamp).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' })
          : '—';
      };
      const metric = (label: string, value: unknown): string =>
        '<div class="rim-zc-analytics-stat"><b>' + number(value) + '</b><small>' + label + '</small></div>';
      const top = Array.isArray(stats.top_members) ? stats.top_members : [];
      const actions = Array.isArray(stats.recent_actions) ? stats.recent_actions : [];
      const topHtml = top.length
        ? top.map((row, index) =>
          '<div class="rim-zc-analytics-row"><span><b>' + (index + 1) + '. ' +
          escapeHtml(row.display_name || row.username || 'Участник') + '</b><small>' +
          escapeHtml(row.username ? '@' + row.username : 'Участник группы') + '</small></span><span><b>' +
          number(row.message_count) + '</b><small>сообщений</small></span></div>'
        ).join('')
        : '<p class="rim-zc-note">Пока нет накопленной статистики активности.</p>';
      const actionHtml = actions.length
        ? actions.map(row =>
          '<div class="rim-zc-analytics-row"><span><b>' +
          escapeHtml(String(row.action || 'Действие').replace(/[_-]+/g, ' ')) +
          '</b><small>Модерация группы</small></span><small>' + escapeHtml(date(row.created_at)) + '</small></div>'
        ).join('')
        : '<p class="rim-zc-note">Недавних действий модерации нет.</p>';
      const current = this.root?.querySelector?.('[data-zc-analytics]');
      if (!current || generation !== this.generation || current !== target) return;
      current.innerHTML =
        '<div class="rim-zc-section-head"><h3>Аналитика группы</h3><small>Обновлено: ' + escapeHtml(date(stats.generated_at)) + '</small></div>' +
        '<div class="rim-zc-analytics-grid">' +
          metric('Участники', stats.member_count) +
          metric('Сообщения', stats.message_count) +
          metric('Активны за 7 дней', stats.active_members_7d) +
          metric('Предупреждения', stats.active_warnings) +
          metric('Активные муты', stats.active_mutes) +
          metric('Блокировки', stats.active_bans) +
        '</div>' +
        '<div class="rim-zc-analytics-list"><div class="rim-zc-section-head"><h3>Активные участники</h3><small>Топ-5 по сообщениям</small></div>' +
        topHtml + '</div>' +
        '<div class="rim-zc-analytics-list"><div class="rim-zc-section-head"><h3>Последние действия</h3><small>' + number(stats.moderation_actions) + ' всего</small></div>' +
        actionHtml + '</div>';
    } catch (error) {
      this.logger?.warn?.('zladen.console.analytics_failed', { message: errorMessage(error) });
      const current = this.root?.querySelector?.('[data-zc-analytics]');
      if (current && generation === this.generation && current === target && String(this.group?.id) === String(conversationId)) {
        current.innerHTML = '<div class="rim-zc-section-head"><h3>Аналитика группы</h3></div><p class="rim-zc-note">Аналитика временно недоступна. Остальные настройки Злыди продолжают работать.</p>';
      }
    }
  }

  async #click(event: Event): Promise<void> {
    const button = (event.target as Element | null)?.closest<HTMLButtonElement>('[data-zc]');
    if (!button || !this.root?.contains?.(button)) return;
    if (button.dataset.zc === 'close') {
      this.window?.closeModal?.();
      this.dispose();
      return;
    }
    if (button.dataset.zc === 'connect') {
      if (this.connecting) return;
      const conversationId = this.group?.id;
      const generation = this.generation;
      if (!conversationId) return;
      this.connecting = true;
      button.disabled = true;
      button.textContent = 'Подключаем Злыдю…';
      try {
        const result = await this.window?.rimGroupAddZladen?.(conversationId);
        if (generation !== this.generation) return;
        if (result?.ok) {
          await this.open(conversationId);
        } else if (this.root?.contains?.(button)) {
          button.disabled = false;
          button.textContent = 'Повторить подключение';
        }
      } catch (error) {
        this.logger?.warn?.('zladen.console.connect_failed', { message: errorMessage(error) });
        if (generation === this.generation && this.root?.contains?.(button)) {
          button.disabled = false;
          button.textContent = 'Повторить подключение';
          this.#say('Не удалось подключить Злыдю. Проверьте связь и повторите попытку.');
        }
      } finally {
        this.connecting = false;
      }
      return;
    }
    if (button.dataset.zc === 'preset') {
      if (button.disabled) return;
      button.disabled = true;
      try { await this.sendCommand(button.dataset.command || ''); }
      finally { if (this.root?.contains?.(button)) button.disabled = false; }
    }
  }

  async #submit(event: Event): Promise<void> {
    const form = (event.target as Element | null)?.closest<ConsoleForm>('[data-zcf]');
    if (!form || !this.root?.contains?.(form)) return;
    event.preventDefault();
    if (form.dataset?.submitting === 'true') return;

    form.dataset.submitting = 'true';
    const submitButtons = Array.from(form.querySelectorAll<HTMLButtonElement>('button[type="submit"]') || []);
    const previousDisabledStates = submitButtons.map(button => button.disabled);
    for (const button of submitButtons) button.disabled = true;
    form.setAttribute?.('aria-busy', 'true');

    try {
      const data = new FormData(form);
      let command = '';
      if (form.dataset.zcf === 'trigger') {
        command = buildZladenTriggerCommand({
          name: String(data.get('name') ?? ''), matchType: String(data.get('matchType') ?? 'contains') as ZladenTriggerMatchType, matchValue: String(data.get('matchValue') ?? ''),
          actionType: String(data.get('actionType') ?? 'reply') as ZladenTriggerActionType, actionValue: String(data.get('actionValue') ?? '')
        });
      } else if (form.dataset.zcf === 'join') {
        command = buildZladenJoinTriggerCommand({ name: String(data.get('name') ?? ''), text: String(data.get('text') ?? '') });
      } else if (form.dataset.zcf === 'filter-word') {
        const action = String(data.get('action') || 'add');
        const term = field(data.get('term'), 64, 'Фраза фильтра').toLowerCase();
        if (term.length < 2) throw new Error('Фраза фильтра должна содержать минимум два символа.');
        if (!['add', 'del'].includes(action)) throw new Error('Неизвестное действие фильтра.');
        command = 'фильтр слово ' + (action === 'add' ? 'добавить' : 'удалить') + ' ' + term;
      } else if (form.dataset.zcf === 'command') {
        command = String(data.get('command') ?? '').trim();
        if (!isZladenCommandText(command)) throw new Error('Введите русскую команду или команду старого формата.');
      }
      if (command && await this.sendCommand(command)) form.reset();
    } catch (error) {
      this.#say(errorMessage(error) || 'Не удалось подготовить команду.');
    } finally {
      delete form.dataset.submitting;
      form.removeAttribute?.('aria-busy');
      submitButtons.forEach((button, index) => {
        button.disabled = previousDisabledStates[index];
      });
    }
  }

  async sendCommand(command: string): Promise<boolean> {
    const user = this.getUser?.();
    const conversationId = this.group?.id;
    const generation = this.generation;
    const userId = user?.id;
    const text = String(command || '').trim();
    if (!conversationId || !userId || !isZladenCommandText(text)) return this.#say('Некорректная команда.');
    try {
      const group = await this.client.from('conversations')
        .select('id,type,e2e_mode,is_secret')
        .eq('id', conversationId)
        .maybeSingle();
    if (generation !== this.generation || String(this.group?.id) !== String(conversationId) ||
        String(this.getUser?.()?.id || '') !== String(userId)) return false;
    if (group.error || !group.data || String(group.data.id) !== String(conversationId) ||
        group.data.type !== 'group' || ['required', 'pending'].includes(group.data.e2e_mode) || group.data.is_secret === true) {
      return this.#say('Команда не отправлена: группа недоступна или защищена E2E.');
    }

    const randomId = globalThis.crypto?.randomUUID?.() || (Date.now() + '-' + Math.random().toString(36).slice(2));
    const result = await this.client.from('chat_messages').insert({
      conversation_id: conversationId,
      sender_id: userId,
      body: text,
      client_message_id: 'zladen-ui:' + randomId
    }).select('id').maybeSingle();

    if (result.error) {
      this.logger?.warn?.('zladen.console.command_failed', { command: text.split(/\s+/)[0], message: result.error.message });
      this.#say(result.error.message || 'Не удалось отправить команду.');
      return false;
    }

    if (generation !== this.generation || String(this.group?.id) !== String(conversationId)) return true;
    this.window?.closeModal?.();
    try {
      await this.window?.openConversation?.(conversationId);
      await this.window?.loadMessages?.();
    } catch (error) {
      this.logger?.warn?.('zladen.console.open_chat_after_command.failed', { message: errorMessage(error) });
    }
      this.#say('Команда отправлена. Ответ Злыди появится в переписке группы.');
      return true;
    } catch (error) {
      this.logger?.warn?.('zladen.console.command_failed', {
        command: text.split(/\s+/)[0],
        message: errorMessage(error)
      });
      if (generation === this.generation && String(this.group?.id) === String(conversationId)) {
        this.#say('Не удалось отправить команду. Проверьте соединение и повторите попытку.');
      }
      return false;
    }
  }

  #say(message: string): false {
    this.notify(String(message || 'Неизвестная ошибка'));
    return false;
  }

  dispose(): void {
    this.generation += 1;
    this.root?.removeEventListener?.('click', this.onClick);
    this.root?.removeEventListener?.('submit', this.onSubmit);
    this.root = null;
    this.group = null;
    this.connecting = false;
  }
}
