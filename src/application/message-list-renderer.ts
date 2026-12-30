/**
 * Base message list HTML renderer.
 * Preserves existing message CSS classes and action entry points while moving
 * markup construction out of the legacy renderMessages chain.
 */
import { escapeHtml } from '../core/html.js';
import { resolveDeliveryStatus, shouldShowDeliveryTicks } from '../domain/delivery.js';

import type { DeliveryMessage } from '../domain/delivery.js';
import type { MessagePreviewInput } from '../domain/conversation.js';

export interface MessageRendererMessage extends DeliveryMessage, MessagePreviewInput {
  id: string | number;
  sender_id: string | number;
  body?: string | null;
  reply_to_message_id?: string | number | null;
  clientCreatedAt?: string | number | Date | null;
  edited_at?: string | number | Date | null;
  deleted_at?: string | null;
  image_path?: string | null;
  sticker_id?: string | number | null;
  forwarded_from_user_id?: string | number | null;
  forwarded_from_message_id?: string | number | null;
  forwarded_hide_sender?: boolean;
  _rimPending?: boolean;
  _rimLocalOnly?: boolean;
  _rimOptimisticId?: string | null;
  _rimE2EOutboxPending?: boolean;
  _rimE2EOutboxFailed?: boolean;
  _rimE2EMedia?: { mimeType?: string | null } | null;
  lastDeliveryError?: string | null;
}
export interface MessageRendererProfile {
  id: string | number;
  username?: string | null;
  display_name?: string | null;
  avatar_url?: string | null;
  name_color?: string | null;
}
export interface MessageRendererUser { id?: string | number | null }
export interface MessageRendererConversation { id: string | number; type?: string | null }
export interface MessageRendererQueryResponse<T> { data: T | null; error: Error | null }
export interface MessageRendererQueryBuilder<T> extends PromiseLike<MessageRendererQueryResponse<T>> {
  select(columns: string): MessageRendererQueryBuilder<T>;
  in(column: string, values: string[]): MessageRendererQueryBuilder<T>;
}
export interface MessageRendererClient {
  from<T = unknown>(table: string): MessageRendererQueryBuilder<T>;
  storage?: {
    from(bucket: string): {
      createSignedUrl(path: string, expiresIn: number): Promise<{ data: { signedUrl: string } | null; error: Error | null }>;
    };
  };
}
export interface MessageRendererReactionResult { ok: boolean; error?: Error | string | null }
export interface MessageRendererWindow extends Window {
  setReply?: (messageId: string | undefined) => void;
  editMessage?: (messageId: string | undefined) => void;
  deleteMessage?: (messageId: string | undefined) => void;
  rimCopyMessage?: (messageId: string | undefined) => void;
  rimForwardChoose?: (messageId: string | undefined) => void;
  rimOpenMessageActions?: (messageId: string | undefined) => void;
  rimSaveMessageToFavorites?: (messageId: string | undefined) => void;
  pinMessage?: (messageId: string | undefined) => void;
  openReportForm?: (payload: { messageId: string | undefined; conversationId?: string | number | null }) => void;
  reactToMessage?: (messageId: string | undefined, emoji: string) => Promise<MessageRendererReactionResult>;
  refreshPinnedMessageBanner?: () => void;
}
export interface MessageRendererLogger {
  warn?: (event: string, details?: Record<string, unknown>) => void;
}
export interface MessageRendererOptions {
  client: MessageRendererClient;
  getUser: () => MessageRendererUser | null;
  getMessages: () => MessageRendererMessage[];
  getActiveConversation?: () => MessageRendererConversation | null;
  getOutboxMessages?: (() => MessageRendererMessage[]) | null;
  documentRef?: Document;
  windowRef?: MessageRendererWindow;
  logger?: MessageRendererLogger | null;
}
export interface MessageArticleOptions {
  currentUserId?: string | number | null;
  profiles?: Record<string, MessageRendererProfile>;
  messages?: MessageRendererMessage[];
  imageUrls?: Record<string, string>;
  messageById?: Map<string, MessageRendererMessage> | null;
  peerReadAt?: number | null;
  receiptsEnabled?: boolean;
}
export interface MessageRendererDeliveryContext {
  peerReadAt?: number | null;
  receiptsEnabled?: boolean;
}
interface MessageRendererPointerStart {
  x: number;
  y: number;
  id: string;
  node: HTMLElement;
  pointerId: number;
}
interface MessageRendererOffset {
  contentTop: number;
  height: number;
}
interface MessageRendererProfileCacheEntry {
  value: MessageRendererProfile | null;
  expiresAt: number;
}
interface EmojiGroup {
  id: string;
  label: string;
  items: Array<[string, string]>;
}

function rendererErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error && error.message) return String(error.message);
  return String(error);
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    Promise.resolve(promise),
    new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(message)), timeoutMs); })
  ]).finally(() => { if (timer !== undefined) clearTimeout(timer); });
}

export const MESSAGE_SHEET_TOUCH_OPEN_DELAY_MS = 50;

export function isSwipeReplyGesture(start: { x: number; y: number } | null | undefined, end: { x: number; y: number } | null | undefined, threshold = 56): boolean {
  if (!start || !end) return false;
  const dx = Number(end.x) - Number(start.x);
  const dy = Number(end.y) - Number(start.y);
  return Number.isFinite(dx) && Number.isFinite(dy) && dx <= -Math.abs(threshold) && Math.abs(dx) > Math.abs(dy) * 1.25;
}

function formatTime(value: string | number | Date | null | undefined): string {
  if (!value) return '';
  try {
    return new Date(value instanceof Date ? value.getTime() : value).toLocaleString('ru-RU', {
      day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit'
    });
  } catch {
    return '';
  }
}

export function renderMentionsHtml(text: string | null | undefined): string {
  const safe = escapeHtml(text);
  return safe.replace(/@([a-zA-Z0-9_]+)/g, (_match, username) => (
    `<span class="rim-mention" data-rim-msg-action="find-user" data-username="${escapeHtml(username)}" style="color:var(--gold);font-weight:700;cursor:pointer">@${escapeHtml(username)}</span>`
  ));
}

