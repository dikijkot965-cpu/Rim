/**
 * Typed composition boundary for Lite Writer, Favorites and the local music workspace.
 * Browser-global routes remain compatibility adapters; feature behavior stays in its owners.
 */
import { FavoritesWorkspace, type FavoritesClient, type FavoritesLogger } from '../features/favorites-workspace.ts';
// @ts-expect-error Legacy feature implementation remains JavaScript-only; this module owns its typed composition port.
import { LiteWriterWorkspace } from '../features/lite-writer.js';
// @ts-expect-error Legacy feature implementation remains JavaScript-only; this module owns its typed composition port.
import { LocalMusicLibrary } from '../features/local-music.js';
import { bindOwnedGlobal, type GlobalLeaseTarget } from '../core/global-lease.ts';

export interface FeaturesSurfaceUser {
  readonly id: string | number;
}

export interface FeaturesSurfaceMessage {
  readonly id: string | number;
  readonly body?: string | null;
  readonly conversation_id?: string | number | null;
  readonly sender_id?: string | number | null;
  readonly created_at?: string | null;
  readonly [key: string]: unknown;
}

export interface FeaturesSurfaceLogger {
  info?(event: string, details?: unknown): void;
  warn?(event: string, details?: unknown): void;
  error?(event: string, details?: unknown): void;
}

export interface FeaturesSurfaceConversationList {
  touchFavoritesActivity?(): void;
  ensureFavoritesRow?(): void;
}

export interface FeaturesSurfaceLifecycle {
  add?(dispose: () => unknown): unknown;
}

interface LiteWriterWorkspacePort {
  readonly root: HTMLElement | null;
  open(): Promise<void>;
  save(): Promise<void>;
  newDocument(): Promise<void>;
  select(id: string | number): Promise<void>;
  back(): Promise<void>;
  closeForNavigation(): Promise<void>;
  dispose(): Promise<void>;
}

interface LocalMusicLibraryPort {
  readonly root: HTMLElement;
  render?(): Promise<unknown>;
  addFiles(files: FileList): Promise<unknown>;
  dispose?(): void;
}

export interface FeaturesSurfaceWindow extends Window, GlobalLeaseTarget {
  loadMusic?: () => Promise<boolean>;
  rimOpenMusic?: () => Promise<boolean>;
  uploadMusic?: () => Promise<void>;
  rimOpenWriter?: () => Promise<void>;
  rimSaveDocument?: () => unknown;
  rimNewDocument?: () => unknown;
  rimSelectDocument?: (id: string | number) => unknown;
  rimWriterBack?: () => unknown;
  openFavorites?: () => Promise<void>;
  rimSaveMessageToFavorites?: (id: string | number) => Promise<void>;
  toast?: (message: string) => unknown;
  __RIM_FEATURES_SURFACE_OWNED?: boolean;
}

type FeaturesSurfaceRouteKey =
  | 'loadMusic'
  | 'rimOpenMusic'
  | 'uploadMusic'
  | 'rimOpenWriter'
  | 'rimSaveDocument'
  | 'rimNewDocument'
  | 'rimSelectDocument'
  | 'rimWriterBack'
  | 'openFavorites'
  | 'rimSaveMessageToFavorites';

export interface FeaturesSurfaceOptions {
  readonly client?: unknown;
  readonly getUser?: () => FeaturesSurfaceUser | null | undefined;
  readonly getMessages?: () => readonly FeaturesSurfaceMessage[] | null | undefined;
  readonly conversationList?: FeaturesSurfaceConversationList | null;
  readonly logger?: FeaturesSurfaceLogger | null;
  readonly lifecycle?: FeaturesSurfaceLifecycle | null;
  readonly documentRef?: Document;
  readonly windowRef?: FeaturesSurfaceWindow;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error ?? 'Неизвестная ошибка');
}

