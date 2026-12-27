/**
 * Owns the product tabbar's final navigation entries and their lifecycle.
 * The controller is safe to start repeatedly and can be disposed/restarted.
 */
export interface TabbarWindow extends Window {
  openMorePage?: () => void;
  openMore?: () => void;
  openToolsPage?: () => void;
  openTools?: () => void;
}
export interface TabbarControllerOptions {
  readonly documentRef?: Document;
  readonly windowRef?: TabbarWindow;
  readonly observerFactory?: typeof MutationObserver;
}
export class TabbarController {
  private readonly document: Document;
  private readonly window: TabbarWindow;
  private readonly observerFactory: typeof MutationObserver | undefined;
  private observer: MutationObserver | null = null;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private styleEl: HTMLStyleElement | null = null;
  private started = false;
  private readonly onLoad = (): void => { this.install(); };

  constructor({
    documentRef = globalThis.document,
    windowRef = globalThis.window,
    observerFactory = globalThis.MutationObserver
  }: TabbarControllerOptions = {}) {
    this.document = documentRef;
    this.window = windowRef;
    this.observerFactory = observerFactory;
  }

  private makeButton(id: string, label: string, handler: () => void): HTMLButtonElement {
    const doc = this.document;
    let el = doc.getElementById(id) as HTMLButtonElement | null;
    if (!el) {
      el = doc.createElement('button');
      el.type = 'button';
      el.id = id;
      el.className = 'action-btn';
      el.textContent = label;
    }
    el.onclick = handler;
    return el;
  }

  install(): boolean {
    const doc = this.document;
    const win = this.window;
    const bar = doc.querySelector<HTMLElement>('.tabbar');
    if (!bar) return false;

    doc.getElementById('tabMore')?.remove();
    doc.getElementById('tabLocalSuite')?.remove();

    // Visual order: Чаты · Каналы · Музыка · Ещё · Инструменты
    const more = this.makeButton('tabMoreFull', 'Ещё', () => {
      if (typeof win.openMorePage === 'function') win.openMorePage();
      else if (typeof win.openMore === 'function') win.openMore();
      else console.warn('[RIM] openMore missing');
    });
    const tools = this.makeButton('tabToolsFull', 'Инструменты', () => {
      if (typeof win.openToolsPage === 'function') win.openToolsPage();
      else if (typeof win.openTools === 'function') win.openTools();
      else console.warn('[RIM] openTools missing');
    });

    if (more.parentNode !== bar) bar.appendChild(more);
    if (tools.parentNode !== bar) bar.appendChild(tools);
    if (more.nextElementSibling !== tools) bar.insertBefore(more, tools);
    return true;
  }

  private ensureStyle(): void {
    const doc = this.document;
    if (doc.getElementById('rim-final-navigation-repair')) return;
    const style = doc.createElement('style');
    style.id = 'rim-final-navigation-repair';
    style.textContent = `
  .tabbar #tabToolsFull,.tabbar #tabMoreFull{display:flex!important;visibility:visible!important;opacity:1!important;position:relative!important;flex:1 1 0!important;min-width:0!important;white-space:nowrap!important;order:initial!important;}
  .tabbar #tabMoreFull{order:4!important}
  .tabbar #tabToolsFull{order:5!important}
  #rimFullPage .rim-banner img,.rim-fullpage .rim-banner img{max-height:125px!important;height:auto!important;object-fit:contain!important}
  #rimFullPage .rim-banner,.rim-fullpage .rim-banner{max-height:165px!important;overflow:hidden!important}
 `;
    (doc.head || doc.documentElement).appendChild(style);
    this.styleEl = style;
  }

  start(): void {
    this.ensureStyle();
    this.install();
    if (this.started) return;
    this.started = true;

    const doc = this.document;
    const Observer = this.observerFactory;
    if (!this.observer && doc.documentElement && Observer) {
      try {
        this.observer = new Observer(() => {
          if (this.started) this.install();
        });
        this.observer.observe(doc.documentElement, { childList: true, subtree: true });
      } catch (error) {
        this.observer?.disconnect();
        this.observer = null;
        console.warn('[RIM] tabbar observer could not start', error);
      }
    }

    for (const ms of [0, 100, 400, 1000, 2000, 4000]) {
      this.timers.push(this.window.setTimeout(() => {
        if (this.started) this.install();
      }, ms));
    }
    this.window.addEventListener('load', this.onLoad);
  }

  dispose(): void {
    this.started = false;
    this.observer?.disconnect();
    this.observer = null;
    for (const timer of this.timers) this.window.clearTimeout(timer);
    this.timers = [];
    try { this.window.removeEventListener('load', this.onLoad); } catch { /* ignore */ }
  }
}