export function buildMessageArticleHtml(message: MessageRendererMessage, {
  currentUserId,
  profiles = {},
  messages = [],
  imageUrls = {},
  messageById = null,
  peerReadAt = null,
  receiptsEnabled = true
}: MessageArticleOptions = {}): string {
  const mine = message._rimOutboxPending || String(message.sender_id) === String(currentUserId);
  const profile: MessageRendererProfile = profiles[String(message.sender_id)] || { id: message.sender_id };
  const author = escapeHtml(profile.display_name || profile.username || 'Пользователь');
  const deleted = Boolean(message.deleted_at);
  const reply = deleted || message.reply_to_message_id == null ? null : (messageById instanceof Map
    ? messageById.get(String(message.reply_to_message_id))
    : messages.find(row => String(row.id) === String(message.reply_to_message_id)));
  const body = deleted ? '<span class="message-deleted">Сообщение удалено</span>' : renderMentionsHtml(message.body || '');
  const id = escapeHtml(message.id);
  const image = deleted ? null : (imageUrls[message.id] || imageUrls[String(message.id)]);
  const e2eOutboxHint = message._rimE2EOutboxPending
    ? '<span class="rim-e2e-outbox-status" role="status"> · ожидает отправки</span>'
    : (message._rimE2EOutboxFailed ? `<span class="rim-e2e-outbox-status" role="status" title="${escapeHtml(message.lastDeliveryError || 'Не удалось отправить E2E-сообщение')}"> · не отправлено <button type="button" class="rim-e2e-outbox-retry" data-rim-e2e-outbox-retry="${id}">Повторить</button></span>` : '');

  return `<article class="message ${mine ? 'mine' : ''}" data-id="${id}" data-rim-msg="1"${deleted ? ' data-rim-deleted="true"' : ''}${message._rimPending ? ' data-rim-pending="true"' : ''}${message._rimLocalOnly ? ' data-rim-local-only="true" data-rim-e2e="true"' : ''}>
    ${!mine ? `<div class="message-author">${author}</div>` : ''}
    ${reply ? `<div class="reply-preview">Ответ на: ${escapeHtml(reply.body || 'Вложение')}</div>` : ''}
    <div class="message-body">${body}</div>
    ${!deleted && message._rimE2EMedia ? `<button type="button" class="rim-e2e-media-download" data-rim-e2e-media-id="${id}">${String(message._rimE2EMedia.mimeType || '').startsWith('image/') ? 'Открыть защищённое изображение' : (String(message._rimE2EMedia.mimeType || '').startsWith('audio/') ? 'Прослушать защищённое аудио' : 'Скачать защищённое вложение')}</button>` : ''}
    ${image ? `<img class="message-image" src="${escapeHtml(image)}" loading="lazy">` : (!deleted && message.image_path ? `<span class="rim-message-media-pending" data-rim-image-slot="${id}">Изображение загружается…</span>` : '')}
    ${!deleted && message.sticker_id ? `<div class="message-sticker">${escapeHtml(message.sticker_id)}</div>` : ''}
    <div class="message-meta">
      ${!deleted && message.edited_at ? 'изм. · ' : ''}${escapeHtml(formatTime(message.created_at || message.clientCreatedAt))}${message._rimPending ? ' <span class="rim-message-pending" role="status">◌ Отправляется</span>' : ''}${e2eOutboxHint}
      ${(() => {
        if (message._rimLocalOnly || message._rimPending || !shouldShowDeliveryTicks(message, currentUserId)) return '';
        const d = resolveDeliveryStatus(message, { peerReadAt, receiptsEnabled });
        return ` <span class="rim-send-check" data-rim-delivery="${escapeHtml(d.status)}" title="${escapeHtml(d.label)}" aria-label="${escapeHtml(d.label)}">${d.ticks}</span>`;
      })()}
    </div>
  </article>`;
}

const EMOJI_GROUPS: EmojiGroup[] = [
  { id: 'faces', label: 'Смайлы', items: [['😀','радость'],['😃','улыбка'],['😄','смех'],['😁','зубы'],['😆','хохот'],['😅','неловко'],['🤣','ржу'],['😂','слёзы смеха'],['🙂','улыбка'],['🙃','перевёрнутый'],['😉','подмигивание'],['😊','довольный'],['😍','влюблён'],['🥰','любовь'],['😘','поцелуй'],['😗','поцелуй'],['😋','вкусно'],['😛','язык'],['😜','подмигнул язык'],['🤪','безумие'],['🤔','думаю'],['🧐','изучаю'],['🤨','скепсис'],['😎','круто'],['🥳','праздник'],['😭','плачу'],['😢','грусть'],['😡','злость'],['🤬','ярость'],['😱','шок'],['😮','удивление'],['😴','сон'],['🥱','зевота'],['🤗','объятия'],['🤝','договорились'],['🙏','спасибо'],['💀','череп'],['🤡','клоун'],['👻','привидение'],['🤖','робот']] },
  { id: 'hands', label: 'Жесты', items: [['👍','лайк'],['👎','дизлайк'],['👏','аплодисменты'],['🙌','ура'],['👌','ок'],['✌️','победа'],['🤞','удача'],['🤟','рок'],['🤘','метал'],['🤙','позвони'],['👋','привет'],['🫡','уважение'],['💪','сила'],['🫶','сердце руками'],['👀','смотрю'],['🖐️','ладонь'],['✋','стоп'],['🫰','щелчок']] },
  { id: 'hearts', label: 'Сердца', items: [['❤️','красное сердце'],['🧡','оранжевое сердце'],['💛','жёлтое сердце'],['💚','зелёное сердце'],['💙','синее сердце'],['💜','фиолетовое сердце'],['🖤','чёрное сердце'],['🤍','белое сердце'],['🤎','коричневое сердце'],['💔','разбитое сердце'],['❤️‍🔥','пылающее сердце'],['💕','два сердца'],['💞','вращающиеся сердца'],['💓','бьющееся сердце'],['💗','растущее сердце'],['💖','искрящееся сердце'],['💘','сердце со стрелой'],['💝','сердце с лентой']] },
  { id: 'animals', label: 'Животные', items: [['🐶','собака'],['🐱','кошка'],['🐭','мышь'],['🐹','хомяк'],['🐰','кролик'],['🦊','лиса'],['🐻','медведь'],['🐼','панда'],['🐨','коала'],['🐯','тигр'],['🦁','лев'],['🐮','корова'],['🐷','свинья'],['🐸','лягушка'],['🐵','обезьяна'],['🐔','курица'],['🐧','пингвин'],['🐦','птица'],['🦉','сова'],['🦄','единорог'],['🐝','пчела'],['🦋','бабочка'],['🐢','черепаха'],['🐍','змея'],['🐙','осьминог'],['🐬','дельфин'],['🦈','акула'],['🐳','кит'],['🦖','динозавр']] },
  { id: 'food', label: 'Еда', items: [['🍎','яблоко'],['🍐','груша'],['🍊','апельсин'],['🍋','лимон'],['🍌','банан'],['🍉','арбуз'],['🍇','виноград'],['🍓','клубника'],['🫐','черника'],['🍒','вишня'],['🍑','персик'],['🥑','авокадо'],['🍕','пицца'],['🍔','бургер'],['🍟','картошка'],['🌭','хотдог'],['🍿','попкорн'],['🍩','пончик'],['🍪','печенье'],['🎂','торт'],['🍫','шоколад'],['☕','кофе'],['🍵','чай'],['🥤','напиток'],['🍺','пиво'],['🍷','вино'],['🥂','тост']] },
  { id: 'activity', label: 'Активность', items: [['⚽','футбол'],['🏀','баскетбол'],['🏈','американский футбол'],['⚾','бейсбол'],['🎾','теннис'],['🏐','волейбол'],['🎱','бильярд'],['🏓','пинг понг'],['🏆','кубок'],['🥇','золото'],['🎯','цель'],['🎮','игра'],['🎲','кости'],['🎸','гитара'],['🎹','пианино'],['🎧','наушники'],['🎤','микрофон'],['🎬','кино'],['🎨','искусство'],['🎁','подарок'],['🎉','конфетти'],['🎊','праздник'],['🔥','огонь'],['✨','искры'],['⭐','звезда'],['🌟','сияющая звезда'],['💥','взрыв'],['💯','сто']] },
  { id: 'travel', label: 'Места', items: [['🚗','машина'],['🚕','такси'],['🚌','автобус'],['🚎','троллейбус'],['🏎️','гонка'],['🚓','полиция'],['🚑','скорая'],['🚒','пожарная'],['🚲','велосипед'],['✈️','самолёт'],['🚀','ракета'],['🚁','вертолёт'],['🚢','корабль'],['⛵','парусник'],['🚂','поезд'],['🏰','замок'],['🏛️','здание'],['🌍','земля'],['🌙','луна'],['☀️','солнце'],['🌈','радуга'],['❄️','снег'],['⚡','молния'],['🌊','волна']] },
  { id: 'objects', label: 'Предметы', items: [['📱','телефон'],['💻','компьютер'],['⌚','часы'],['📷','камера'],['💡','лампочка'],['📚','книги'],['📖','книга'],['✏️','карандаш'],['📝','заметка'],['📌','кнопка'],['🔒','замок'],['🔑','ключ'],['💎','алмаз'],['💰','деньги'],['🧸','игрушка'],['🕯️','свеча'],['⚔️','мечи'],['🛡️','щит'],['👑','корона'],['🎄','ёлка'],['🎅','санта'],['🧨','петарда'],['🪄','волшебная палочка']] },
  { id: 'new-year', label: '🎄 Новый год', items: [
    ['🎄','ёлка'],['🎁','подарок'],['🎅','санта'],['🤶','миссис клаус'],['🧑‍🎄','новогодний персонаж'],
    ['⛄','снеговик'],['☃️','снег'],['❄️','снежинка'],['🌨️','снегопад'],['🌲','хвойная ель'],
    ['🦌','олень'],['🛷','сани'],['🔔','колокольчик'],['🕯️','свеча'],['🧦','рождественский носок'],
    ['🎀','бант'],['🍬','конфета'],['🍭','леденец'],['🍪','печенье'],['🥛','молоко'],
    ['☕','горячий напиток'],['🍫','шоколад'],['🥂','праздничный тост'],['🍾','праздник'],
    ['🎉','конфетти'],['🎊','хлопушка'],['🎆','фейерверк'],['✨','искры'],['🌟','звезда'],
    ['🔴','красный шар'],['🟡','золотой шар'],['🟢','зелёный шар'],['🪅','пиньята'],
    ['🧣','шарф'],['🧤','варежки'],['🧶','вязаная шапка'],['🧸','плюшевый мишка'],['🏠','зимний домик']
  ] },
  { id: 'symbols', label: 'Символы', items: [['❤️','сердце'],['💤','сон'],['💬','сообщение'],['💭','мысли'],['❗','важно'],['❓','вопрос'],['‼️','восклицание'],['⁉️','вопрос и восклицание'],['✅','готово'],['❌','нет'],['⭕','круг'],['🚫','запрещено'],['➕','плюс'],['➖','минус'],['♻️','переработка'],['⚠️','внимание'],['🔔','колокольчик'],['🔕','без звука'],['♾️','бесконечность'],['☮️','мир']] }
];

