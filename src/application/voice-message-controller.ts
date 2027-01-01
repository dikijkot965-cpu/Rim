import { Err, Ok } from '../core/result.js';
import { encryptE2EMedia, E2E_MEDIA_MAX_BYTES } from '../security/e2e/media-crypto.js';
import { createClientMessageId } from '../domain/message.js';

import type { Result } from '../core/result.js';
import type { E2EMediaDescriptor } from '../security/e2e/media-crypto.js';

type VoiceId = string | number;

export interface VoiceUser {
  readonly id: VoiceId;
}

export interface VoiceConversation {
  readonly id: VoiceId;
  readonly type: string;
  readonly is_private?: boolean;
}

export interface VoiceRecordContext {
  readonly userId: string;
  readonly conversationId: string;
}

export interface VoiceDatabaseError extends Error {
  readonly code?: string;
}

export interface VoiceQueryResult<T = unknown> {
  readonly data: T | null;
  readonly error: VoiceDatabaseError | null;
}

export interface VoiceMessageRow {
  readonly id: VoiceId;
  readonly created_at: string;
  readonly [key: string]: unknown;
}

export interface VoiceQueryBuilder extends PromiseLike<VoiceQueryResult> {
  insert(payload: Record<string, unknown>): VoiceQueryBuilder;
  select(columns: string): VoiceQueryBuilder;
  single(): Promise<VoiceQueryResult<VoiceMessageRow>>;
  delete(): VoiceQueryBuilder;
  update(values: Record<string, unknown>): VoiceQueryBuilder;
  maybeSingle(): Promise<VoiceQueryResult<VoiceMessageRow>>;
  eq(column: string, value: unknown): VoiceQueryBuilder;
}

export interface VoiceStorageBucket {
  upload(path: string, body: Blob, options: { contentType: string; upsert: boolean }): Promise<{ readonly error: VoiceDatabaseError | null }>;
  remove(paths: readonly string[]): Promise<{ readonly error: VoiceDatabaseError | null }>;
}

export interface VoiceMessageClient {
  from(table: string): VoiceQueryBuilder;
  storage?: { from(bucket: string): VoiceStorageBucket };
}

export interface VoiceE2EReadiness {
  readonly ready?: boolean;
  readonly transportReady?: boolean;
  readonly missingUserIds?: readonly string[];
  readonly reason?: string;
}

export interface VoiceProtectedScope {
  readonly enabled: boolean;
  readonly pendingActivation?: boolean;
  readonly readiness?: VoiceE2EReadiness;
  readonly peerUserId?: string;
  readonly memberUserIds?: readonly string[];
  readonly scope?: { readonly e2e_epoch?: number };
}

export type VoiceE2EScopeInput =
  | { readonly type: 'direct'; readonly id: VoiceId }
  | { readonly type: 'group'; readonly id: VoiceId; readonly is_private: boolean };

export interface VoiceE2EScopeRepository {
  getScope(input: VoiceE2EScopeInput, userId: VoiceId): Promise<Result<VoiceProtectedScope, Error>>;
}

export interface VoiceEncryptedMediaDescriptor extends E2EMediaDescriptor {
  readonly messageId: string;
  readonly senderId: string;
  readonly path: string;
  readonly durationSeconds: number;
}

export interface VoiceE2ESendOptions {
  readonly conversationId: string;
  readonly scopeType: 'direct' | 'group';
  readonly scopeEpoch: number;
  readonly clientMessageId: string;
  readonly media: VoiceEncryptedMediaDescriptor;
}

export interface VoiceE2ESendResult {
  readonly messageId?: string;
  readonly localMessage?: { readonly messageId?: string };
  readonly localPersisted?: boolean;
  readonly failedRecipientCount?: number;
}

export interface VoiceE2ERuntime {
  isTransportReady?: () => boolean;
  startIncoming?: () => Promise<void>;
  sendDirect?: (peerUserId: string, body: string, options: VoiceE2ESendOptions) => Promise<VoiceE2ESendResult>;
  sendGroup?: (memberUserIds: readonly string[], body: string, options: VoiceE2ESendOptions & { readonly scopeType: 'group' }) => Promise<VoiceE2ESendResult>;
}

export interface VoiceMessageRecord extends VoiceMessageRow {
  readonly conversation_id?: string;
  readonly sender_id?: string;
  readonly body?: string;
  readonly _rimE2E?: boolean;
  readonly _rimEncrypted?: boolean;
  readonly _rimLocalOnly?: boolean;
  readonly _rimE2EMedia?: VoiceEncryptedMediaDescriptor;
}