export function bindFeaturesSurface({
  client,
  getUser,
  getMessages,
  conversationList,
  logger,
  lifecycle,
  documentRef = globalThis.document,
  windowRef = globalThis.window as unknown as FeaturesSurfaceWindow
}: FeaturesSurfaceOptions = {}) {
  const win = windowRef;
  const doc = documentRef;
  const routeCleanups: Array<() => void> = [];
  const bindRoute = <K extends FeaturesSurfaceRouteKey>(key: K, handler: NonNullable<FeaturesSurfaceWindow[K]>): void => {
    routeCleanups.push(bindOwnedGlobal(win, key, handler));
  };

  const writer = new LiteWriterWorkspace({ db: client, getUser, logger }) as unknown as LiteWriterWorkspacePort;
  const musicRoot = doc.createElement('div');
  musicRoot.id = 'rimLocalMusicRoot';
  // Claim the section during composition, before the first navigation paint.
  // This prevents the retired server-rendered music screen from flashing.
  const musicSection = doc.getElementById('musicSection');
  if (musicSection) musicSection.replaceChildren(musicRoot);
  else doc.body.append(musicRoot);
  const music = new LocalMusicLibrary({ root: musicRoot, logger, client, getUser }) as unknown as LocalMusicLibraryPort;

  const loadMusic = async (): Promise<boolean> => {
    try {
      // Mount modular player into music section if present.
      const section = doc.getElementById('musicSection');
      if (section && music.root && !section.contains(music.root)) {
        // Replace the obsolete server-rendered music form/list atomically.
        // The modular library is the sole owner of this section.
        section.replaceChildren(music.root);
      }
      await music.render?.();
      return true;
    } catch (error) {
      logger?.warn?.('music.open.failed', { message: errorMessage(error) });
      const panel = doc.createElement('section');
      panel.className = 'rim-music-open-error';
      panel.setAttribute('role', 'alert');
      panel.style.cssText = 'min-height:220px;display:grid;align-content:center;justify-items:center;gap:10px;padding:24px;text-align:center';
      const title = doc.createElement('h2');
      title.textContent = 'Музыка временно недоступна';
      const detail = doc.createElement('p');
      detail.textContent = errorMessage(error).slice(0, 240);
      const retry = doc.createElement('button');
      retry.type = 'button';
      retry.className = 'action-btn';
      retry.textContent = 'Повторить загрузку';
      retry.addEventListener('click', () => { void win.loadMusic?.(); });
      panel.append(title, detail, retry);
      music.root?.replaceChildren?.(panel);
      return false;
    }
  };
  bindRoute('loadMusic', loadMusic);
  bindRoute('rimOpenMusic', loadMusic);
  const uploadMusic = async (): Promise<void> => {
    try {
      const input = doc.createElement('input');
      input.type = 'file';
      input.accept = 'audio/*,.mp3,.m4a,.ogg,.wav,.flac,.aac';
      input.multiple = true;
      input.onchange = async () => {
        try {
          const files = input.files;
          if (files?.length) await music.addFiles(files);
        } catch (error) {
          win.toast?.(errorMessage(error));
        }
      };
      input.click();
    } catch (error) {
      logger?.warn?.('music.upload.failed', error);
    }
  };
  bindRoute('uploadMusic', uploadMusic);

  const favorites = new FavoritesWorkspace({
    db: client as FavoritesClient | null | undefined,
    getUser,
    writer: () => win.rimOpenWriter?.(),
    logger: logger as FavoritesLogger | null | undefined
  });

  const openWriter = async (): Promise<void> => {
    try {
      await writer.open();
    } catch (error) {
      logger?.error?.('writer.open.failed', error);
      win.alert?.(`Не удалось открыть Lite Writer: ${errorMessage(error)}`);
    }
  };
  bindRoute('rimOpenWriter', openWriter);
  bindRoute('rimSaveDocument', () => writer.save());
  bindRoute('rimNewDocument', () => writer.newDocument());
  bindRoute('rimSelectDocument', id => writer.select(id));
  bindRoute('rimWriterBack', () => writer.back());

  const openFavorites = async (): Promise<void> => {
    if (writer.root?.isConnected) await writer.closeForNavigation();
    favorites.mount();
  };
  bindRoute('openFavorites', openFavorites);

  const saveMessageToFavorites = async (id: string | number): Promise<void> => {
    const messages = getMessages?.() || [];
    const message = messages.find(item => String(item.id) === String(id));
    if (!message) {
      win.alert?.('Сообщение не найдено в текущей переписке.');
      return;
    }
    const saved = await favorites.saveMessage(message);
    if (!saved) return;
    try {
      conversationList?.touchFavoritesActivity?.();
      conversationList?.ensureFavoritesRow?.();
    } catch {
      // Favorites persistence has already completed; list decoration is best-effort.
    }
  };
  bindRoute('rimSaveMessageToFavorites', saveMessageToFavorites);

  // Favorite stars are no longer injected under every bubble (gray squares).
  // Save-to-favorites lives in the message action sheet instead.

  // NavigationSectionController owns tab switching and invokes win.loadMusic.
  // Avoid a second capture-phase render, which caused the legacy UI to flash.

  routeCleanups.push(bindOwnedGlobal(win, '__RIM_FEATURES_SURFACE_OWNED', true));
  lifecycle?.add?.(async () => {
    // A surface teardown must not leave the full-screen Favorites overlay
    // attached to the document after its routes and owners have been released.
    favorites.close({ restoreChatList: false });
    try {
      await writer.dispose();
    } catch (error) {
      logger?.warn?.('writer.dispose.failed', { message: errorMessage(error) });
    }
    try {
      music.dispose?.();
    } catch (error) {
      logger?.warn?.('music.dispose.failed', { message: errorMessage(error) });
    }
    musicRoot.remove?.();
    for (const cleanup of routeCleanups.reverse()) cleanup();
  });

  logger?.info?.('composition.featuresSurface.bound', {});
  return { favorites, writer, music };
}
