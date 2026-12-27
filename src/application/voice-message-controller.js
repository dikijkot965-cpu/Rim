import { Err, Ok } from "../core/result.js";
import { encryptE2EMedia, E2E_MEDIA_MAX_BYTES } from "../security/e2e/media-crypto.js";
import { createClientMessageId } from "../domain/message.js";
class VoiceMessageController {
  client;
  e2eScopeRepository;
  e2eRuntime;
  e2eEncryptedMediaStorageEnabled;
  getUser;
  getActiveConversation;
  notify;
  reloadMessages;
  moveChatToTop;
  document;
  mediaDevices;
  MediaRecorderImpl;
  logger;
  recorder;
  recordStream;
  recordChunks;
  recordStart;
  recordBtn;
  preview;
  previewUrl;
  recordContext;
  sending;
  starting;
  startSequence;
  discardOnStop;
  disposed;
  constructor({
    client,
    e2eScopeRepository = null,
    e2eRuntime = null,
    e2eEncryptedMediaStorageEnabled = false,
    getUser,
    getActiveConversation,
    notify = () => {
    },
    reloadMessages = async () => {
    },
    moveChatToTop = null,
    documentRef = globalThis.document,
    mediaDevices = globalThis.navigator?.mediaDevices,
    MediaRecorderImpl = globalThis.MediaRecorder,
    logger = null
  } = {}) {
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
  ensureButton() {
    const doc = this.document;
    if (!doc) return null;
    const existing = doc.getElementById?.("rimVoiceBtn");
    if (existing) {
      this.recordBtn = existing;
      return existing;
    }
    if (this.disposed) return null;
    const input = doc.getElementById?.("messageInput");
    if (!input) return null;
    let button = doc.getElementById("rimReleaseVoiceBtn");
    if (button) {
      this.recordBtn = button;
      return button;
    }
    const composer = input.closest?.(".composer") || input.parentElement;
    button = doc.createElement("button");
    button.type = "button";
    button.id = "rimReleaseVoiceBtn";
    button.className = "rim-release-voice-btn";
    button.title = "\u0417\u0430\u043F\u0438\u0441\u0430\u0442\u044C \u0433\u043E\u043B\u043E\u0441\u043E\u0432\u043E\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435";
    button.setAttribute("aria-label", "\u0417\u0430\u043F\u0438\u0441\u0430\u0442\u044C \u0433\u043E\u043B\u043E\u0441\u043E\u0432\u043E\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435");
    button.textContent = "\u{1F399}";
    button.addEventListener("click", () => {
      void this.toggleRecording();
    });
    if (!composer?.appendChild) return null;
    const anchor = Array.from(composer.children || []).find((child) => child === input || child.contains?.(input));
    if (anchor?.parentNode === composer) composer.insertBefore(button, anchor);
    else composer.appendChild(button);
    this.recordBtn = button;
    return button;
  }
  setRecordingCancelButton(visible) {
    const doc = this.document;
    const existing = doc?.getElementById?.("rimVoiceCancelBtn");
    if (!visible) {
      existing?.remove?.();
      return null;
    }
    if (existing) return existing;
    const input = doc?.getElementById?.("messageInput");
    const composer = input?.closest?.(".composer") || input?.parentElement;
    if (!doc?.createElement || !composer?.appendChild) return null;
    const button = doc.createElement("button");
    button.type = "button";
    button.id = "rimVoiceCancelBtn";
    button.className = "action-btn rim-voice-cancel-recording";
    button.textContent = "\u041E\u0442\u043C\u0435\u043D\u0438\u0442\u044C \u0437\u0430\u043F\u0438\u0441\u044C";
    button.title = "\u041E\u0442\u043C\u0435\u043D\u0438\u0442\u044C \u0437\u0430\u043F\u0438\u0441\u044C \u0438 \u0443\u0434\u0430\u043B\u0438\u0442\u044C \u0435\u0451 \u0431\u0435\u0437 \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0438";
    button.setAttribute?.("aria-label", "\u041E\u0442\u043C\u0435\u043D\u0438\u0442\u044C \u0437\u0430\u043F\u0438\u0441\u044C \u0433\u043E\u043B\u043E\u0441\u043E\u0432\u043E\u0433\u043E \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F");
    button.addEventListener?.("click", () => this.cancelRecording());
    const sendButton = composer.querySelector?.(".send-btn");
    if (sendButton && sendButton.parentNode === composer && typeof composer.insertBefore === "function") {
      composer.insertBefore(button, sendButton);
    } else composer.appendChild(button);
    return button;
  }
  async toggleRecording() {
    if (this.disposed || this.sending || this.starting) return;
    if (this.recorder && this.recorder.state === "recording") {
      this.recorder.stop();
      return;
    }
    if (this.preview) {
      this.notify("\u0421\u043D\u0430\u0447\u0430\u043B\u0430 \u043E\u0442\u043F\u0440\u0430\u0432\u044C\u0442\u0435 \u0437\u0430\u043F\u0438\u0441\u0430\u043D\u043D\u043E\u0435 \u0433\u043E\u043B\u043E\u0441\u043E\u0432\u043E\u0435 \u0438\u043B\u0438 \u043E\u0442\u043C\u0435\u043D\u0438\u0442\u0435 \u0435\u0433\u043E.");
      return;
    }
    const mediaDevices = this.mediaDevices;
    const MediaRecorderImpl = this.MediaRecorderImpl;
    if (!mediaDevices?.getUserMedia || !MediaRecorderImpl) {
      this.notify("\u0417\u0430\u043F\u0438\u0441\u044C \u0433\u043E\u043B\u043E\u0441\u043E\u0432\u044B\u0445 \u043D\u0435 \u043F\u043E\u0434\u0434\u0435\u0440\u0436\u0438\u0432\u0430\u0435\u0442\u0441\u044F \u044D\u0442\u0438\u043C \u0431\u0440\u0430\u0443\u0437\u0435\u0440\u043E\u043C. \u041E\u0442\u043A\u0440\u043E\u0439 \u0420\u0418\u041C \u043F\u043E HTTPS \u0438 \u0440\u0430\u0437\u0440\u0435\u0448\u0438 \u0434\u043E\u0441\u0442\u0443\u043F \u043A \u043C\u0438\u043A\u0440\u043E\u0444\u043E\u043D\u0443.");
      return;
    }
    this.starting = true;
    const startSequence = ++this.startSequence;
    try {
      const contextUser = this.getUser?.();
      const contextConversation = this.getActiveConversation?.();
      if (!contextUser?.id || !contextConversation?.id) {
        this.starting = false;
        this.notify("\u0421\u043D\u0430\u0447\u0430\u043B\u0430 \u043E\u0442\u043A\u0440\u043E\u0439 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0443.");
        return;
      }
      this.recordContext = {
        userId: String(contextUser.id),
        conversationId: String(contextConversation.id)
      };
      this.setRecordingCancelButton(true);
      const stream = await mediaDevices.getUserMedia({ audio: true });
      if (this.disposed || startSequence !== this.startSequence) {
        stream?.getTracks?.().forEach((track) => track.stop());
        if (startSequence === this.startSequence) this.starting = false;
        return;
      }
      this.recordStream = stream;
      const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find((type) => MediaRecorderImpl.isTypeSupported?.(type)) || "";
      const recorder = new MediaRecorderImpl(stream, mime ? { mimeType: mime } : void 0);
      this.recorder = recorder;
      this.recordChunks = [];
      this.recordStart = Date.now();
      recorder.ondataavailable = (event) => {
        if (event.data?.size) this.recordChunks.push(event.data);
      };
      recorder.onerror = (event) => {
        const mediaEvent = event;
        this.logger?.warn?.("voice.recording.failed", { message: mediaEvent.error?.message || "MediaRecorder error" });
        this.notify("\u041E\u0448\u0438\u0431\u043A\u0430 \u0437\u0430\u043F\u0438\u0441\u0438 \u0433\u043E\u043B\u043E\u0441\u043E\u0432\u043E\u0433\u043E \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F.");
      };
      recorder.onstop = () => {
        const duration = Math.max(1, Math.round((Date.now() - this.recordStart) / 1e3));
        const blob = new Blob(this.recordChunks, { type: recorder.mimeType || mime || "audio/webm" });
        this.recordStream?.getTracks?.().forEach((track) => track.stop());
        this.recordStream = null;
        this.recorder = null;
        this.recordChunks = [];
        this.setRecordingCancelButton(false);
        this.recordBtn?.classList?.remove?.("recording");
        if (this.recordBtn) {
          this.recordBtn.textContent = "\u{1F399}";
          this.recordBtn.title = "\u0417\u0430\u043F\u0438\u0441\u0430\u0442\u044C \u0433\u043E\u043B\u043E\u0441\u043E\u0432\u043E\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435";
          this.recordBtn.setAttribute?.("aria-label", "\u0417\u0430\u043F\u0438\u0441\u0430\u0442\u044C \u0433\u043E\u043B\u043E\u0441\u043E\u0432\u043E\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435");
        }
        const discard = this.discardOnStop;
        this.discardOnStop = false;
        if (this.disposed || discard) {
          this.recordContext = null;
          return;
        }
        if (!blob.size) {
          this.recordContext = null;
          this.notify("\u0417\u0430\u043F\u0438\u0441\u044C \u043F\u0443\u0441\u0442\u0430. \u041F\u043E\u043F\u0440\u043E\u0431\u0443\u0439\u0442\u0435 \u0435\u0449\u0451 \u0440\u0430\u0437.");
          return;
        }
        this.preview = { blob, durationSeconds: duration };
        this.renderPreview();
        this.notify("\u0417\u0430\u043F\u0438\u0441\u044C \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0430. \u041F\u0440\u043E\u0441\u043B\u0443\u0448\u0430\u0439\u0442\u0435 \u0435\u0451 \u0438 \u043D\u0430\u0436\u043C\u0438\u0442\u0435 \xAB\u041E\u0442\u043F\u0440\u0430\u0432\u0438\u0442\u044C\xBB \u0438\u043B\u0438 \xAB\u041E\u0442\u043C\u0435\u043D\u0438\u0442\u044C\xBB.");
      };
      recorder.start(250);
      this.starting = false;
      this.recordBtn?.classList?.add?.("recording");
      if (this.recordBtn) {
        this.recordBtn.textContent = "\u25A0";
        this.recordBtn.title = "\u041E\u0441\u0442\u0430\u043D\u043E\u0432\u0438\u0442\u044C \u0437\u0430\u043F\u0438\u0441\u044C";
        this.recordBtn.setAttribute?.("aria-label", "\u041E\u0441\u0442\u0430\u043D\u043E\u0432\u0438\u0442\u044C \u0437\u0430\u043F\u0438\u0441\u044C \u0433\u043E\u043B\u043E\u0441\u043E\u0432\u043E\u0433\u043E \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F");
      }
      this.notify("\u0418\u0434\u0451\u0442 \u0437\u0430\u043F\u0438\u0441\u044C. \u041D\u0430\u0436\u043C\u0438\u0442\u0435 \u25A0 \u0434\u043B\u044F \u043F\u0440\u0435\u0434\u043F\u0440\u043E\u0441\u043B\u0443\u0448\u0438\u0432\u0430\u043D\u0438\u044F \u0438\u043B\u0438 \xAB\u041E\u0442\u043C\u0435\u043D\u0438\u0442\u044C \u0437\u0430\u043F\u0438\u0441\u044C\xBB \u0434\u043B\u044F \u0443\u0434\u0430\u043B\u0435\u043D\u0438\u044F.");
    } catch (error) {
      this.starting = false;
      this.recordStream?.getTracks?.().forEach((track) => track.stop());
      this.recordStream = null;
      this.recorder = null;
      this.recordContext = null;
      this.setRecordingCancelButton(false);
      if (this.disposed || startSequence !== this.startSequence) return;
      this.notify("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043D\u0430\u0447\u0430\u0442\u044C \u0437\u0430\u043F\u0438\u0441\u044C: " + errorMessage(error));
    }
  }
  renderPreview() {
    const doc = this.document;
    if (!doc || !this.preview) return null;
    doc.getElementById?.("rimVoicePreview")?.remove?.();
    const input = doc.getElementById?.("messageInput");
    const composer = input?.closest?.(".composer") || input?.parentElement || doc.querySelector?.(".composer");
    if (!composer) {
      this.notify("\u0417\u0430\u043F\u0438\u0441\u044C \u0433\u043E\u0442\u043E\u0432\u0430, \u043D\u043E \u043E\u0431\u043B\u0430\u0441\u0442\u044C \u043F\u0440\u0435\u0434\u043F\u0440\u043E\u0441\u043B\u0443\u0448\u0438\u0432\u0430\u043D\u0438\u044F \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u0430. \u0417\u0430\u043F\u0438\u0441\u044C \u0441\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u0430 \u0434\u043E \u0441\u043C\u0435\u043D\u044B \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438.");
      return null;
    }
    const panel = doc.createElement("section");
    panel.id = "rimVoicePreview";
    panel.className = "rim-voice-preview";
    panel.setAttribute?.("aria-label", "\u041F\u0440\u0435\u0434\u043F\u0440\u043E\u0441\u043B\u0443\u0448\u0438\u0432\u0430\u043D\u0438\u0435 \u0433\u043E\u043B\u043E\u0441\u043E\u0432\u043E\u0433\u043E \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F");
    const title = doc.createElement("div");
    title.className = "rim-voice-preview-title";
    title.textContent = "\u0413\u043E\u043B\u043E\u0441\u043E\u0432\u043E\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \xB7 " + this.preview.durationSeconds + " \u0441\u0435\u043A.";
    const audio = doc.createElement("audio");
    audio.controls = true;
    audio.preload = "metadata";
    try {
      this.previewUrl = globalThis.URL?.createObjectURL?.(this.preview.blob) || null;
      if (this.previewUrl) audio.src = this.previewUrl;
    } catch {
      this.previewUrl = null;
    }
    const actions = doc.createElement("div");
    actions.className = "rim-voice-preview-actions";
    const cancel = doc.createElement("button");
    cancel.type = "button";
    cancel.className = "action-btn";
    cancel.textContent = "\u041E\u0442\u043C\u0435\u043D\u0438\u0442\u044C";
    cancel.addEventListener("click", () => this.discardPreview());
    const send = doc.createElement("button");
    send.type = "button";
    send.className = "primary-btn";
    send.id = "rimVoiceSendPreview";
    send.textContent = "\u041E\u0442\u043F\u0440\u0430\u0432\u0438\u0442\u044C";
    send.addEventListener("click", () => {
      void this.sendPreview();
    });
    actions.append(cancel, send);
    panel.append(title, audio, actions);
    if (typeof composer.insertAdjacentElement === "function") composer.insertAdjacentElement("afterend", panel);
    else composer.appendChild?.(panel);
    return panel;
  }
  async sendPreview() {
    if (!this.preview || this.sending || this.disposed) return Err(new Error("\u041D\u0435\u0442 \u0433\u043E\u0442\u043E\u0432\u043E\u0439 \u0437\u0430\u043F\u0438\u0441\u0438 \u0434\u043B\u044F \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0438."));
    const userId = String(this.getUser?.()?.id || "");
    const conversationId = String(this.getActiveConversation?.()?.id || "");
    if (!this.recordContext || userId !== this.recordContext.userId || conversationId !== this.recordContext.conversationId) {
      const error = new Error("\u0412\u044B \u043F\u0435\u0440\u0435\u043A\u043B\u044E\u0447\u0438\u043B\u0438 \u0430\u043A\u043A\u0430\u0443\u043D\u0442 \u0438\u043B\u0438 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0443. \u042D\u0442\u0430 \u0437\u0430\u043F\u0438\u0441\u044C \u043D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0430 \u0432 \u0434\u0440\u0443\u0433\u043E\u0439 \u0447\u0430\u0442.");
      this.notify(error.message);
      return Err(error);
    }
    const button = this.document?.getElementById?.("rimVoiceSendPreview");
    if (button) {
      button.disabled = true;
      button.textContent = "\u041E\u0442\u043F\u0440\u0430\u0432\u043A\u0430\u2026";
    }
    const result = await this.send(this.preview.blob, this.preview.durationSeconds, this.recordContext);
    if (result.ok) {
      this.discardPreview();
      this.notify("\u0413\u043E\u043B\u043E\u0441\u043E\u0432\u043E\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u043E.");
    } else {
      if (button?.isConnected) {
        button.disabled = false;
        button.textContent = "\u041F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u044C \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0443";
      }
      this.notify(result.error?.message || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0442\u043F\u0440\u0430\u0432\u0438\u0442\u044C \u0433\u043E\u043B\u043E\u0441\u043E\u0432\u043E\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435. \u0417\u0430\u043F\u0438\u0441\u044C \u0441\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u0430 \u0434\u043B\u044F \u043F\u043E\u0432\u0442\u043E\u0440\u0430.");
    }
    return result;
  }
  cancelRecording() {
    if (this.disposed) return false;
    this.startSequence += 1;
    this.starting = false;
    if (this.recorder) {
      this.discardOnStop = true;
      if (this.recorder.state === "recording") {
        try {
          this.recorder.stop();
        } catch (error) {
          this.logger?.warn?.("voice.recording.cancel.failed", { message: errorMessage(error) });
          this.discardOnStop = false;
        }
      }
    } else {
      this.recordStream?.getTracks?.().forEach((track) => track.stop());
      this.recordStream = null;
      this.recordContext = null;
      this.setRecordingCancelButton(false);
      this.recordBtn?.classList?.remove?.("recording");
      if (this.recordBtn) {
        this.recordBtn.textContent = "\u{1F399}";
        this.recordBtn.title = "\u0417\u0430\u043F\u0438\u0441\u0430\u0442\u044C \u0433\u043E\u043B\u043E\u0441\u043E\u0432\u043E\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435";
        this.recordBtn.setAttribute?.("aria-label", "\u0417\u0430\u043F\u0438\u0441\u0430\u0442\u044C \u0433\u043E\u043B\u043E\u0441\u043E\u0432\u043E\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435");
      }
    }
    if (this.preview) this.discardPreview();
    this.notify("\u0417\u0430\u043F\u0438\u0441\u044C \u043E\u0442\u043C\u0435\u043D\u0435\u043D\u0430. \u0413\u043E\u043B\u043E\u0441\u043E\u0432\u043E\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u043D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u043E.");
    return true;
  }
  discardPreview() {
    this.document?.getElementById?.("rimVoicePreview")?.remove?.();
    if (this.previewUrl) {
      try {
        globalThis.URL?.revokeObjectURL?.(this.previewUrl);
      } catch {
      }
    }
    this.previewUrl = null;
    this.preview = null;
    this.recordContext = null;
  }
  async sendE2EVoice(blob, durationSeconds, { user, conversation, contextIsCurrent, abortForContextChange, scope }) {
    if (!this.e2eEncryptedMediaStorageEnabled) {
      this.sending = false;
      return Err(new Error("E2E-\u0433\u043E\u043B\u043E\u0441\u043E\u0432\u044B\u0435 \u0432\u0440\u0435\u043C\u0435\u043D\u043D\u043E \u043E\u0442\u043A\u043B\u044E\u0447\u0435\u043D\u044B \u0434\u043E \u0440\u0430\u0437\u0432\u0451\u0440\u0442\u044B\u0432\u0430\u043D\u0438\u044F Storage RLS-\u0437\u0430\u0449\u0438\u0442\u044B. \u0424\u0430\u0439\u043B \u043D\u0435 \u0437\u0430\u0433\u0440\u0443\u0436\u0435\u043D."));
    }
    const userId = String(user.id || "");
    const conversationId = String(conversation.id || "");
    const client = this.client;
    const runtime = this.e2eRuntime;
    const scopeRepository = this.e2eScopeRepository;
    let uploaded = false;
    let accepted = false;
    let plaintextBytes = null;
    let messageId = "";
    let path = "";
    try {
      messageId = createClientMessageId();
      path = userId + "/" + conversationId + "/e2e/" + messageId + ".bin";
      const isDirect = conversation.type === "direct";
      if (!runtime || (isDirect ? typeof runtime.sendDirect !== "function" : typeof runtime.sendGroup !== "function") || typeof runtime.isTransportReady !== "function" || !runtime.isTransportReady() || !client?.storage?.from) {
        throw new Error("\u0417\u0430\u0449\u0438\u0449\u0451\u043D\u043D\u0430\u044F \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0430 \u0433\u043E\u043B\u043E\u0441\u043E\u0432\u044B\u0445 \u043F\u043E\u043A\u0430 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u0430: Signal Relay \u043D\u0435 \u0433\u043E\u0442\u043E\u0432.");
      }
      let protectedScope = scope;
      let readiness = protectedScope.readiness;
      if (!readiness?.transportReady && Array.isArray(readiness?.missingUserIds) && readiness.missingUserIds.length === 0 && typeof runtime.startIncoming === "function") {
        await runtime.startIncoming();
        if (!runtime.isTransportReady()) throw new Error("Signal Relay \u043F\u043E\u043A\u0430 \u043D\u0435 \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0451\u043D.");
        if (!scopeRepository?.getScope) throw new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0431\u043D\u043E\u0432\u0438\u0442\u044C \u0441\u043E\u0441\u0442\u043E\u044F\u043D\u0438\u0435 E2E-\u0433\u0440\u0443\u043F\u043F\u044B.");
        const scopeInput = conversation.type === "direct" ? { type: "direct", id: conversation.id } : { type: "group", id: conversation.id, is_private: conversation.is_private === true };
        const refreshed = await scopeRepository.getScope(scopeInput, user.id);
        if (!refreshed.ok) throw refreshed.error || new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0431\u043D\u043E\u0432\u0438\u0442\u044C \u0441\u043E\u0441\u0442\u043E\u044F\u043D\u0438\u0435 E2E-\u0433\u0440\u0443\u043F\u043F\u044B.");
        protectedScope = refreshed.value;
        if (!protectedScope.enabled) throw new Error("E2E-\u0440\u0435\u0436\u0438\u043C \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F \u0432\u043E \u0432\u0440\u0435\u043C\u044F \u043F\u043E\u0434\u0433\u043E\u0442\u043E\u0432\u043A\u0438 \u0433\u043E\u043B\u043E\u0441\u043E\u0432\u043E\u0433\u043E \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F.");
        readiness = protectedScope.readiness;
      }
      if (!readiness?.ready && !readiness?.transportReady) {
        throw new Error(readiness?.reason || "\u0423\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u0438 \u0438\u043B\u0438 Signal Relay \u043F\u043E\u043A\u0430 \u043D\u0435 \u0433\u043E\u0442\u043E\u0432\u044B \u043A \u0437\u0430\u0449\u0438\u0449\u0451\u043D\u043D\u043E\u0439 \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0435.");
      }
      if (!runtime.isTransportReady()) throw new Error("Signal Relay \u043E\u0442\u043A\u043B\u044E\u0447\u0451\u043D. \u0413\u043E\u043B\u043E\u0441\u043E\u0432\u043E\u0435 \u043D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u043E.");
      if (isDirect && !protectedScope.peerUserId) throw new Error("\u041D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D \u0437\u0430\u0449\u0438\u0449\u0451\u043D\u043D\u044B\u0439 \u043C\u0430\u0440\u0448\u0440\u0443\u0442 \u043A \u0441\u043E\u0431\u0435\u0441\u0435\u0434\u043D\u0438\u043A\u0443.");
      if (!isDirect && (conversation.type !== "group" || !Array.isArray(protectedScope.memberUserIds))) {
        throw new Error("\u041D\u0435 \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0451\u043D \u0441\u043E\u0441\u0442\u0430\u0432 \u0437\u0430\u0449\u0438\u0449\u0451\u043D\u043D\u043E\u0439 \u0433\u0440\u0443\u043F\u043F\u044B.");
      }
      const mimeType = String(blob.type || "audio/webm").split(";")[0].trim().toLowerCase();
      if (!["audio/webm", "audio/ogg", "audio/mp4"].includes(mimeType)) {
        throw new Error("\u0424\u043E\u0440\u043C\u0430\u0442 \u0433\u043E\u043B\u043E\u0441\u043E\u0432\u043E\u0433\u043E \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F \u043D\u0435 \u043F\u043E\u0434\u0434\u0435\u0440\u0436\u0438\u0432\u0430\u0435\u0442\u0441\u044F E2E.");
      }
      if (Number(blob.size) > E2E_MEDIA_MAX_BYTES - 16) {
        throw new Error("\u0413\u043E\u043B\u043E\u0441\u043E\u0432\u043E\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u043F\u0440\u0435\u0432\u044B\u0448\u0430\u0435\u0442 \u043B\u0438\u043C\u0438\u0442 \u0437\u0430\u0448\u0438\u0444\u0440\u043E\u0432\u0430\u043D\u043D\u043E\u0433\u043E \u0432\u043B\u043E\u0436\u0435\u043D\u0438\u044F.");
      }
      plaintextBytes = new Uint8Array(await blob.arrayBuffer());
      const encrypted = await encryptE2EMedia(plaintextBytes, {
        userId,
        conversationId,
        messageId,
        mimeType,
        maxBytes: E2E_MEDIA_MAX_BYTES - 16
      });
      plaintextBytes.fill(0);
      plaintextBytes = null;
      const media = {
        ...encrypted.descriptor,
        messageId,
        senderId: userId,
        path,
        durationSeconds: Math.max(1, Math.min(3600, Number(durationSeconds) || 1))
      };
      const encryptedBlob = new Blob([encrypted.ciphertext], { type: "application/octet-stream" });
      encrypted.ciphertext.fill(0);
      if (!contextIsCurrent()) throw abortForContextChange();
      const upload = await client.storage.from("chat-files").upload(path, encryptedBlob, {
        contentType: "application/octet-stream",
        upsert: false
      });
      if (upload.error) throw upload.error;
      uploaded = true;
      if (!contextIsCurrent()) throw abortForContextChange();
      const options = {
        conversationId,
        scopeType: isDirect ? "direct" : "group",
        scopeEpoch: Number(protectedScope.scope?.e2e_epoch ?? 0),
        clientMessageId: messageId,
        media
      };
      const result = isDirect ? await runtime.sendDirect(protectedScope.peerUserId, "", options) : await runtime.sendGroup(protectedScope.memberUserIds, "", { ...options, scopeType: "group" });
      accepted = true;
      const stableId = String(result.messageId || result.localMessage?.messageId || userId + ":" + messageId);
      const record = {
        id: stableId,
        conversation_id: conversationId,
        sender_id: userId,
        body: "",
        created_at: (/* @__PURE__ */ new Date()).toISOString(),
        _rimE2E: true,
        _rimEncrypted: true,
        _rimLocalOnly: true,
        _rimE2EMedia: media
      };
      if (!contextIsCurrent()) {
        this.notify("\u0413\u043E\u043B\u043E\u0441\u043E\u0432\u043E\u0435 \u043F\u0440\u0438\u043D\u044F\u0442\u043E \u0437\u0430\u0449\u0438\u0449\u0451\u043D\u043D\u043E\u0439 \u0434\u043E\u0441\u0442\u0430\u0432\u043A\u043E\u0439, \u043D\u043E \u0430\u043A\u043A\u0430\u0443\u043D\u0442 \u0438\u043B\u0438 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0430 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0438\u0441\u044C. \u041D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u044F\u0439 \u0435\u0433\u043E \u043F\u043E\u0432\u0442\u043E\u0440\u043D\u043E.");
        return Ok(record);
      }
      try {
        await this.reloadMessages();
      } catch (error) {
        this.logger?.warn?.("voice.e2e.reload.failed", { message: errorMessage(error) });
        this.notify("\u0413\u043E\u043B\u043E\u0441\u043E\u0432\u043E\u0435 \u0443\u0436\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u043E, \u043D\u043E \u043E\u0431\u043D\u043E\u0432\u0438\u0442\u044C \u0441\u043F\u0438\u0441\u043E\u043A \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0439 \u043D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C. \u041D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u044F\u0439 \u0435\u0433\u043E \u043F\u043E\u0432\u0442\u043E\u0440\u043D\u043E.");
      }
      try {
        this.moveChatToTop?.(conversationId, record.created_at, "\u0413\u043E\u043B\u043E\u0441\u043E\u0432\u043E\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435");
      } catch (error) {
        this.logger?.warn?.("voice.e2e.moveChatToTop.failed", { message: errorMessage(error) });
      }
      if (result.localPersisted === false) this.notify("\u0413\u043E\u043B\u043E\u0441\u043E\u0432\u043E\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u043E, \u043D\u043E \u043B\u043E\u043A\u0430\u043B\u044C\u043D\u0430\u044F E2E-\u0438\u0441\u0442\u043E\u0440\u0438\u044F \u043D\u0435 \u0441\u043E\u0445\u0440\u0430\u043D\u0438\u043B\u0430\u0441\u044C. \u041D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u044F\u0439 \u0435\u0433\u043E \u043F\u043E\u0432\u0442\u043E\u0440\u043D\u043E.");
      const failed = Math.max(0, Number(result.failedRecipientCount || 0) || 0);
      if (!isDirect && failed > 0) this.notify("\u0413\u043E\u043B\u043E\u0441\u043E\u0432\u043E\u0435 \u0434\u043E\u0441\u0442\u0430\u0432\u043B\u0435\u043D\u043E \u043D\u0435 \u0432\u0441\u0435\u043C \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u0430\u043C: \u043E\u0448\u0438\u0431\u043E\u043A \u2014 " + failed + ". \u041D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u044F\u0439 \u0435\u0433\u043E \u043F\u043E\u0432\u0442\u043E\u0440\u043D\u043E.");
      return Ok(record);
    } catch (error) {
      if (uploaded && !accepted && client?.storage?.from) {
        try {
          const cleanup = await client.storage.from("chat-files").remove([path]);
          if (cleanup.error) this.logger?.warn?.("voice.e2e.upload_cleanup_failed", { message: cleanup.error.message });
        } catch (cleanupError) {
          this.logger?.warn?.("voice.e2e.upload_cleanup_failed", { message: errorMessage(cleanupError) });
        }
      }
      return Err(toError(error));
    } finally {
      plaintextBytes?.fill(0);
      this.sending = false;
    }
  }
  async send(blob, durationSeconds, expectedContext = null) {
    if (this.disposed || this.sending) return Err(new Error("\u041E\u0442\u043F\u0440\u0430\u0432\u043A\u0430 \u0443\u0436\u0435 \u0432\u044B\u043F\u043E\u043B\u043D\u044F\u0435\u0442\u0441\u044F."));
    const user = this.getUser?.();
    const conversation = this.getActiveConversation?.();
    if (!user?.id || !conversation?.id) {
      this.notify("\u0421\u043D\u0430\u0447\u0430\u043B\u0430 \u043E\u0442\u043A\u0440\u043E\u0439 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0443.");
      return Err(new Error("\u0421\u043D\u0430\u0447\u0430\u043B\u0430 \u043E\u0442\u043A\u0440\u043E\u0439 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0443."));
    }
    const userId = String(user.id);
    const conversationId = String(conversation.id);
    if (conversation.type !== "direct" && conversation.type !== "group") {
      return Err(new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u044C \u0442\u0438\u043F \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438. \u0413\u043E\u043B\u043E\u0441\u043E\u0432\u043E\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u043D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u043E; \u0444\u0430\u0439\u043B \u043D\u0435 \u0437\u0430\u0433\u0440\u0443\u0436\u0435\u043D."));
    }
    if (expectedContext && (String(expectedContext.userId) !== userId || String(expectedContext.conversationId) !== conversationId)) {
      return Err(new Error("\u0417\u0430\u043F\u0438\u0441\u044C \u043F\u0440\u0438\u043D\u0430\u0434\u043B\u0435\u0436\u0438\u0442 \u0434\u0440\u0443\u0433\u043E\u0439 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0435. \u041E\u043D\u0430 \u043D\u0435 \u0431\u0443\u0434\u0435\u0442 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0430 \u0432 \u0442\u0435\u043A\u0443\u0449\u0438\u0439 \u0447\u0430\u0442."));
    }
    const contextIsCurrent = () => String(this.getUser?.()?.id || "") === userId && String(this.getActiveConversation?.()?.id || "") === conversationId;
    const abortForContextChange = () => new Error("\u0410\u043A\u043A\u0430\u0443\u043D\u0442 \u0438\u043B\u0438 \u043E\u0442\u043A\u0440\u044B\u0442\u0430\u044F \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0430 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0438\u0441\u044C \u0432\u043E \u0432\u0440\u0435\u043C\u044F \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0438 \u0433\u043E\u043B\u043E\u0441\u043E\u0432\u043E\u0433\u043E \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F.");
    this.sending = true;
    try {
      const scopeRepository = this.e2eScopeRepository;
      if (!scopeRepository?.getScope) {
        return Err(new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u0440\u043E\u0432\u0435\u0440\u0438\u0442\u044C E2E-\u0440\u0435\u0436\u0438\u043C \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438. \u041E\u0442\u043F\u0440\u0430\u0432\u043A\u0430 \u0433\u043E\u043B\u043E\u0441\u043E\u0432\u043E\u0433\u043E \u0437\u0430\u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u0430\u043D\u0430; \u0444\u0430\u0439\u043B \u043D\u0435 \u0437\u0430\u0433\u0440\u0443\u0436\u0435\u043D."));
      }
      if (conversation.type === "group" && typeof conversation.is_private !== "boolean") {
        return Err(new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u044C \u043F\u0440\u0438\u0432\u0430\u0442\u043D\u043E\u0441\u0442\u044C \u0433\u0440\u0443\u043F\u043F\u044B. \u0413\u043E\u043B\u043E\u0441\u043E\u0432\u043E\u0439 \u0444\u0430\u0439\u043B \u043D\u0435 \u0437\u0430\u0433\u0440\u0443\u0436\u0435\u043D."));
      }
      const scopeInput = conversation.type === "direct" ? { type: "direct", id: conversation.id } : { type: "group", id: conversation.id, is_private: conversation.is_private === true };
      const scope = await scopeRepository.getScope(scopeInput, user.id);
      if (!contextIsCurrent()) return Err(abortForContextChange());
      if (!scope.ok) return Err(scope.error || new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u0440\u043E\u0432\u0435\u0440\u0438\u0442\u044C E2E-\u0440\u0435\u0436\u0438\u043C \u0433\u043E\u043B\u043E\u0441\u043E\u0432\u043E\u0433\u043E \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F."));
      if (typeof scope.value?.enabled !== "boolean") {
        return Err(new Error("\u0421\u043E\u0441\u0442\u043E\u044F\u043D\u0438\u0435 E2E \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438 \u043D\u0435 \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0435\u043D\u043E. \u0413\u043E\u043B\u043E\u0441\u043E\u0432\u043E\u0439 \u0444\u0430\u0439\u043B \u043D\u0435 \u0437\u0430\u0433\u0440\u0443\u0436\u0435\u043D."));
      }
      if (scope.value.enabled) {
        return await this.sendE2EVoice(blob, durationSeconds, {
          user,
          conversation,
          contextIsCurrent,
          abortForContextChange,
          scope: scope.value
        });
      }
      if (scope.value.pendingActivation === true) {
        return Err(new Error("\u041F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0430 \u043E\u0436\u0438\u0434\u0430\u0435\u0442 \u0430\u043A\u0442\u0438\u0432\u0430\u0446\u0438\u0438 E2E. \u0413\u043E\u043B\u043E\u0441\u043E\u0432\u043E\u0439 \u0444\u0430\u0439\u043B \u043D\u0435 \u0437\u0430\u0433\u0440\u0443\u0436\u0435\u043D."));
      }
      if (!contextIsCurrent()) return Err(abortForContextChange());
      const client = this.client;
      if (!client?.storage?.from || typeof client.from !== "function") {
        return Err(new Error("\u0425\u0440\u0430\u043D\u0438\u043B\u0438\u0449\u0435 \u0433\u043E\u043B\u043E\u0441\u043E\u0432\u044B\u0445 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0439 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u043E. \u0424\u0430\u0439\u043B \u043D\u0435 \u0437\u0430\u0433\u0440\u0443\u0436\u0435\u043D."));
      }
      const clientMessageId = createClientMessageId();
      const id = String(clientMessageId);
      const ext = String(blob.type || "").includes("mp4") ? "m4a" : "webm";
      const path = userId + "/" + conversationId + "/" + id + "." + ext;
      const mime = blob.type || "audio/webm";
      let uploaded = false;
      let insertedMessageId = null;
      let attachmentInserted = false;
      try {
        const { error: uploadError } = await client.storage.from("chat-files").upload(path, blob, {
          contentType: mime,
          upsert: false
        });
        if (uploadError) throw uploadError;
        uploaded = true;
        if (!contextIsCurrent()) throw abortForContextChange();
        const { data: message, error: messageError } = await client.from("chat_messages").insert({
          conversation_id: conversationId,
          sender_id: userId,
          body: "",
          client_message_id: clientMessageId
        }).select("id,created_at").single();
        if (messageError) throw messageError;
        if (!message?.id) throw new Error("\u0411\u0430\u0437\u0430 \u0434\u0430\u043D\u043D\u044B\u0445 \u043D\u0435 \u0432\u0435\u0440\u043D\u0443\u043B\u0430 \u0438\u0434\u0435\u043D\u0442\u0438\u0444\u0438\u043A\u0430\u0442\u043E\u0440 \u0433\u043E\u043B\u043E\u0441\u043E\u0432\u043E\u0433\u043E \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F.");
        insertedMessageId = message.id;
        if (!contextIsCurrent()) throw abortForContextChange();
        const { error: attachmentError } = await client.from("chat_message_attachments").insert({
          message_id: message.id,
          storage_path: path,
          file_name: "\u0413\u043E\u043B\u043E\u0441\u043E\u0432\u043E\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435." + ext,
          mime_type: mime,
          media_kind: "voice",
          byte_size: blob.size,
          duration_seconds: durationSeconds
        });
        if (attachmentError) throw attachmentError;
        attachmentInserted = true;
        const { error: voiceError } = await client.from("chat_voice_messages").insert({
          conversation_id: conversationId,
          sender_id: userId,
          storage_path: path,
          duration_seconds: durationSeconds,
          waveform: []
        });
        if (voiceError) this.logger?.warn?.("voice.metadata.insert.failed", { message: voiceError.message });
        if (!contextIsCurrent()) {
          this.notify("\u0413\u043E\u043B\u043E\u0441\u043E\u0432\u043E\u0435 \u0443\u0436\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u043E \u0432 \u0438\u0441\u0445\u043E\u0434\u043D\u0443\u044E \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0443. \u0422\u0435\u043A\u0443\u0449\u0438\u0439 \u0447\u0430\u0442 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F; \u043D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u044F\u0439 \u0435\u0433\u043E \u043F\u043E\u0432\u0442\u043E\u0440\u043D\u043E.");
          return Ok(message);
        }
        try {
          await this.reloadMessages();
        } catch (error) {
          this.logger?.warn?.("voice.reload.failed", { message: errorMessage(error) });
          this.notify("\u0413\u043E\u043B\u043E\u0441\u043E\u0432\u043E\u0435 \u0443\u0436\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u043E, \u043D\u043E \u043E\u0431\u043D\u043E\u0432\u0438\u0442\u044C \u0441\u043F\u0438\u0441\u043E\u043A \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0439 \u043D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C. \u041D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u044F\u0439 \u0435\u0433\u043E \u043F\u043E\u0432\u0442\u043E\u0440\u043D\u043E.");
        }
        try {
          this.moveChatToTop?.(conversationId, message.created_at, "\u0413\u043E\u043B\u043E\u0441\u043E\u0432\u043E\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435");
        } catch (error) {
          this.logger?.warn?.("voice.moveChatToTop.failed", { message: errorMessage(error) });
        }
        return Ok(message);
      } catch (error) {
        if (uploaded && !attachmentInserted) {
          if (insertedMessageId !== null) {
            try {
              await client.from("chat_messages").delete().eq("id", insertedMessageId).eq("sender_id", userId);
            } catch (cleanupError) {
              this.logger?.warn?.("voice.message.rollback_failed", { message: errorMessage(cleanupError) });
            }
          }
          try {
            const cleanup = await client.storage.from("chat-files").remove([path]);
            if (cleanup.error) this.logger?.warn?.("voice.upload_cleanup_failed", { message: cleanup.error.message });
          } catch (cleanupError) {
            this.logger?.warn?.("voice.upload_cleanup_failed", { message: errorMessage(cleanupError) });
          }
        }
        throw error;
      }
    } catch (error) {
      this.notify("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0442\u043F\u0440\u0430\u0432\u0438\u0442\u044C \u0433\u043E\u043B\u043E\u0441\u043E\u0432\u043E\u0435: " + errorMessage(error));
      return Err(toError(error));
    } finally {
      this.sending = false;
    }
  }
  dispose() {
    this.disposed = true;
    this.startSequence += 1;
    this.starting = false;
    this.setRecordingCancelButton(false);
    try {
      if (this.recorder && this.recorder.state === "recording") this.recorder.stop();
    } catch {
    }
    this.recordStream?.getTracks?.().forEach((track) => track.stop());
    this.recordStream = null;
    this.recorder = null;
    this.discardPreview();
  }
}
function toError(error) {
  return error instanceof Error ? error : new Error(String(error));
}
function errorMessage(error) {
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && error !== null && "message" in error) return String(error.message || error);
  return String(error);
}
export {
  VoiceMessageController
};
##[group]Run node --test tests/feed-post-command-service.test.js
[36;1mnode --test tests/feed-post-command-service.test.js[0m
shell: /usr/bin/bash -e {0}
##[endgroup]
TAP version 13
# Subtest: feed publisher persists through feed_posts and refreshes the live feed
ok 1 - feed publisher persists through feed_posts and refreshes the live feed
  ---
  duration_ms: 3.520966
  ...
# Subtest: feed publisher refuses guest and empty submissions without database writes
ok 2 - feed publisher refuses guest and empty submissions without database writes
  ---
  duration_ms: 0.333109
  ...
# Subtest: feed publisher reports backend errors and releases the submit lock
ok 3 - feed publisher reports backend errors and releases the submit lock
  ---
  duration_ms: 0.397808
  ...
# Subtest: feed publisher serializes concurrent submissions
ok 4 - feed publisher serializes concurrent submissions
  ---
  duration_ms: 0.422213
  ...
# Subtest: failed attachment upload rolls back only media created by this attempt
ok 5 - failed attachment upload rolls back only media created by this attempt
  ---
  duration_ms: 2.825936
  ...
# Subtest: committed feed publication survives notification, composer, renderer and logger failures
ok 6 - committed feed publication survives notification, composer, renderer and logger failures
  ---
  duration_ms: 0.499677
  ...
# Subtest: feed publisher enforces configured finite per-file upload limits before storage writes
ok 7 - feed publisher enforces configured finite per-file upload limits before storage writes
  ---
  duration_ms: 0.586909
  ...
# Subtest: feed publisher falls back to the safe default for non-finite upload limits
ok 8 - feed publisher falls back to the safe default for non-finite upload limits
  ---
  duration_ms: 0.502623
  ...
1..8
# tests 8
# suites 0
# pass 8
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 68.189132