export interface VoiceLogger {
  warn?: (event: string, details?: Record<string, unknown>) => void;
}

export interface VoiceMessageControllerOptions {
  readonly client?: VoiceMessageClient | null;
  readonly e2eScopeRepository?: VoiceE2EScopeRepository | null;
  readonly e2eRuntime?: VoiceE2ERuntime | null;
  readonly e2eEncryptedMediaStorageEnabled?: boolean;
  readonly getUser?: () => VoiceUser | null | undefined;
  readonly getActiveConversation?: () => VoiceConversation | null | undefined;
  readonly notify?: (message: string) => void;
  readonly reloadMessages?: () => Promise<void>;
  readonly moveChatToTop?: ((conversationId: string, createdAt: string, preview: string) => void) | null;
  readonly documentRef?: Document | null;
  readonly mediaDevices?: Pick<MediaDevices, 'getUserMedia'> | null;
  readonly MediaRecorderImpl?: typeof MediaRecorder | null;
  readonly logger?: VoiceLogger | null;
}

interface VoiceE2EVoiceContext {
  readonly user: VoiceUser;
  readonly conversation: VoiceConversation;
  readonly contextIsCurrent: () => boolean;
  readonly abortForContextChange: () => Error;
  readonly scope: VoiceProtectedScope;
}

type VoiceSendResult = Result<VoiceMessageRecord, Error>;

/**
 * Owns voice-message recording UI and upload/send pipeline.
 * Keeps existing button id/classes for CSS compatibility.
 */
export class VoiceMessageController {
  client: VoiceMessageClient | null | undefined;
  e2eScopeRepository: VoiceE2EScopeRepository | null | undefined;
  e2eRuntime: VoiceE2ERuntime | null | undefined;
  e2eEncryptedMediaStorageEnabled: boolean;
  getUser: (() => VoiceUser | null | undefined) | undefined;
  getActiveConversation: (() => VoiceConversation | null | undefined) | undefined;
  notify: (message: string) => void;
  reloadMessages: () => Promise<void>;
  moveChatToTop: ((conversationId: string, createdAt: string, preview: string) => void) | null | undefined;
  document: Document | null;
  mediaDevices: Pick<MediaDevices, 'getUserMedia'> | null | undefined;
  MediaRecorderImpl: typeof MediaRecorder | null | undefined;
  logger: VoiceLogger | null | undefined;
  recorder: MediaRecorder | null;
  recordStream: MediaStream | null;
  recordChunks: BlobPart[];
  recordStart: number;
  recordBtn: HTMLElement | null;
  preview: { readonly blob: Blob; readonly durationSeconds: number } | null;
  previewUrl: string | null;
  recordContext: VoiceRecordContext | null;
  sending: boolean;
  starting: boolean;
  startSequence: number;
  discardOnStop: boolean;
  disposed: boolean;
  constructor({
    client,
    e2eScopeRepository = null,
    e2eRuntime = null,
    e2eEncryptedMediaStorageEnabled = false,
    getUser,
    getActiveConversation,
    notify = () => {},
    reloadMessages = async () => {},
    moveChatToTop = null as VoiceMessageControllerOptions['moveChatToTop'],
    documentRef = globalThis.document,
    mediaDevices = globalThis.navigator?.mediaDevices,
    MediaRecorderImpl = globalThis.MediaRecorder,
    logger = null
  }: VoiceMessageControllerOptions = {}) {
    this.client = client;
    this.e2eScopeRepository = e2eScopeRepository;
    this.e2eRuntime = e2eRuntime;
    this.e2eEncryptedMediaStorageEnabled = e2eEncryptedMediaStorageEnabled === true;
    this.getUser = getUser;
    this.getActiveConversation = getActiveConversation;
    this.notify = notify;
    this.reloadMessages = reloadMessages;
    this.moveChatToTop = moveChatToTop;
    this.document = documentRef;
    this.mediaDevices = mediaDevices;
    this.MediaRecorderImpl = MediaRecorderImpl;
    this.logger = logger;

    this.recorder = null;
    this.recordStream = null;
    this.recordChunks = [];
    this.recordStart = 0;
    this.recordBtn = null;
    this.preview = null;
    this.previewUrl = null;
    this.recordContext = null;
    this.sending = false;
    this.starting = false;
    this.startSequence = 0;
    this.discardOnStop = false;
    this.disposed = false;
  }

