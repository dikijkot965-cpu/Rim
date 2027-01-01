import { bindOwnedGlobal, type GlobalLeaseTarget } from '../core/global-lease.ts';

export interface NavigationSectionWindow extends Window {
  currentSection?: string;
  renderFeedList?: () => unknown;
  rimLoadFeedTopics?: () => unknown;
  showSection?: (section: unknown) => void;
}
export interface NavigationSectionLogger {
  warn?: (event: string, context?: Record<string, unknown>) => void;
}
export interface NavigationSectionOptions {
  readonly documentRef?: Document;
  readonly windowRef?: NavigationSectionWindow;
  readonly loadChannels?: () => unknown;
  readonly loadMusic?: () => unknown;
  readonly logger?: NavigationSectionLogger | null;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
function invokeSafely(operation: (() => unknown) | undefined, logger: NavigationSectionLogger | null, event: string): void {
  try {
    const result = operation?.();
    if (result && typeof (result as PromiseLike<unknown>).then === 'function') {
      void Promise.resolve(result).catch(error => {
        logger?.warn?.(event, { message: errorMessage(error) });
      });
    }
  } catch (error: unknown) {
    logger?.warn?.(event, { message: errorMessage(error) });
  }
}

/** Owns primary tab visibility and safely dispatches section loading effects. */
export class NavigationSectionController {
  readonly document: Document;
  readonly window: NavigationSectionWindow;
  readonly loadChannels: (() => unknown) | undefined;
  readonly loadMusic: (() => unknown) | undefined;
  readonly logger: NavigationSectionLogger | null;
  private globalCleanup: (() => void) | null = null;

  constructor({
    documentRef = globalThis.document,
    windowRef = globalThis.window,
    loadChannels = async () => {},
    loadMusic = async () => {},
    logger = null
  }: NavigationSectionOptions = {}) {
    this.document = documentRef;
    this.window = windowRef;
    this.loadChannels = loadChannels;
    this.loadMusic = loadMusic;
    this.logger = logger;
  }

  show(section: unknown): void {
    const doc = this.document;
    const win = this.window;
    const requested = String(section || 'chats');
    const name = ['chats', 'feed', 'channels', 'music'].includes(requested) ? requested : 'chats';
    try { win.currentSection = name; } catch { /* optional host state */ }
    const createButton = doc.getElementById('rimCreateHandle');
    const createFab = doc.getElementById('rimCreateFab');
    if (createButton) createButton.hidden = name !== 'chats';
    if (createFab) createFab.hidden = name !== 'chats';

    for (const id of ['moreSection', 'toolsSection']) {
      const element = doc.getElementById(id);
      if (element) {
        element.classList.add('hidden');
        element.style.display = 'none';
      }
    }
    for (const id of ['tabMoreFull', 'tabToolsFull']) {
      const tab = doc.getElementById(id);
      tab?.classList.remove('selected');
      tab?.removeAttribute('aria-current');
    }

    for (const key of ['chats', 'feed', 'channels', 'music']) {
      const sectionElement = doc.getElementById(`${key}Section`);
      if (!sectionElement) continue;
      const active = key === name;
      sectionElement.classList.toggle('hidden', !active);
      sectionElement.style.display = key === 'chats' || key === 'feed'
        ? (active ? 'flex' : 'none')
        : (active ? '' : 'none');
      const tabId = `tab${key.charAt(0).toUpperCase()}${key.slice(1)}`;
      const tab = doc.getElementById(tabId);
      tab?.classList.toggle('selected', active);
      if (active) tab?.setAttribute('aria-current', 'page');
      else tab?.removeAttribute('aria-current');
    }

    try {
      doc.getElementById('app')?.classList.remove('rim-chat-focus');
      doc.getElementById('chatWindow')?.classList.remove('open', 'mobile-active');
    } catch { /* shell may be partially mounted */ }

    if (name === 'feed') {
      invokeSafely(() => win.renderFeedList?.(), this.logger, 'section.feed.render');
      invokeSafely(() => win.rimLoadFeedTopics?.(), this.logger, 'section.feed.topics');
    }
    if (name === 'channels') invokeSafely(this.loadChannels, this.logger, 'section.channels.load');
    if (name === 'music') invokeSafely(this.loadMusic, this.logger, 'section.music.load');
  }

  bindGlobals(): void {
    const win = this.window;
    if (this.globalCleanup) return;
    this.globalCleanup = bindOwnedGlobal(win as unknown as GlobalLeaseTarget, 'showSection', (section: unknown) => this.show(section));
  }

  dispose(): void {
    this.globalCleanup?.();
    this.globalCleanup = null;
  }
}