function buildEmojiPickerHtml(messageId: string | number): string {
  const id = escapeHtml(messageId);
  const filters = EMOJI_GROUPS.map((group, index) =>
    `<button type="button" class="rim-emoji-category${group.id === 'new-year' ? ' rim-holiday-category' : ''}${index === 0 ? ' active' : ''}" data-rim-emoji-filter="${group.id}" aria-pressed="${index === 0 ? 'true' : 'false'}">${group.label}</button>`
  ).join('');
  const choices = EMOJI_GROUPS.flatMap(group => group.items.map(([emoji, label]) =>
    `<button type="button" class="rim-emoji-choice${group.id === 'new-year' ? ' rim-holiday-reaction' : ''}" data-rim-emoji-choice="1" data-rim-msg-action="react" data-message-id="${id}" data-emoji="${escapeHtml(emoji)}" data-emoji-category="${group.id}" data-emoji-search="${escapeHtml(label)}" title="${escapeHtml(label)}" aria-label="${escapeHtml(label)}">${emoji}</button>`
  )).join('');
  return `<section class="rim-emoji-picker hidden" data-rim-emoji-picker aria-label="Выбор реакции">
    <input class="rim-emoji-search" type="search" data-rim-emoji-search placeholder="Поиск эмодзи…" aria-label="Поиск эмодзи">
    <div class="rim-emoji-custom"><input class="rim-emoji-custom-input" type="text" inputmode="text" maxlength="16" data-rim-emoji-custom-input placeholder="Или введите эмодзи с клавиатуры" aria-label="Своя реакция"><button type="button" class="rim-emoji-custom-send" data-rim-msg-action="react" data-rim-emoji-custom-send="1" data-message-id="${id}">Добавить</button></div>
    <nav class="rim-emoji-categories" aria-label="Категории эмодзи">
      <button type="button" class="rim-emoji-category active" data-rim-emoji-filter="all" aria-pressed="true">Все</button>${filters}
    </nav>
    <div class="rim-emoji-grid" data-rim-emoji-grid>${choices}</div>
  </section>`;
}

export function buildMessageActionSheetHtml(messageId: string | number, mine = false, conversationType: string | null = null): string {
  const id = escapeHtml(messageId);
  return `
    <div class="rim-msg-sheet-backdrop" data-rim-sheet-close="1" aria-hidden="true"></div>
    <div class="rim-msg-sheet-panel" role="dialog" aria-modal="true" aria-label="Действия с сообщением" tabindex="-1">
      <div class="rim-msg-sheet-grab" aria-hidden="true"></div>
      <div class="rim-msg-react-bar" aria-label="Быстрые реакции">
        ${['😒','✍️','👍','😁','🤝','🌚','😢'].map(emoji => `<button type="button" class="rim-msg-react" data-rim-msg-action="react" data-message-id="${id}" data-emoji="${emoji}" aria-label="Реакция ${emoji}">${emoji}</button>`).join('')}
        <button type="button" class="rim-msg-react rim-msg-react-more" data-rim-emoji-open="1" aria-label="Все эмодзи" title="Все эмодзи">⌄</button>
      </div>
      ${buildEmojiPickerHtml(messageId)}
      <div class="rim-msg-menu-list" role="group" aria-label="Действия с сообщением">
        <button type="button" class="rim-msg-menu-item" data-rim-msg-action="reply" data-message-id="${id}" aria-label="Ответить"><span class="rim-msg-menu-icon" aria-hidden="true">↶</span><span>Ответить</span></button>
        <button type="button" class="rim-msg-menu-item" data-rim-msg-action="copy" data-message-id="${id}" aria-label="Копировать"><span class="rim-msg-menu-icon" aria-hidden="true">▢</span><span>Копировать</span></button>
        <button type="button" class="rim-msg-menu-item" data-rim-msg-action="forward" data-message-id="${id}" aria-label="Переправить"><span class="rim-msg-menu-icon" aria-hidden="true">↗</span><span>Переправить</span></button>
        <button type="button" class="rim-msg-menu-item" data-rim-msg-action="pin" data-message-id="${id}" aria-label="Закрепить"><span class="rim-msg-menu-icon" aria-hidden="true">⌖</span><span>Закрепить</span></button>
        ${mine ? `<button type="button" class="rim-msg-menu-item" data-rim-msg-action="edit" data-message-id="${id}" aria-label="Изменить"><span class="rim-msg-menu-icon" aria-hidden="true">✎</span><span>Изменить</span></button>` : ''}
        ${mine ? `<button type="button" class="rim-msg-menu-item danger" data-rim-msg-action="delete" data-message-id="${id}" aria-label="Сжечь"><span class="rim-msg-menu-icon" aria-hidden="true">⌫</span><span>Сжечь</span></button>` : ''}
        <button type="button" class="rim-msg-menu-item" data-rim-msg-action="favorite" data-message-id="${id}" aria-label="В Избранное"><span class="rim-msg-menu-icon" aria-hidden="true">☆</span><span>В Избранное</span></button>
        ${!mine && conversationType === 'group' ? `<button type="button" class="rim-msg-menu-item" data-rim-msg-action="report" data-message-id="${id}" aria-label="Пожаловаться"><span class="rim-msg-menu-icon" aria-hidden="true">⚑</span><span>Пожаловаться</span></button>` : ''}
      </div>
    </div>`;
}