  #notify(message: string): void {
    try {
      this.notify(message);
    } catch (error) {
      this.logger?.warn?.('voice.notify.failed', { message: errorMessage(error) });
    }
  }

  ensureButton(): HTMLElement | null {
    // Prefer the single composer mic control to avoid duplicate gray buttons.
    const doc = this.document;
    if (!doc) return null;
    const existing = doc.getElementById?.('rimVoiceBtn');
    if (existing) {
      // The shared composer controller owns the existing mic button's click
      // listener and routes it through window.rimStartVoiceMessage. Keep this
      // controller responsible only for its recording state and presentation.
      this.recordBtn = existing;
      return existing;
    }

    if (this.disposed) return null;
    const input = doc.getElementById?.('messageInput');
    if (!input) return null;
    let button = doc.getElementById('rimReleaseVoiceBtn') as HTMLButtonElement | null;
    if (button) {
      this.recordBtn = button;
      return button;
    }
    const composer = input.closest?.('.composer') || input.parentElement;
    button = doc.createElement('button');
    button.type = 'button';
    button.id = 'rimReleaseVoiceBtn';
    button.className = 'rim-release-voice-btn';
    button.title = 'Записать голосовое сообщение';
    button.setAttribute('aria-label', 'Записать голосовое сообщение');
    button.textContent = '🎙';
    button.addEventListener('click', () => { void this.toggleRecording(); });
    if (!composer?.appendChild) return null;
    // The input can be nested inside a wrapper, not a direct composer child.
    // Use the direct child containing it as the insertion anchor.
    const anchor = Array.from(composer.children || [])
      .find(child => child === input || child.contains?.(input));
    if (anchor?.parentNode === composer) composer.insertBefore(button, anchor);
    else composer.appendChild(button);
    this.recordBtn = button;
    return button;
  }

  setRecordingCancelButton(visible: boolean): HTMLElement | null {
    const doc = this.document;
    const existing = doc?.getElementById?.('rimVoiceCancelBtn');
    if (!visible) {
      existing?.remove?.();
      return null;
    }
    if (existing) return existing;
    const input = doc?.getElementById?.('messageInput');
    const composer = input?.closest?.('.composer') || input?.parentElement;
    if (!doc?.createElement || !composer?.appendChild) return null;
    const button = doc.createElement('button');
    button.type = 'button';
    button.id = 'rimVoiceCancelBtn';
    button.className = 'action-btn rim-voice-cancel-recording';
    button.textContent = 'Отменить запись';
    button.title = 'Отменить запись и удалить её без отправки';
    button.setAttribute?.('aria-label', 'Отменить запись голосового сообщения');
    button.addEventListener?.('click', () => this.cancelRecording());
    const sendButton = composer.querySelector?.('.send-btn');
    if (sendButton && sendButton.parentNode === composer && typeof composer.insertBefore === 'function') {
      composer.insertBefore(button, sendButton);
    } else composer.appendChild(button);
    return button;
  }

  async toggleRecording(): Promise<void> {
    if (this.disposed || this.sending || this.starting) return;
    if (this.recorder && this.recorder.state === 'recording') {
      this.recorder.stop();
      return;
    }
    if (this.preview) {
      this.#notify('Сначала отправьте записанное голосовое или отмените его.');
      return;
    }
    const mediaDevices = this.mediaDevices;
    const MediaRecorderImpl = this.MediaRecorderImpl;
    if (!mediaDevices?.getUserMedia || !MediaRecorderImpl) {
      this.#notify('Запись голосовых не поддерживается этим браузером. Открой РИМ по HTTPS и разреши доступ к микрофону.');
      return;
    }

    this.starting = true;
    const startSequence = ++this.startSequence;
    try {
      const contextUser = this.getUser?.();
      const contextConversation = this.getActiveConversation?.();
      if (!contextUser?.id || !contextConversation?.id) {
        this.starting = false;
        this.#notify('Сначала открой переписку.');
        return;
      }
      this.recordContext = {
        userId: String(contextUser.id),
        conversationId: String(contextConversation.id)
      };
      this.setRecordingCancelButton(true);
      const stream = await mediaDevices.getUserMedia({ audio: true });
      // Permission prompts are asynchronous. If the user cancelled while the
      // prompt was open, never resurrect the recorder when it eventually resolves.
      if (this.disposed || startSequence !== this.startSequence) {
        stream?.getTracks?.().forEach(track => track.stop());
        if (startSequence === this.startSequence) this.starting = false;
        return;
      }
      this.recordStream = stream;
      const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']
        .find(type => MediaRecorderImpl.isTypeSupported?.(type)) || '';
      const recorder = new MediaRecorderImpl(stream, mime ? { mimeType: mime } : undefined);
      this.recorder = recorder;
      this.recordChunks = [];
      this.recordStart = Date.now();
      recorder.ondataavailable = event => {
        if (event.data?.size) this.recordChunks.push(event.data);
      };
      recorder.onerror = event => {
        const mediaEvent = event as Event & { error?: { message?: string } };
        this.logger?.warn?.('voice.recording.failed', { message: mediaEvent.error?.message || 'MediaRecorder error' });
        this.#notify('Ошибка записи голосового сообщения.');
      };
      recorder.onstop = () => {
        const duration = Math.max(1, Math.round((Date.now() - this.recordStart) / 1000));
        const blob = new Blob(this.recordChunks, { type: recorder.mimeType || mime || 'audio/webm' });
        this.recordStream?.getTracks?.().forEach(track => track.stop());
        this.recordStream = null;
        this.recorder = null;
        this.recordChunks = [];
        this.setRecordingCancelButton(false);
        this.recordBtn?.classList?.remove?.('recording');
        if (this.recordBtn) {
          this.recordBtn.textContent = '🎙';
          this.recordBtn.title = 'Записать голосовое сообщение';
          this.recordBtn.setAttribute?.('aria-label', 'Записать голосовое сообщение');
        }
        const discard = this.discardOnStop;
        this.discardOnStop = false;
        if (this.disposed || discard) {
          this.recordContext = null;
          return;
        }
        if (!blob.size) {
          this.recordContext = null;
          this.#notify('Запись пуста. Попробуйте ещё раз.');
          return;
        }
        this.preview = { blob, durationSeconds: duration };
        this.renderPreview();
        this.#notify('Запись остановлена. Прослушайте её и нажмите «Отправить» или «Отменить».');
      };
      recorder.start(250);
      this.starting = false;
      this.recordBtn?.classList?.add?.('recording');
      if (this.recordBtn) {
        this.recordBtn.textContent = '■';
        this.recordBtn.title = 'Остановить запись';
        this.recordBtn.setAttribute?.('aria-label', 'Остановить запись голосового сообщения');
      }
      this.#notify('Идёт запись. Нажмите ■ для предпрослушивания или «Отменить запись» для удаления.');
    } catch (error) {
      this.starting = false;
      this.recordStream?.getTracks?.().forEach(track => track.stop());
      this.recordStream = null;
      this.recorder = null;
      this.recordContext = null;
      this.setRecordingCancelButton(false);
      if (this.disposed || startSequence !== this.startSequence) return;
      this.#notify('Не удалось начать запись: ' + errorMessage(error));
    }
  }

  renderPreview(): HTMLElement | null {
    const doc = this.document;
    if (!doc || !this.preview) return null;
    doc.getElementById?.('rimVoicePreview')?.remove?.();
    const input = doc.getElementById?.('messageInput');
    const composer = input?.closest?.('.composer') || input?.parentElement || doc.querySelector?.('.composer');
    if (!composer) {
      this.#notify('Запись готова, но область предпрослушивания не найдена. Запись сохранена до смены переписки.');
      return null;
    }
    const panel = doc.createElement('section');
    panel.id = 'rimVoicePreview';
    panel.className = 'rim-voice-preview';
    panel.setAttribute?.('aria-label', 'Предпрослушивание голосового сообщения');
    const title = doc.createElement('div');
    title.className = 'rim-voice-preview-title';
    title.textContent = 'Голосовое сообщение · ' + this.preview.durationSeconds + ' сек.';
    const audio = doc.createElement('audio');
    audio.controls = true;
    audio.preload = 'metadata';
    try {
      this.previewUrl = globalThis.URL?.createObjectURL?.(this.preview.blob) || null;
      if (this.previewUrl) audio.src = this.previewUrl;
    } catch { this.previewUrl = null; }
    const actions = doc.createElement('div');
    actions.className = 'rim-voice-preview-actions';
    const cancel = doc.createElement('button');
    cancel.type = 'button';
    cancel.className = 'action-btn';
    cancel.textContent = 'Отменить';
    cancel.addEventListener('click', () => this.discardPreview());
    const send = doc.createElement('button');
    send.type = 'button';
    send.className = 'primary-btn';
    send.id = 'rimVoiceSendPreview';
    send.textContent = 'Отправить';
    send.addEventListener('click', () => { void this.sendPreview(); });
    actions.append(cancel, send);
    panel.append(title, audio, actions);
    if (typeof composer.insertAdjacentElement === 'function') composer.insertAdjacentElement('afterend', panel);
    else composer.appendChild?.(panel);
    return panel;
  }

  async sendPreview(): Promise<VoiceSendResult> {
    if (!this.preview || this.sending || this.disposed) return Err(new Error('Нет готовой записи для отправки.'));
    const userId = String(this.getUser?.()?.id || '');
    const conversationId = String(this.getActiveConversation?.()?.id || '');
    if (!this.recordContext || userId !== this.recordContext.userId || conversationId !== this.recordContext.conversationId) {
      const error = new Error('Вы переключили аккаунт или переписку. Эта запись не отправлена в другой чат.');
      this.#notify(error.message);
      return Err(error);
    }
    const button = this.document?.getElementById?.('rimVoiceSendPreview') as HTMLButtonElement | null;
    if (button) { button.disabled = true; button.textContent = 'Отправка…'; }
    const result = await this.send(this.preview.blob, this.preview.durationSeconds, this.recordContext);
    if (result.ok) {
      try {
        this.discardPreview();
      } catch (error) {
        this.logger?.warn?.('voice.preview.cleanup.failed', { message: errorMessage(error) });
      }
      this.#notify('Голосовое сообщение отправлено.');
    } else {
      if (button?.isConnected) { button.disabled = false; button.textContent = 'Повторить отправку'; }
      this.#notify(result.error?.message || 'Не удалось отправить голосовое сообщение. Запись сохранена для повтора.');
    }
    return result;
  }

  cancelRecording(): boolean {
    if (this.disposed) return false;
    // Invalidate a pending getUserMedia() request before releasing resources.
    this.startSequence += 1;
    this.starting = false;
    if (this.recorder) {
      // MediaRecorder changes state to "inactive" before dispatching onstop.
      // Keep the discard intent until that callback consumes the final chunk.
      this.discardOnStop = true;
      if (this.recorder.state === 'recording') {
        try { this.recorder.stop(); } catch (error) {
          this.logger?.warn?.('voice.recording.cancel.failed', { message: errorMessage(error) });
          this.discardOnStop = false;
        }
      }
    } else {
      this.recordStream?.getTracks?.().forEach(track => track.stop());
      this.recordStream = null;
      this.recordContext = null;
      this.setRecordingCancelButton(false);
      this.recordBtn?.classList?.remove?.('recording');
      if (this.recordBtn) {
        this.recordBtn.textContent = '🎙';
        this.recordBtn.title = 'Записать голосовое сообщение';
        this.recordBtn.setAttribute?.('aria-label', 'Записать голосовое сообщение');
      }
    }
    if (this.preview) this.discardPreview();
    this.#notify('Запись отменена. Голосовое сообщение не отправлено.');
    return true;
  }

  discardPreview(): void {
    this.document?.getElementById?.('rimVoicePreview')?.remove?.();
    if (this.previewUrl) {
      try { globalThis.URL?.revokeObjectURL?.(this.previewUrl); } catch { /* ignore */ }
    }
    this.previewUrl = null;
    this.preview = null;
    this.recordContext = null;
  }

  async sendE2EVoice(blob: Blob, durationSeconds: number, { user, conversation, contextIsCurrent, abortForContextChange, scope }: VoiceE2EVoiceContext): Promise<VoiceSendResult> {
    if (!this.e2eEncryptedMediaStorageEnabled) {
      this.sending = false;
      return Err(new Error('E2E-голосовые временно отключены до развёртывания Storage RLS-защиты. Файл не загружен.'));
    }
    const userId = String(user.id || '');
    const conversationId = String(conversation.id || '');
    const client = this.client;
    const runtime = this.e2eRuntime;
    const scopeRepository = this.e2eScopeRepository;
    let uploaded = false;
    let accepted = false;
    let plaintextBytes: Uint8Array | null = null;
    let messageId = '';
    let path = '';

    try {
      // Generate the secure identifier inside the guarded try/finally. A missing
      // crypto provider must never leave the send lock stuck.
      messageId = createClientMessageId();
      path = userId + '/' + conversationId + '/e2e/' + messageId + '.bin';
      const isDirect = conversation.type === 'direct';
      if (!runtime || (isDirect ? typeof runtime.sendDirect !== 'function' : typeof runtime.sendGroup !== 'function') ||
          typeof runtime.isTransportReady !== 'function' || !runtime.isTransportReady() ||
          !client?.storage?.from) {
        throw new Error('Защищённая отправка голосовых пока недоступна: Signal Relay не готов.');
      }

      let protectedScope = scope;
      let readiness = protectedScope.readiness;
      if (!readiness?.transportReady && Array.isArray(readiness?.missingUserIds) &&
          readiness.missingUserIds.length === 0 && typeof runtime.startIncoming === 'function') {
        await runtime.startIncoming();
        if (!runtime.isTransportReady()) throw new Error('Signal Relay пока не подключён.');
        if (!scopeRepository?.getScope) throw new Error('Не удалось обновить состояние E2E-группы.');
        const scopeInput: VoiceE2EScopeInput = conversation.type === 'direct'
          ? { type: 'direct', id: conversation.id }
          : { type: 'group', id: conversation.id, is_private: conversation.is_private === true };
        const refreshed = await scopeRepository.getScope(scopeInput, user.id);
        if (!refreshed.ok) throw refreshed.error || new Error('Не удалось обновить состояние E2E-группы.');
        protectedScope = refreshed.value;
        if (!protectedScope.enabled) throw new Error('E2E-режим изменился во время подготовки голосового сообщения.');
        readiness = protectedScope.readiness;
      }
      if (!readiness?.ready && !readiness?.transportReady) {
        throw new Error(readiness?.reason || 'Участники или Signal Relay пока не готовы к защищённой отправке.');
      }
      if (!runtime.isTransportReady()) throw new Error('Signal Relay отключён. Голосовое не отправлено.');
      if (isDirect && !protectedScope.peerUserId) throw new Error('Не найден защищённый маршрут к собеседнику.');
      if (!isDirect && (conversation.type !== 'group' || !Array.isArray(protectedScope.memberUserIds))) {
        throw new Error('Не подтверждён состав защищённой группы.');
      }

      const mimeType = String(blob.type || 'audio/webm').split(';')[0].trim().toLowerCase();
      if (!['audio/webm', 'audio/ogg', 'audio/mp4'].includes(mimeType)) {
        throw new Error('Формат голосового сообщения не поддерживается E2E.');
      }
      if (Number(blob.size) > E2E_MEDIA_MAX_BYTES - 16) {
        throw new Error('Голосовое сообщение превышает лимит зашифрованного вложения.');
      }

      plaintextBytes = new Uint8Array(await blob.arrayBuffer());
      const encrypted = await encryptE2EMedia(plaintextBytes, {
        userId, conversationId, messageId, mimeType, maxBytes: E2E_MEDIA_MAX_BYTES - 16
      });
      plaintextBytes.fill(0);
      plaintextBytes = null;

      const media: VoiceEncryptedMediaDescriptor = {
        ...encrypted.descriptor,
        messageId,
        senderId: userId,
        path,
        durationSeconds: Math.max(1, Math.min(3600, Number(durationSeconds) || 1))
      };
      const encryptedBlob = new Blob([encrypted.ciphertext as BlobPart], { type: 'application/octet-stream' });
      encrypted.ciphertext.fill(0);
      if (!contextIsCurrent()) throw abortForContextChange();

      const upload = await client.storage.from('chat-files').upload(path, encryptedBlob, {
        contentType: 'application/octet-stream',
        upsert: false
      });
      if (upload.error) throw upload.error;
      uploaded = true;
      if (!contextIsCurrent()) throw abortForContextChange();

      const options: VoiceE2ESendOptions = {
        conversationId,
        scopeType: isDirect ? 'direct' : 'group',
        scopeEpoch: Number(protectedScope.scope?.e2e_epoch ?? 0),
        clientMessageId: messageId,
        media
      };
      const result = isDirect
        ? await runtime.sendDirect!(protectedScope.peerUserId!, '', options)
        : await runtime.sendGroup!(protectedScope.memberUserIds!, '', { ...options, scopeType: 'group' });
      accepted = true;

      const stableId = String(result.messageId || result.localMessage?.messageId || userId + ':' + messageId);
      const record: VoiceMessageRecord = {
        id: stableId,
        conversation_id: conversationId,
        sender_id: userId,
        body: '',
        created_at: new Date().toISOString(),
        _rimE2E: true,
        _rimEncrypted: true,
        _rimLocalOnly: true,
        _rimE2EMedia: media
      };
      if (!contextIsCurrent()) {
        this.#notify('Голосовое принято защищённой доставкой, но аккаунт или переписка изменились. Не отправляй его повторно.');
        return Ok(record);
      }
      try {
        await this.reloadMessages();
      } catch (error) {
        this.logger?.warn?.('voice.e2e.reload.failed', { message: errorMessage(error) });
        this.#notify('Голосовое уже отправлено, но обновить список сообщений не удалось. Не отправляй его повторно.');
      }
      try {
        this.moveChatToTop?.(conversationId, record.created_at, 'Голосовое сообщение');
      } catch (error) {
        this.logger?.warn?.('voice.e2e.moveChatToTop.failed', { message: errorMessage(error) });
      }
      if (result.localPersisted === false) this.#notify('Голосовое отправлено, но локальная E2E-история не сохранилась. Не отправляй его повторно.');
      const failed = Math.max(0, Number(result.failedRecipientCount || 0) || 0);
      if (!isDirect && failed > 0) this.#notify('Голосовое доставлено не всем участникам: ошибок — ' + failed + '. Не отправляй его повторно.');
      return Ok(record);
    } catch (error) {
      if (uploaded && !accepted && client?.storage?.from) {
        try {
          const cleanup = await client.storage.from('chat-files').remove([path]);
          if (cleanup.error) this.logger?.warn?.('voice.e2e.upload_cleanup_failed', { message: cleanup.error.message });
        } catch (cleanupError) {
          this.logger?.warn?.('voice.e2e.upload_cleanup_failed', { message: errorMessage(cleanupError) });
        }
      }
      return Err(toError(error));
    } finally {
      plaintextBytes?.fill(0);
      this.sending = false;
    }
  }

  async send(blob: Blob, durationSeconds: number, expectedContext: VoiceRecordContext | null = null): Promise<VoiceSendResult> {
    if (this.disposed || this.sending) return Err(new Error('Отправка уже выполняется.'));
    const user = this.getUser?.();
    const conversation = this.getActiveConversation?.();
    if (!user?.id || !conversation?.id) {
      this.#notify('Сначала открой переписку.');
      return Err(new Error('Сначала открой переписку.'));
    }

    const userId = String(user.id);
    const conversationId = String(conversation.id);
    if (conversation.type !== 'direct' && conversation.type !== 'group') {
      return Err(new Error('Не удалось подтвердить тип переписки. Голосовое сообщение не отправлено; файл не загружен.'));
    }
    if (expectedContext && (String(expectedContext.userId) !== userId || String(expectedContext.conversationId) !== conversationId)) {
      return Err(new Error('Запись принадлежит другой переписке. Она не будет отправлена в текущий чат.'));
    }
    const contextIsCurrent = () => String(this.getUser?.()?.id || '') === userId
      && String(this.getActiveConversation?.()?.id || '') === conversationId;
    const abortForContextChange = () => new Error('Аккаунт или открытая переписка изменились во время отправки голосового сообщения.');

    this.sending = true;
    try {
      const scopeRepository = this.e2eScopeRepository;
      if (!scopeRepository?.getScope) {
        return Err(new Error('Не удалось проверить E2E-режим переписки. Отправка голосового заблокирована; файл не загружен.'));
      }
      if (conversation.type === 'group' && typeof conversation.is_private !== 'boolean') {
        return Err(new Error('Не удалось подтвердить приватность группы. Голосовой файл не загружен.'));
      }

      const scopeInput: VoiceE2EScopeInput = conversation.type === 'direct'
        ? { type: 'direct', id: conversation.id }
        : { type: 'group', id: conversation.id, is_private: conversation.is_private === true };
      const scope = await scopeRepository.getScope(scopeInput, user.id);
      if (!contextIsCurrent()) return Err(abortForContextChange());
      if (!scope.ok) return Err(scope.error || new Error('Не удалось проверить E2E-режим голосового сообщения.'));
      if (typeof scope.value?.enabled !== 'boolean') {
        return Err(new Error('Состояние E2E переписки не подтверждено. Голосовой файл не загружен.'));
      }
      if (scope.value.enabled) {
        return await this.sendE2EVoice(blob, durationSeconds, {
          user, conversation, contextIsCurrent, abortForContextChange, scope: scope.value
        });
      }
      if (scope.value.pendingActivation === true) {
        return Err(new Error('Переписка ожидает активации E2E. Голосовой файл не загружен.'));
      }
      if (!contextIsCurrent()) return Err(abortForContextChange());

      const client = this.client;
      if (!client?.storage?.from || typeof client.from !== 'function') {
        return Err(new Error('Хранилище голосовых сообщений недоступно. Файл не загружен.'));
      }

      // Generate the stable, cryptographically secure message id before any
      // upload. Never leave an orphaned Storage object if WebCrypto is absent.
      const clientMessageId = createClientMessageId();
      const id = String(clientMessageId);
      const ext = String(blob.type || '').includes('mp4') ? 'm4a' : 'webm';
      const path = userId + '/' + conversationId + '/' + id + '.' + ext;
      const mime = blob.type || 'audio/webm';
      let uploaded = false;
      let insertedMessageId: VoiceId | null = null;
      let attachmentInserted = false;

      try {
        const { error: uploadError } = await client.storage.from('chat-files').upload(path, blob, {
          contentType: mime,
          upsert: false
        });
        if (uploadError) throw uploadError;
        uploaded = true;
        if (!contextIsCurrent()) throw abortForContextChange();

        const { data: message, error: messageError } = await client
          .from('chat_messages')
          .insert({
            conversation_id: conversationId,
            sender_id: userId,
            body: '',
            client_message_id: clientMessageId
          })
          .select('id,created_at')
          .single();
        if (messageError) throw messageError;
        if (!message?.id) throw new Error('База данных не вернула идентификатор голосового сообщения.');
        insertedMessageId = message.id;
        if (!contextIsCurrent()) throw abortForContextChange();

        const { error: attachmentError } = await client.from('chat_message_attachments').insert({
          message_id: message.id,
          storage_path: path,
          file_name: 'Голосовое сообщение.' + ext,
          mime_type: mime,
          media_kind: 'voice',
          byte_size: blob.size,
          duration_seconds: durationSeconds
        });
        if (attachmentError) throw attachmentError;
        attachmentInserted = true;

        try {
          const { error: voiceError } = await client.from('chat_voice_messages').insert({
            conversation_id: conversationId,
            sender_id: userId,
            storage_path: path,
            duration_seconds: durationSeconds,
            waveform: []
          });
          if (voiceError) this.logger?.warn?.('voice.metadata.insert.failed', { message: voiceError.message });
        } catch (error) {
          // The message and attachment are already committed. Metadata failure
          // is non-fatal and must not invite the user to send a duplicate.
          this.logger?.warn?.('voice.metadata.insert.failed', { message: errorMessage(error) });
        }

        // Once the message and attachment rows are committed, a later context
        // switch or UI refresh failure must not be reported as a send failure:
        // the user must not be encouraged to submit a duplicate.
        if (!contextIsCurrent()) {
          this.#notify('Голосовое уже отправлено в исходную переписку. Текущий чат изменился; не отправляй его повторно.');
          return Ok(message);
        }
        try {
          await this.reloadMessages();
        } catch (error) {
          this.logger?.warn?.('voice.reload.failed', { message: errorMessage(error) });
          this.#notify('Голосовое уже отправлено, но обновить список сообщений не удалось. Не отправляй его повторно.');
        }
        try {
          this.moveChatToTop?.(conversationId, message.created_at, 'Голосовое сообщение');
        } catch (error) {
          this.logger?.warn?.('voice.moveChatToTop.failed', { message: errorMessage(error) });
        }
        return Ok(message);
      } catch (error) {
        if (uploaded && !attachmentInserted) {
          let messageCleanupSucceeded = insertedMessageId === null;
          if (insertedMessageId !== null) {
            try {
              const rollback = await client.from('chat_messages')
                .update({ deleted_at: new Date().toISOString() })
                .eq('id', insertedMessageId)
                .eq('sender_id', userId)
                .select('id')
                .maybeSingle();
              if (rollback.error) throw rollback.error;
              if (!rollback.data || String(rollback.data.id) !== String(insertedMessageId)) {
                throw new Error('Voice message rollback did not confirm the tombstone.');
              }
              messageCleanupSucceeded = true;
            } catch (cleanupError) {
              this.logger?.warn?.('voice.message.rollback_failed', { message: errorMessage(cleanupError) });
            }
          }
          // Do not remove the object if the message tombstone could not be
          // confirmed: a partially committed message may still reference it.
          if (messageCleanupSucceeded) {
            try {
              const cleanup = await client.storage.from('chat-files').remove([path]);
              if (cleanup.error) this.logger?.warn?.('voice.upload_cleanup_failed', { message: cleanup.error.message });
            } catch (cleanupError) {
              this.logger?.warn?.('voice.upload_cleanup_failed', { message: errorMessage(cleanupError) });
            }
          }
        }
        throw error;
      }
    } catch (error) {
      this.#notify('Не удалось отправить голосовое: ' + errorMessage(error));
      return Err(toError(error));
    } finally {
      this.sending = false;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.startSequence += 1;
    this.starting = false;
    this.setRecordingCancelButton(false);
    try { if (this.recorder && this.recorder.state === 'recording') this.recorder.stop(); } catch { /* ignore */ }
    this.recordStream?.getTracks?.().forEach(track => track.stop());
    this.recordStream = null;
    this.recorder = null;
    this.discardPreview();
  }
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error) return String(error.message || error);
  return String(error);
}