export class MessageListRenderer {
  readonly client: MessageRendererClient;
  readonly getUser: () => MessageRendererUser | null;
  readonly getMessages: () => MessageRendererMessage[];
  readonly getActiveConversation: () => MessageRendererConversation | null;
  readonly getOutboxMessages: (() => MessageRendererMessage[]) | null;
  readonly document: Document;
  readonly window: MessageRendererWindow;
  readonly logger: MessageRendererLogger | null;
  peerReadAt: number | null;
  receiptsEnabled: boolean;
  renderSequence: number;
  disposed: boolean;
  boundRoot: HTMLElement | null;
  profileCache: Map<string, MessageRendererProfileCacheEntry>;
  profileRequests: Map<string, Promise<void>>;
  profileCacheTtlMs: number;
  renderedMessageIds: string[];
  renderedMessageSignatures: string[];
  renderedContextKey: string | null;
  renderedMessageOffsets: Map<string, MessageRendererOffset>;
  hasRenderedTimeline: boolean;
  clickHandler: (event: MouseEvent) => void;
  pointerStart: MessageRendererPointerStart | null;
  longPressTimer: ReturnType<typeof setTimeout> | null;
  pendingSheetTimer: ReturnType<typeof setTimeout> | null;
  suppressClickUntil: number;
  pointerDownHandler: (event: PointerEvent) => void;
  pointerMoveHandler: (event: PointerEvent) => void;
  pointerUpHandler: (event: PointerEvent) => void;
  pointerCancelHandler: (event: PointerEvent) => void;
  contextMenuHandler: (event: MouseEvent) => void;
  constructor({
    client,
    getUser,
    getMessages,
    getActiveConversation = () => null,
    getOutboxMessages = null,
    documentRef = globalThis.document,
    windowRef = globalThis.window,
    logger = null
  }: MessageRendererOptions) {
    this.client = client;
    this.getUser = getUser;
    this.getMessages = getMessages;
    this.getActiveConversation = getActiveConversation;
    this.getOutboxMessages = getOutboxMessages;
    this.peerReadAt = null;
    this.receiptsEnabled = true;
    this.document = documentRef;
    this.window = windowRef;
    this.logger = logger;
    this.renderSequence = 0;
    this.disposed = false;
    this.boundRoot = null;
    this.profileCache = new Map();
    this.profileRequests = new Map();
    this.profileCacheTtlMs = 5 * 60 * 1000;
    this.renderedMessageIds = [];
    this.renderedMessageSignatures = [];
    this.renderedContextKey = null;
    this.renderedMessageOffsets = new Map();
    this.hasRenderedTimeline = false;
    this.clickHandler = this.#onClick.bind(this);
    this.pointerStart = null;
    this.longPressTimer = null;
    this.pendingSheetTimer = null;
    this.suppressClickUntil = 0;
    this.pointerDownHandler = this.#onPointerDown.bind(this);
    this.pointerMoveHandler = this.#onPointerMove.bind(this);
    this.pointerUpHandler = this.#onPointerUp.bind(this);
    this.pointerCancelHandler = this.#onPointerCancel.bind(this);
    this.contextMenuHandler = this.#onContextMenu.bind(this);
  }

  #onClick(event: MouseEvent): void {
    const actionEl = (event.target as HTMLElement | null)?.closest?.('[data-rim-msg-action]') as HTMLElement | null;
    if (actionEl && this.boundRoot?.contains?.(actionEl)) {
      const action = actionEl.dataset.rimMsgAction;
      const messageId = actionEl.dataset.messageId;
      void this.#runAction(action, messageId, actionEl.dataset.emoji);
      return;
    }
    const message = (event.target as HTMLElement | null)?.closest?.('.message[data-id]') as HTMLElement | null;
    if (!message?.dataset.id || !this.boundRoot?.contains?.(message)) return;
    if (message.dataset.rimLocalOnly === 'true' || message.dataset.rimPending === 'true') return;
    if (Date.now() < this.suppressClickUntil) return;
    if ((event.target as HTMLElement | null)?.closest?.('a,button,input,textarea,img')) return;
    if (String(this.window?.getSelection?.() || '').trim()) return;
    // Restore the message action surface on a normal message tap. The
    // long-press and desktop context-menu routes remain available as well.
    this.#openMessageSheet(message.dataset.id, message);
  }

  #onPointerDown(event: PointerEvent): void {
    const msg = (event.target as HTMLElement | null)?.closest?.('.message[data-id]') as HTMLElement | null;
    if (!msg?.dataset.id || !this.boundRoot?.contains?.(msg)) return;
    if (msg.dataset.rimLocalOnly === 'true' || msg.dataset.rimPending === 'true') return;
    if ((event.target as HTMLElement | null)?.closest?.('a,button,input,textarea,img')) return;
    if (this.pointerStart && this.pointerStart.pointerId !== event.pointerId) return;
    this.#clearPointerGesture();
    this.pointerStart = { x: event.clientX, y: event.clientY, id: msg.dataset.id, node: msg, pointerId: event.pointerId };
    if (event.pointerType !== 'mouse') {
      this.longPressTimer = setTimeout(() => {
        if (!this.pointerStart || this.pointerStart.id !== msg.dataset.id) return;
        // A genuine text selection keeps its native browser behavior; a plain
        // long-press on the message body opens the same action sheet as desktop.
        const selection = this.window?.getSelection?.();
        if (String(selection || '').trim()) {
          this.pointerStart = null;
          this.longPressTimer = null;
          return;
        }
        this.suppressClickUntil = Date.now() + 500;
        this.#openMessageSheet(msg.dataset.id, msg);
        this.pointerStart = null;
        this.longPressTimer = null;
      }, 520);
    }
  }

  #onPointerMove(event: PointerEvent): void {
    if (!this.pointerStart) return;
    if (Number.isFinite(event.pointerId) && this.pointerStart.pointerId !== event.pointerId) return;
    const dx = event.clientX - this.pointerStart.x;
    const dy = event.clientY - this.pointerStart.y;
    if (Math.abs(dx) > 12 || Math.abs(dy) > 12) {
      if (this.longPressTimer) clearTimeout(this.longPressTimer);
      this.longPressTimer = null;
    }
  }

  #onPointerUp(event: PointerEvent): void {
    const start = this.pointerStart;
    if (!start) return;
    if (Number.isFinite(event.pointerId) && start.pointerId !== event.pointerId) return;
    if (this.longPressTimer) clearTimeout(this.longPressTimer);
    this.longPressTimer = null;
    this.pointerStart = null;
    const msg = start.node;
    if (!msg?.isConnected || !this.boundRoot?.contains?.(msg)) return;
    const end = { x: event.clientX, y: event.clientY };
    if (isSwipeReplyGesture(start, end)) {
      this.suppressClickUntil = Date.now() + 450;
      this.window?.setReply?.(start.id);
      msg.classList?.add?.('rim-swipe-reply-confirmed');
      this.window?.setTimeout?.(() => msg.classList?.remove?.('rim-swipe-reply-confirmed'), 500);
      return;
    }
    // Android WebView can deliver a pointer sequence without a dependable
    // synthesized click after touch gestures. Open the action sheet directly
    // on a clean tap; suppress the follow-up click to avoid duplicate sheets.
    const dx = Math.abs(Number(end.x) - Number(start.x));
    const dy = Math.abs(Number(end.y) - Number(start.y));
    const selection = this.window?.getSelection?.();
    if (event.pointerType !== 'mouse' && dx <= 10 && dy <= 10
      && !String(selection || '').trim()
      && !(event.target as HTMLElement | null)?.closest?.('a,button,input,textarea,img')) {
      // Android WebView may hit-test its synthesized click against a popup
      // inserted during pointerup. Defer insertion until that click has ended.
      this.suppressClickUntil = Date.now() + 500;
      if (this.pendingSheetTimer) clearTimeout(this.pendingSheetTimer);
      this.pendingSheetTimer = setTimeout(() => {
        this.pendingSheetTimer = null;
        if (this.boundRoot?.contains?.(msg) && msg.isConnected) this.#openMessageSheet(start.id, msg);
      }, MESSAGE_SHEET_TOUCH_OPEN_DELAY_MS);
    }
  }

  #onPointerCancel(event: PointerEvent): void {
    if (this.pointerStart && Number.isFinite(event?.pointerId) && this.pointerStart.pointerId !== event.pointerId) return;
    this.#clearPointerGesture();
  }

  #clearPointerGesture(): void {
    if (this.longPressTimer) clearTimeout(this.longPressTimer);
    if (this.pendingSheetTimer) clearTimeout(this.pendingSheetTimer);
    this.longPressTimer = null;
    this.pendingSheetTimer = null;
    this.pointerStart = null;
  }

  #onContextMenu(event: MouseEvent): void {
    const msg = (event.target as HTMLElement | null)?.closest?.('.message[data-id]') as HTMLElement | null;
    if (!msg?.dataset.id || !this.boundRoot?.contains?.(msg)) return;
    if (msg.dataset.rimLocalOnly === 'true' || msg.dataset.rimPending === 'true') return;
    const selection = this.window?.getSelection?.();
    if (String(selection || '').trim()) return;
    event.preventDefault?.();
    this.#openMessageSheet(msg.dataset.id, msg);
  }

  async #runAction(action: string | undefined, messageId: string | undefined, emoji?: string): Promise<MessageRendererReactionResult | undefined> {
    if (action === 'react') {
      const sheet = this.document?.getElementById?.('rimMsgSheet');
      const status = sheet?.querySelector<HTMLElement>('[data-rim-reaction-status]');
      const buttons = [...(sheet?.querySelectorAll<HTMLButtonElement>('[data-rim-msg-action="react"]') || [])];
      buttons.forEach(button => { button.disabled = true; button.setAttribute('aria-busy', 'true'); });
      let result: MessageRendererReactionResult | undefined;
      try {
        result = await this.window?.reactToMessage?.(messageId, emoji || '👍');
      } catch (error) {
        result = { ok: false, error: error instanceof Error ? error : new Error(String(error)) };
      }
      if (result?.ok) {
        this.#closeSheet();
        return result;
      }
      buttons.forEach(button => { button.disabled = false; button.removeAttribute('aria-busy'); });
      const resultError = result?.error;
      const message = resultError instanceof Error ? resultError.message : (resultError || 'Не удалось поставить реакцию. Проверьте соединение и повторите попытку.');
      if (status) status.textContent = String(message);
      else {
        const panel = sheet?.querySelector<HTMLElement>('.rim-msg-sheet-panel');
        const feedback = this.document?.createElement?.('div');
        if (feedback && panel) {
          feedback.dataset.rimReactionStatus = '1';
          feedback.setAttribute('role', 'alert');
          feedback.className = 'rim-reaction-feedback';
          feedback.textContent = String(message);
          panel.prepend(feedback);
        }
      }
      return result;
    }
    switch (action) {
      case 'reply': this.window?.setReply?.(messageId); break;
      case 'edit': this.window?.editMessage?.(messageId); break;
      case 'delete': this.window?.deleteMessage?.(messageId); break;
      case 'copy': this.window?.rimCopyMessage?.(messageId); break;
      case 'forward': this.window?.rimForwardChoose?.(messageId); break;
      case 'more': this.window?.rimOpenMessageActions?.(messageId); break;
      case 'favorite': this.window?.rimSaveMessageToFavorites?.(messageId); break;
      case 'pin': this.window?.pinMessage?.(messageId); break;
      case 'report': this.window?.openReportForm?.({ messageId, conversationId: this.getActiveConversation?.()?.id }); break;
      default: break;
    }
    this.#closeSheet();
  }

  #closeSheet(): void {
    this.document?.getElementById?.('rimMsgSheet')?.remove();
  }

  #openMessageSheet(messageId: string, anchor: HTMLElement): void {
    this.#closeSheet();
    const doc = this.document;
    const mine = anchor.classList.contains('mine');
    const sheet = doc.createElement('div');
    sheet.id = 'rimMsgSheet';
    sheet.className = 'rim-msg-sheet';
    sheet.innerHTML = buildMessageActionSheetHtml(messageId, mine, this.getActiveConversation?.()?.type || null);
    doc.body.appendChild(sheet);
    const panel = sheet.querySelector<HTMLElement>('.rim-msg-sheet-panel');
    const rect = anchor.getBoundingClientRect?.();
    const viewportWidth = Number(this.window?.visualViewport?.width || this.window?.innerWidth || doc.documentElement?.clientWidth || 360);
    const viewportHeight = Number(this.window?.visualViewport?.height || this.window?.innerHeight || doc.documentElement?.clientHeight || 640);
    if (panel) {
      const width = Math.max(220, Math.min(340, viewportWidth - 24));
      const preferredLeft = rect ? (mine ? rect.right - width : rect.left) : (viewportWidth - width) / 2;
      const left = Math.max(12, Math.min(preferredLeft, viewportWidth - width - 12));
      panel.style.position = 'fixed';
      panel.style.width = width + 'px';
      panel.style.left = left + 'px';
      panel.style.right = 'auto';
      panel.style.bottom = 'auto';
      panel.style.maxHeight = 'min(72dvh, 560px)';
      panel.style.overflowY = 'auto';
      panel.style.transform = 'none';
      const panelHeight = Number(panel.getBoundingClientRect?.().height) || 360;
      const below = rect ? viewportHeight - rect.bottom - 12 : 0;
      const above = rect ? rect.top - 12 : 0;
      if (!rect) {
        panel.style.top = Math.max(12, (viewportHeight - panelHeight) / 2) + 'px';
      } else if (below >= Math.min(panelHeight, 260) || below >= above) {
        panel.style.top = Math.max(12, Math.min(rect.bottom + 8, viewportHeight - panelHeight - 12)) + 'px';
      } else {
        panel.style.top = Math.max(12, rect.top - panelHeight - 8) + 'px';
      }
      sheet.dataset.rimMenuAnchor = String(messageId);
    }
    try { panel?.focus?.({ preventScroll: true }); } catch { panel?.focus?.(); }
    sheet.addEventListener('click', (event) => {
      const eventTarget = event.target as HTMLElement | null;
      if (eventTarget?.closest?.('[data-rim-sheet-close]')) { this.#closeSheet(); return; }
      const openPicker = (event.target as HTMLElement | null)?.closest?.('[data-rim-emoji-open]') as HTMLElement | null;
      if (openPicker) {
        const picker = sheet.querySelector<HTMLElement>('[data-rim-emoji-picker]');
        picker?.classList?.toggle?.('hidden');
        // Search is optional. Opening the picker must not summon the mobile keyboard.
        return;
      }
      const customSend = (event.target as HTMLElement | null)?.closest?.('[data-rim-emoji-custom-send]') as HTMLElement | null;
      if (customSend) {
        const input = sheet.querySelector<HTMLInputElement>('[data-rim-emoji-custom-input]');
        const emoji = String(input?.value || '').trim();
        const hasEmoji = /[\p{Extended_Pictographic}\p{Regional_Indicator}]/u.test(emoji) || /[0-9#*]\uFE0F?\u20E3/u.test(emoji);
        const validEmoji = emoji.length <= 16 && hasEmoji && /^[\p{Emoji}\u200D\uFE0F\uFE0E\u20E3]+$/u.test(emoji);
        if (!validEmoji) {
          const status = sheet.querySelector<HTMLElement>('[data-rim-reaction-status]');
          if (status) status.textContent = 'Введите один эмодзи или последовательность эмодзи.';
          input?.focus?.();
          return;
        }
        void this.#runAction('react', customSend.dataset.messageId, emoji);
        return;
      }
      const filter = (event.target as HTMLElement | null)?.closest?.('[data-rim-emoji-filter]') as HTMLElement | null;
      if (filter) {
        const picker = sheet.querySelector<HTMLElement>('[data-rim-emoji-picker]');
        const selected = filter.dataset.rimEmojiFilter || 'all';
        picker?.querySelectorAll<HTMLElement>('[data-rim-emoji-filter]')?.forEach(button => {
          const active = button === filter;
          button.classList?.toggle?.('active', active);
          button.setAttribute?.('aria-pressed', active ? 'true' : 'false');
        });
        picker?.querySelectorAll<HTMLElement>('[data-rim-emoji-choice]')?.forEach(choice => {
          choice.hidden = selected !== 'all' && choice.dataset.emojiCategory !== selected;
        });
        return;
      }
      const actionEl = (event.target as HTMLElement | null)?.closest?.('[data-rim-msg-action]') as HTMLElement | null;
      if (!actionEl) return;
      void this.#runAction(actionEl.dataset.rimMsgAction, actionEl.dataset.messageId, actionEl.dataset.emoji);
    });
    const customInput = sheet.querySelector<HTMLInputElement>('[data-rim-emoji-custom-input]');
    const customSend = sheet.querySelector<HTMLElement>('[data-rim-emoji-custom-send]');
    customInput?.addEventListener?.('keydown', event => {
      if (event.key === 'Enter') {
        event.preventDefault?.();
        customSend?.click?.();
      }
    });
    const search = sheet.querySelector<HTMLInputElement>('[data-rim-emoji-search]');
    search?.addEventListener?.('input', () => {
      const query = String(search.value || '').trim().toLocaleLowerCase();
      const picker = sheet.querySelector<HTMLElement>('[data-rim-emoji-picker]');
      picker?.querySelectorAll<HTMLElement>('[data-rim-emoji-choice]')?.forEach(choice => {
        const matches = !query || (choice.dataset.emojiSearch || '').toLocaleLowerCase().includes(query)
          || (choice.dataset.emoji || '').includes(query);
        choice.hidden = !matches;
      });
      if (query) picker?.querySelectorAll<HTMLElement>('[data-rim-emoji-filter]')?.forEach(button => {
        button.classList?.toggle?.('active', button.dataset.rimEmojiFilter === 'all');
        button.setAttribute?.('aria-pressed', button.dataset.rimEmojiFilter === 'all' ? 'true' : 'false');
      });
    });
  }

  #bindRoot(root: HTMLElement): void {
    if (this.boundRoot === root) return;
    this.#clearPointerGesture();
    this.boundRoot?.removeEventListener?.('click', this.clickHandler);
    this.boundRoot?.removeEventListener?.('pointerdown', this.pointerDownHandler);
    this.boundRoot?.removeEventListener?.('pointermove', this.pointerMoveHandler);
    this.boundRoot?.removeEventListener?.('pointerup', this.pointerUpHandler);
    this.boundRoot?.removeEventListener?.('pointercancel', this.pointerCancelHandler);
    this.boundRoot?.removeEventListener?.('contextmenu', this.contextMenuHandler);
    this.boundRoot = root;
    this.boundRoot?.addEventListener?.('click', this.clickHandler);
    this.boundRoot?.addEventListener?.('pointerdown', this.pointerDownHandler, { passive: true });
    this.boundRoot?.addEventListener?.('pointermove', this.pointerMoveHandler, { passive: true });
    this.boundRoot?.addEventListener?.('pointerup', this.pointerUpHandler, { passive: true });
    this.boundRoot?.addEventListener?.('pointercancel', this.pointerCancelHandler, { passive: true });
    this.boundRoot?.addEventListener?.('contextmenu', this.contextMenuHandler);
  }

  async #loadProfiles(ids: Array<string | number | null | undefined>): Promise<Record<string, MessageRendererProfile>> {
    const unique = [...new Set((ids || []).filter(Boolean).map(String))];
    if (!unique.length) return {};

    const now = Date.now();
    const expired = unique.filter(id => {
      const cached = this.profileCache.get(id);
      return !cached || cached.expiresAt <= now;
    });
    const fetchIds = expired.filter(id => !this.profileRequests.has(id));

    if (fetchIds.length) {
      const request = Promise.resolve().then(async () => {
        const { data, error } = await this.client
          .from<MessageRendererProfile[]>('profiles')
          .select('id,username,display_name,avatar_url,name_color')
          .in('id', fetchIds);
        if (error) throw error;
        const found = new Map<string, MessageRendererProfile>((data || []).map(profile => [String(profile.id), profile] as const));
        const expiresAt = Date.now() + this.profileCacheTtlMs;
        for (const id of fetchIds) this.profileCache.set(id, { value: found.get(id) || null, expiresAt });
      });
      const tracked = request.finally(() => {
        for (const id of fetchIds) {
          if (this.profileRequests.get(id) === tracked) this.profileRequests.delete(id);
        }
      });
      for (const id of fetchIds) this.profileRequests.set(id, tracked);
    }

    const pending = unique.map(id => this.profileRequests.get(id)).filter(Boolean);
    if (pending.length) await Promise.all(pending);

    const result: Record<string, MessageRendererProfile> = {};
    for (const id of unique) {
      const profile = this.profileCache.get(id)?.value;
      if (profile) result[id] = profile;
    }
    return result;
  }

  #messageSignature(message: MessageRendererMessage): string {
    return JSON.stringify([
      message?.id, message?.sender_id, message?.body, message?.reply_to_message_id, message?._rimPending, message?._rimOptimisticId,
      message?.created_at, message?.clientCreatedAt, message?.edited_at, message?.deleted_at,
      message?.image_path, message?.sticker_id, message?.forwarded_from_user_id,
      message?.forwarded_from_message_id, message?.forwarded_hide_sender,
      message?._rimLocalOnly, message?._rimOutboxPending, message?._rimOutboxStatus,
      message?._rimE2EOutboxPending, message?._rimE2EOutboxFailed,
      message?.lastDeliveryError, message?._rimE2EMedia
    ]);
  }

  #captureMessageOffsets(box: HTMLElement): void {
    const offsets = new Map<string, MessageRendererOffset>();
    this.renderedMessageOffsets = offsets;
    if (!box || typeof box.querySelectorAll !== 'function') return;
    const viewportRect = box.getBoundingClientRect?.();
    if (!viewportRect) return;
    const scrollTop = Number(box.scrollTop || 0);
    for (const node of box.querySelectorAll<HTMLElement>('.message[data-id]') || []) {
      const id = String(node?.dataset?.id ?? '');
      const rect = node?.getBoundingClientRect?.();
      if (!id || !rect || !Number.isFinite(rect.top) || !Number.isFinite(rect.bottom)) continue;
      offsets.set(id, {
        contentTop: rect.top - viewportRect.top + scrollTop,
        height: Math.max(0, rect.bottom - rect.top)
      });
    }
    this.renderedMessageOffsets = offsets;
  }

  #renderMessageColors(box: HTMLElement, messages: MessageRendererMessage[], profiles: Record<string, MessageRendererProfile>): void {
    const rowsById = new Map<string, HTMLElement>();
    for (const row of box?.querySelectorAll<HTMLElement>('.message[data-id]') || []) {
      rowsById.set(String(row?.dataset?.id ?? ''), row);
    }
    for (const message of messages || []) {
      const profile = profiles?.[message?.sender_id] || profiles?.[String(message?.sender_id)] || null;
      if (!profile) continue;
      const row = rowsById.get(String(message?.id ?? ''));
      const author = row?.querySelector<HTMLElement>('.message-author');
      if (!author) continue;
      author.textContent = profile.display_name || profile.username || 'Пользователь';
      const color = profile.name_color;
      if (color && /^#[0-9a-fA-F]{6}$/.test(color)) author.style.color = color;
    }
  }

  #cachedProfiles(ids: Array<string | number | null | undefined>): Record<string, MessageRendererProfile> {
    const result: Record<string, MessageRendererProfile> = {};
    const now = Date.now();
    for (const id of new Set((ids || []).filter(Boolean).map(String))) {
      const cached = this.profileCache.get(id);
      if (cached && cached.expiresAt > now && cached.value) result[id] = cached.value;
    }
    return result;
  }

  async #hydrateProfiles(messages: MessageRendererMessage[], sequence: number, box: HTMLElement): Promise<void> {
    try {
      const profiles = await withTimeout(
        this.#loadProfiles(messages.map(message => message.sender_id)),
        4500,
        'profiles_timeout'
      );
      if (sequence !== this.renderSequence || this.disposed) return;
      this.#renderMessageColors(box, messages, profiles);
      this.#captureMessageOffsets(box);
    } catch (error) {
      this.logger?.warn?.('messages.profiles.degraded', { message: rendererErrorMessage(error) });
    }
  }

  async #loadImageUrls(messages: MessageRendererMessage[]): Promise<Record<string, string>> {
    const withImages = (messages || []).filter(message => message?.image_path);
    const storage = this.client.storage;
    if (!withImages.length || !storage) return {};
    const entries = await Promise.all(withImages.map(async message => {
      try {
        const { data, error } = await storage.from('chat-files').createSignedUrl(message.image_path || '', 1800);
        if (error || !data?.signedUrl) return null;
        return [String(message.id), data.signedUrl];
      } catch {
        return null;
      }
    }));
    const urls: Record<string, string> = {};
    for (const entry of entries) if (entry) urls[entry[0]] = entry[1];
    return urls;
  }

  setDeliveryContext({ peerReadAt = null, receiptsEnabled = true }: MessageRendererDeliveryContext = {}): void {
    this.peerReadAt = peerReadAt;
    this.receiptsEnabled = receiptsEnabled !== false;
  }

  updateProfile(profile: MessageRendererProfile): boolean {
    const id = String(profile?.id || '');
    if (!id || this.disposed) return false;
    this.profileCache.set(id, { value: profile, expiresAt: Date.now() + this.profileCacheTtlMs });
    this.hasRenderedTimeline = false;
    this.renderedMessageSignatures = [];
    void this.render().catch(error => this.logger?.warn?.('messages.profile.refresh.failed', { message: rendererErrorMessage(error) }));
    return true;
  }

  async render(): Promise<void> {
    if (this.disposed) return;
    void this.window?.refreshPinnedMessageBanner?.();
    const sequence = this.renderSequence + 1;
    const box = this.document?.getElementById?.('messages');
    if (!box) return;

    this.#bindRoot(box);
    const user = this.getUser?.();
    const serverMessages = this.getMessages?.() || [];
    const pending = typeof this.getOutboxMessages === 'function' ? (this.getOutboxMessages() || []) : [];
    const messages = [...serverMessages, ...pending];
    const conversationId = this.getActiveConversation?.()?.id ?? null;
    // The render cache is scoped to the selected conversation as well as the
    // account/read-receipt context. Message IDs may be identical in local E2E
    // stores or test/offline projections; never reuse another chat's DOM.
    const contextKey = JSON.stringify([user?.id || null, conversationId, this.peerReadAt ?? null, this.receiptsEnabled !== false]);
    const contextChanged = this.renderedContextKey !== contextKey;
    if (contextChanged) {
      this.#clearPointerGesture();
      this.#closeSheet();
    }
    // A previous chat may have been scrolled far above its bottom. That scroll
    // position must never leak into a newly selected conversation: opening a
    // chat always starts at its newest message, while same-chat refreshes keep
    // the user's intentional reading position.
    const nearBottom = contextChanged || (box.scrollHeight - box.scrollTop - box.clientHeight) < 100;

    if (!messages.length) {
      this.renderSequence = sequence;
      box.innerHTML = '<div class="empty-state">Здесь пока нет сообщений.<br>Начни разговор.</div>';
      this.renderedMessageIds = [];
      this.renderedMessageSignatures = [];
      this.renderedMessageOffsets = new Map();
      this.renderedContextKey = contextKey;
      this.hasRenderedTimeline = true;
      return;
    }

    const ids = messages.map(message => String(message?.id ?? ''));
    const signatures = messages.map(message => this.#messageSignature(message));
    // Other UI code may replace #messages with a loading/error placeholder
    // while this renderer still holds an unchanged model snapshot. Verify the
    // actual DOM before taking the no-op/append fast path; otherwise reopening
    // the same DM leaves "Открываем переписку…" permanently on screen.
    const renderedNodes = typeof box.querySelectorAll === 'function'
      ? Array.from(box.querySelectorAll<HTMLElement>('.message[data-id]') || [])
      : null;
    const domMatchesCache = renderedNodes === null || (
      renderedNodes.length === this.renderedMessageIds.length
      && this.renderedMessageIds.every((id, index) =>
        String(renderedNodes[index]?.dataset?.id ?? '') === id
      )
    );
    const canAppend = this.hasRenderedTimeline
      && this.renderedContextKey === contextKey
      && domMatchesCache
      && typeof box.insertAdjacentHTML === 'function'
      && this.renderedMessageIds.length > 0
      && ids.length >= this.renderedMessageIds.length
      && this.renderedMessageIds.every((id, index) =>
        ids[index] === id && signatures[index] === this.renderedMessageSignatures[index]
      );
    if (canAppend && ids.length === this.renderedMessageIds.length) return;

    // Replacing the message DOM resets scrollTop on some mobile browsers.
    // Preserve the reader's previous position on same-chat refreshes; a new
    // conversation and readers already at the bottom keep the normal behavior.
    const preserveScrollPosition = !canAppend && !contextChanged && !nearBottom;
    const previousScrollTop = preserveScrollPosition ? Number(box.scrollTop || 0) : 0;
    // Preserve a concrete visible message anchor, not merely scrollTop. When
    // older history is prepended or message heights change, the same scrollTop
    // points at different content and makes the timeline jump.
    let scrollAnchor = null;
    if (preserveScrollPosition && renderedNodes?.length) {
      const viewportRect = box.getBoundingClientRect?.();
      if (viewportRect) {
        // Use the previous render's cached content coordinates. The browser
        // may already have changed bubble geometry before this render starts
        // (for example after font/media hydration), so live rects alone are
        // too late to reconstruct the reader's former viewport offset.
        let candidate = null;
        let candidateDistance = Number.POSITIVE_INFINITY;
        for (const node of renderedNodes) {
          const id = String(node?.dataset?.id ?? '');
          const rect = node?.getBoundingClientRect?.();
          if (!id || !rect || !Number.isFinite(rect.top) || !Number.isFinite(rect.bottom)) continue;
          const cached = this.renderedMessageOffsets.get(id);
          const cachedHeight = cached?.height;
          const cachedContentTop = cached?.contentTop;
          const height = typeof cachedHeight === 'number' && Number.isFinite(cachedHeight) ? cachedHeight : rect.bottom - rect.top;
          const viewportOffset = typeof cachedContentTop === 'number' && Number.isFinite(cachedContentTop)
            ? cachedContentTop - previousScrollTop
            : rect.top - viewportRect.top;
          const viewportBottom = viewportOffset + height;
          const distance = viewportBottom > 0
            ? Math.max(0, viewportOffset)
            : -viewportBottom;
          if (distance < candidateDistance) {
            candidate = { id, viewportOffset };
            candidateDistance = distance;
          }
          if (viewportOffset <= 0 && viewportBottom > 0) break;
        }
        scrollAnchor = candidate;
      }
    }

    // A real content change supersedes any older image hydration pass.
    this.renderSequence = sequence;

    // Paint synchronously from the profile cache. Profile enrichment is
    // deliberately non-blocking: a slow profiles query must never delay a
    // message bubble after the server has accepted it.
    const startIndex = canAppend ? this.renderedMessageIds.length : 0;
    const renderRows = canAppend ? messages.slice(startIndex) : messages;
    const profiles = this.#cachedProfiles(renderRows.map(message => message.sender_id));
    const messageById = new Map<string, MessageRendererMessage>(messages.map(message => [String(message?.id ?? ''), message] as const));
    const html = renderRows.map(message => buildMessageArticleHtml(message, {
      currentUserId: user?.id, profiles, messages, messageById, imageUrls: {},
      peerReadAt: this.peerReadAt ?? null, receiptsEnabled: this.receiptsEnabled !== false
    })).join('');

    if (canAppend) box.insertAdjacentHTML('beforeend', html);
    else box.innerHTML = html;

    this.#renderMessageColors(box, renderRows, profiles);
    if (nearBottom) box.scrollTop = box.scrollHeight;
    else if (preserveScrollPosition) {
      let restoredScrollTop = previousScrollTop;
      if (scrollAnchor && typeof box.querySelectorAll === 'function') {
        const restoredNode = Array.from(box.querySelectorAll<HTMLElement>('.message[data-id]') || [])
          .find(node => String(node?.dataset?.id ?? '') === scrollAnchor.id);
        const restoredRect = restoredNode?.getBoundingClientRect?.();
        const viewportRect = box.getBoundingClientRect?.();
        if (restoredRect && viewportRect && Number.isFinite(restoredRect.top)) {
          // Compute from the post-render scroll position. innerHTML may reset
          // scrollTop, while browser scroll anchoring may also have adjusted it.
          const targetTop = viewportRect.top + scrollAnchor.viewportOffset;
          restoredScrollTop = Number(box.scrollTop || 0) + restoredRect.top - targetTop;
        }
      }
      const maxScroll = Math.max(0, Number(box.scrollHeight || 0) - Number(box.clientHeight || 0));
      box.scrollTop = Math.max(0, Math.min(maxScroll, restoredScrollTop));
    }

    this.renderedMessageIds = ids;
    this.renderedMessageSignatures = signatures;
    this.renderedContextKey = contextKey;
    this.hasRenderedTimeline = true;
    this.#captureMessageOffsets(box);

    // Profile and media enrichment happen after the text timeline is visible.
    const profileRows = messages.filter(message => String(message?.sender_id || '') !== String(user?.id || ''));
    void this.#hydrateProfiles(profileRows, sequence, box);
    const imageMessages = messages.filter(message => message?.image_path);
    if (imageMessages.length) void this.#hydrateImages(imageMessages, sequence, box);
  }

  async #hydrateImages(messages: MessageRendererMessage[], sequence: number, box: HTMLElement): Promise<void> {
    let cursor = 0;
    const worker = async () => {
      while (cursor < messages.length) {
        const message = messages[cursor++];
        if (sequence !== this.renderSequence || this.disposed) return;
        const slot = findElementByDataValue(box, '[data-rim-image-slot]', 'rimImageSlot', message.id);
        if (!slot) continue;
        try {
          const storage = this.client.storage;
          if (!storage) return;
          const request = storage.from('chat-files').createSignedUrl(message.image_path || '', 1800);
          const result = await withTimeout(request, 5000, 'media_url_timeout');
          if (sequence !== this.renderSequence || this.disposed || !slot.isConnected) return;
          if (result?.error || !result?.data?.signedUrl) { slot.textContent = 'Вложение временно недоступно'; continue; }
          const image = this.document.createElement('img');
          image.className = 'message-image'; image.loading = 'lazy'; image.alt = 'Изображение';
          image.src = result.data.signedUrl; slot.replaceWith(image);
        } catch (error) {
          if (sequence !== this.renderSequence || this.disposed) return;
          if (slot.isConnected) slot.textContent = 'Не удалось загрузить изображение';
          this.logger?.warn?.('messages.media.hydration.failed', { messageId: message.id, message: rendererErrorMessage(error) });
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(3, messages.length) }, () => worker()));
    if (sequence === this.renderSequence && !this.disposed) this.#captureMessageOffsets(box);
  }

  dispose(): void {
    this.#closeSheet();
    this.disposed = true;
    this.renderSequence += 1;
    this.renderedMessageOffsets = new Map();
    this.#clearPointerGesture();
    this.boundRoot?.removeEventListener?.('click', this.clickHandler);
    this.boundRoot?.removeEventListener?.('pointerdown', this.pointerDownHandler);
    this.boundRoot?.removeEventListener?.('pointermove', this.pointerMoveHandler);
    this.boundRoot?.removeEventListener?.('pointerup', this.pointerUpHandler);
    this.boundRoot?.removeEventListener?.('pointercancel', this.pointerCancelHandler);
    this.boundRoot?.removeEventListener?.('contextmenu', this.contextMenuHandler);
    this.boundRoot = null;
  }
}

export function findElementByDataValue(root: ParentNode | null | undefined, selector: string, datasetKey: string, value: string | number | null | undefined): HTMLElement | null {
  if (!root?.querySelectorAll) return null;
  const expected = String(value ?? '');
  for (const element of root.querySelectorAll<HTMLElement>(selector)) {
    if (String(element?.dataset?.[datasetKey] ?? '') === expected) return element;
  }
  return null;
}
