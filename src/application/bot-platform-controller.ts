export interface BotPlatformControllerOptions {
  readonly client?: any;
  readonly documentRef?: Document;
  readonly notify?: (message: string) => void;
  readonly logger?: { warn?: (event: string, details?: Record<string, unknown>) => void } | null;
}
function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string') return error.message;
  return String(error);
}
import { escapeHtml } from '../core/html.ts';
function esc(value: unknown): string { return escapeHtml(value); }

export function normalizeBotProjectPath(path: unknown): string {
  const value = String(path ?? '').trim();
  if (!value || value.length > 240 || value.startsWith('/') || /^[A-Za-z]:/.test(value) || value.includes('\\') || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new Error('Недопустимое имя файла проекта.');
  }
  const segments = value.split('/');
  if (segments.some(segment => !segment || segment === '.' || segment === '..' || segment.length > 100)) {
    throw new Error('Путь файла проекта содержит недопустимый сегмент.');
  }
  if (!/\.(?:js|mjs|ts|json|txt|md)$/i.test((segments[segments.length - 1] ?? ''))) {
    throw new Error('Неподдерживаемый тип файла проекта.');
  }
  return value;
}

/** First-party bot account management. Bot API secrets are only returned once. */
export class BotPlatformController {
  private readonly client: any;
  private readonly document: Document | undefined;
  private readonly notify: (message: string) => void;
  private readonly logger: BotPlatformControllerOptions['logger'];
  root: HTMLElement | null = null;
  busy = false;
  selectedBot: any = null;
  editorTimer: ReturnType<typeof setTimeout> | null = null;
  project: any = null;
  savePromise: Promise<boolean> | null = null;
  viewEpoch = 0;
  readonly click: (event: Event) => void;
  readonly submit: (event: Event) => void;
  readonly input: (event: Event) => void;

  constructor({ client, documentRef = globalThis.document, notify = () => {}, logger = null }: BotPlatformControllerOptions = {}) {
    this.client = client; this.document = documentRef; this.notify = notify; this.logger = logger;
    this.click = event => { void this.#onClick(event).catch(error => { this.logger?.warn?.('bot.editor.action_failed', { message: errorMessage(error) }); this.notify('Не удалось выполнить действие: ' + (errorMessage(error) || 'ошибка')); }); };
    this.submit = event => { void this.#onSubmit(event).catch(error => { this.logger?.warn?.('bot.editor.submit_failed', { message: errorMessage(error) }); this.notify('Не удалось выполнить действие: ' + (errorMessage(error) || 'ошибка')); }); };
    this.input = this.#onEditorInput.bind(this);
  }
  async open(): Promise<void> {
    const viewEpoch = ++this.viewEpoch;
    const tools = this.document?.getElementById?.('toolsSection');
    if (!tools) return;
    let section = this.document?.getElementById?.('botsSection');
    if (!section) { section = this.document!.createElement('section'); section.id = 'botsSection'; section.className = 'rim-bots-workspace'; tools.append(section); }
    tools.querySelector('.rim-page-grid')?.setAttribute('hidden', '');
    this.root = section; section.hidden = false; section.innerHTML = this.#shell();
    section.removeEventListener('click', this.click); section.addEventListener('click', this.click);
    section.removeEventListener('submit', this.submit); section.addEventListener('submit', this.submit);
    section.removeEventListener('input', this.input); section.addEventListener('input', this.input);
    section.onchange = async (event: Event) => {
      const activeEpoch = this.viewEpoch;
      const input = event.target as HTMLInputElement | null;
      if (!input?.matches?.('[data-bot-code-file]') || !input.files?.[0]) return;
      const files = Array.from(input.files);
      try {
        for (const item of files) {
          const code = await item.text();
          if (activeEpoch !== this.viewEpoch) return;
          if (item.name === 'index.js' || !section.querySelector<HTMLTextAreaElement>('[data-bot-code-editor]')?.value) {
            const editor = section.querySelector<HTMLTextAreaElement>('[data-bot-code-editor]');
            if (editor) editor.value = code;
          }
          await this.#saveProjectFile(item.name, code);
          if (activeEpoch !== this.viewEpoch) return;
        }
        await this.#renderProjectFiles(activeEpoch);
        if (activeEpoch !== this.viewEpoch) return;
        this.#setEditorStatus(`${files.length} файл(ов) загружено и сохранено в проекте`);
      } catch (error) {
        if (activeEpoch === this.viewEpoch) { this.#setEditorStatus(`Ошибка загрузки: ${errorMessage(error) || 'неизвестная ошибка'}`); this.notify('Не удалось загрузить файлы проекта: ' + (errorMessage(error) || 'ошибка')); }
      } finally { input.value = ''; }
    };
    await this.refresh(viewEpoch);
  }
  #shell() {
    return `<section class="rim-bots-page"><header><button type="button" class="action-btn" data-bot-action="back">← Инструменты</button><div><span class="eyebrow">RIM DEVELOPER PLATFORM</span><h2>Боты РИМ</h2><p>Создавай автоматизированные аккаунты, подключай собственную логику и управляй командами.</p></div><div class="bot-mark">⌘</div></header><form class="rim-bot-create"><h3>Создать бота</h3><label>Имя бота<input name="display_name" maxlength="40" required placeholder="Например, Ирис"></label><label>Username<input name="username" maxlength="24" required placeholder="iris_helperbot"><small>Латиница, цифры и _. Username должен оканчиваться на bot.</small></label><label>Описание<textarea name="description" maxlength="512" rows="2" placeholder="Что умеет этот бот?"></textarea></label><button class="primary-btn" type="submit">＋ Создать бота</button></form><section class="rim-bot-token-result" hidden></section><div class="rim-bot-list-head"><h3>Мои боты</h3><button type="button" data-bot-action="refresh">Обновить</button></div><div class="rim-bot-list"><div class="rim-bot-loading">Загрузка ботов…</div></div><footer><b>Bot API</b><p>Боты получают обновления через серверный runtime. Исходники сохраняются в проекте; запуск выполняется в отдельном изолированном процессе, а не внутри интерфейса РИМа.</p></footer></section>`;
  }
  #draftKey(botId: string | number): string { return `rim.bot.editor.v1:${String(botId)}`; }
  async #editorTemplate(bot: Record<string, any>): Promise<void> {
    const viewEpoch = ++this.viewEpoch;
    const pendingEditorTimer = this.editorTimer;
    this.editorTimer = null;
    if (pendingEditorTimer !== null) globalThis.clearTimeout(pendingEditorTimer);
    this.project = null;
    this.selectedBot = bot;
    const project = await this.#ensureProject(bot);
    if (viewEpoch !== this.viewEpoch) return;
    this.project = project;
    const { data: file } = await this.client.from('rim_bot_project_files').select('content').eq('project_id', project.id).eq('path', project.entry_file || 'index.js').maybeSingle();
    if (viewEpoch !== this.viewEpoch || this.project !== project || this.selectedBot !== bot) return;
    const code = file?.content || `// RIM Bot API — runtime sandbox
// Register an event handler. The runtime injects no Node.js globals or unrestricted network access.
RIM.onMessage(async update => {
  const message = update.message;
  if (!message) return;
  if (message.text === '/start') {
    await RIM.sendMessage(message.chat_id, 'Привет! Я работаю на RIM Bot Runtime.');
  }
});
`;
    const editorRoot = this.root;
    if (!editorRoot) return;
    editorRoot.innerHTML = `<section class="rim-bot-editor"><header><button type="button" class="action-btn" data-bot-action="editor-back">← К списку ботов</button><div><span class="eyebrow">BOT WORKSPACE</span><h2>${esc(bot.display_name)} · редактор</h2><small>@${esc(bot.username)}</small></div></header><div class="rim-bot-editor-toolbar"><label class="action-btn">Загрузить файлы<input type="file" accept=".js,.mjs,.ts,.json,.txt,.md" multiple data-bot-code-file hidden></label><button type="button" class="action-btn" data-bot-action="editor-new-file">Новый файл</button><button type="button" class="action-btn" data-bot-action="editor-save">Сохранить</button><button type="button" class="action-btn" data-bot-action="editor-run">Запустить</button><button type="button" class="action-btn" data-bot-action="editor-stop">Остановить</button><button type="button" class="action-btn" data-bot-action="editor-copy">Копировать</button><button type="button" class="action-btn" data-bot-action="editor-download">Скачать index.js</button></div><div class="rim-bot-project-files" data-bot-project-files></div><textarea spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" data-bot-code-editor aria-label="Исходный код бота">${esc(code)}</textarea><div class="rim-bot-editor-status" data-bot-editor-status>Проект загружен · автосохранение в Supabase</div><div class="rim-bot-editor-note"><b>Изолированный runtime</b><p>Код хранится в проекте и запускается отдельным сервисом на базе isolated-vm. Само окно редактора не исполняет пользовательский код. Для запуска необходим установленный RIM Bot Runtime; инструкции находятся в bot-runtime/README.md.</p></div></section>`;
    editorRoot.dataset.editorBotId = String(bot.id); editorRoot.dataset.activeFile = project.entry_file || 'index.js';
    await this.#renderProjectFiles(viewEpoch);
    if (viewEpoch !== this.viewEpoch || this.project !== project || this.selectedBot !== bot) return;
    const {data:runtime}=await this.client.from('rim_bot_runtime_state').select('actual_state,heartbeat_at,last_error_code').eq('bot_id',bot.id).maybeSingle();
    if (viewEpoch !== this.viewEpoch || this.project !== project || this.selectedBot !== bot) return;
    this.#setEditorStatus(`Runtime: ${runtime?.actual_state||'не подключён'}${runtime?.last_error_code?' · '+runtime.last_error_code:''}`);
  }
  async #ensureProject(bot: Record<string, any>): Promise<any> {
    const { data: authData } = await this.client.auth.getUser();
    const ownerId = authData?.user?.id;
    if (!ownerId) throw new Error('Требуется авторизация.');
    let { data, error } = await this.client.from('rim_bot_projects').select('*').eq('bot_id',bot.id).maybeSingle();
    if (error) throw error;
    if (!data) {
      const created = await this.client.from('rim_bot_projects').insert({bot_id:bot.id,owner_id:ownerId,name:`${bot.display_name} — проект`,entry_file:'index.js'}).select('*').single();
      if (created.error) throw created.error;
      data = created.data;
    }
    return data;
  }
  async #saveProjectFile(path: string, content: string): Promise<string> {
    const project = this.project;
    const bot = this.selectedBot;
    if (!project || !bot) throw new Error('Сначала открой проект бота.');
    const safePath = normalizeBotProjectPath(path || 'index.js');
    const {data:authData,error:authError} = await this.client.auth.getUser();
    if (authError) throw authError;
    const ownerId = authData?.user?.id;
    if (!ownerId) throw new Error('Сессия пользователя недоступна.');
    if (this.project !== project || this.selectedBot !== bot) throw new Error('Контекст проекта изменился. Повторите сохранение.');
    const extension = safePath.slice(safePath.lastIndexOf('.') + 1).toLowerCase();
    const language = extension === 'json' ? 'json' : extension === 'ts' ? 'typescript' : extension === 'md' ? 'markdown' : 'javascript';
    const {error} = await this.client.from('rim_bot_project_files').upsert({project_id:project.id,owner_id:ownerId,path:safePath,language,content:String(content),updated_at:new Date().toISOString()},{onConflict:'project_id,path'});
    if (error) throw error;
    return safePath;
  }
  async #renderProjectFiles(viewEpoch: number = this.viewEpoch): Promise<void> {
    const project = this.project;
    const host = this.root?.querySelector('[data-bot-project-files]');
    if (!host || !project) return;
    const {data,error} = await this.client.from('rim_bot_project_files').select('path,byte_length').eq('project_id',project.id).order('path');
    if (viewEpoch !== this.viewEpoch || project !== this.project || host !== this.root?.querySelector('[data-bot-project-files]')) return;
    if (error) { host.textContent = 'Не удалось загрузить список файлов'; return; }
    host.innerHTML = (data || []).map((f: { path: string; byte_length?: number }) => `<button type="button" data-bot-file="${esc(f.path)}">${esc(f.path)} <small>${Number(f.byte_length || 0).toLocaleString()} Б</small></button>`).join('') || '<span>Нет файлов</span>';
  }
  #setEditorStatus(message: string): void { const status=this.root?.querySelector('[data-bot-editor-status]'); if(status)status.textContent=message; }
  async #saveEditor(options: { snapshot?: boolean } = {}): Promise<boolean> {
    if(this.savePromise) await this.savePromise;
    const operation=this.#persistEditor(options);
    this.savePromise=operation;
    try{return await operation;}finally{if(this.savePromise===operation)this.savePromise=null;}
  }
  async #persistEditor({snapshot=false}: { snapshot?: boolean } = {}): Promise<boolean> {
    const editor = this.root?.querySelector<HTMLTextAreaElement>('[data-bot-code-editor]');
    const project = this.project;
    const bot = this.selectedBot;
    const activeFile = this.root?.dataset?.activeFile || project?.entry_file || 'index.js';
    if (!editor || !project || !bot) return false;
    this.#setEditorStatus('Сохранение проекта…');
    try {
      await this.#saveProjectFile(activeFile, editor.value);
      if (project !== this.project || bot !== this.selectedBot) return false;
      const {data:versions,error:versionError} = await this.client.from('rim_bot_projects').select('runtime_version').eq('id',project.id).single();
      if (versionError) throw versionError;
      const nextVersion = Number(versions?.runtime_version || 0) + 1;
      const {error} = await this.client.from('rim_bot_projects').update({runtime_version:nextVersion,updated_at:new Date().toISOString()}).eq('id',project.id);
      if (error) throw error;
      if (project !== this.project || bot !== this.selectedBot) return false;
      project.runtime_version = nextVersion;
      if (snapshot) {
        const {data:files,error:filesError} = await this.client.from('rim_bot_project_files').select('path,content').eq('project_id',project.id);
        if (filesError) throw filesError;
        const {data:authData,error:authError} = await this.client.auth.getUser();
        if (authError) throw authError;
        const ownerId = authData?.user?.id;
        if (!ownerId) throw new Error('Сессия пользователя недоступна для снимка проекта.');
        const {error:snapshotError} = await this.client.from('rim_bot_project_versions').insert({project_id:project.id,owner_id:ownerId,version:nextVersion,snapshot:{files:files||[],saved_at:new Date().toISOString()}});
        if (snapshotError) throw snapshotError;
      }
      if (project !== this.project || bot !== this.selectedBot) return false;
      this.#setEditorStatus(`Сохранено в Supabase · версия ${nextVersion}`);
      await this.#renderProjectFiles();
      return true;
    } catch (error) {
      if (project === this.project && bot === this.selectedBot) this.#setEditorStatus(`Ошибка сохранения: ${errorMessage(error) || 'неизвестная ошибка'}`);
      return false;
    }
  }
  #onEditorInput(): void {
    const editor = this.root?.querySelector?.('[data-bot-code-editor]');
    if (!editor || !this.project) return;
    if (this.editorTimer !== null) clearTimeout(this.editorTimer);
    this.#setEditorStatus('Есть несохранённые изменения…');
    const viewEpoch = this.viewEpoch;
    this.editorTimer = setTimeout(() => { if (viewEpoch === this.viewEpoch) void this.#saveEditor(); }, 800);
  }
  #downloadEditorCode(): void {
    const code = this.root?.querySelector<HTMLTextAreaElement>('[data-bot-code-editor]')?.value;
    if (typeof code !== 'string') return;
    const blob = new Blob([code], { type: 'text/javascript;charset=utf-8' });
    const view = this.document?.defaultView;
    if (!view?.URL?.createObjectURL) return;
    const url = view.URL.createObjectURL(blob);
    const anchor = this.document?.createElement('a'); if (!anchor) { view.URL.revokeObjectURL(url); return; } anchor.href = url; anchor.download = this.root?.dataset?.activeFile || this.project?.entry_file || 'index.js'; anchor.click();
    setTimeout(() => view.URL.revokeObjectURL(url), 1000);
  }

  async #invoke(payload: Record<string, unknown>): Promise<any> {
    const result = await this.client.functions.invoke('rim-bot-manage', { body: payload });
    if (result.error) throw result.error;
    if (result.data?.error) throw new Error(result.data.error);
    return result.data;
  }
  async refresh(viewEpoch: number = this.viewEpoch): Promise<void> {
    const host=this.root?.querySelector('.rim-bot-list'); if(!host)return;
    host.innerHTML='<div class="rim-bot-loading">Загрузка ботов…</div>';
    try { const data=await this.#invoke({action:'list'}); if (viewEpoch !== this.viewEpoch || host !== this.root?.querySelector('.rim-bot-list')) return; const bots=data.bots||[];
      host.innerHTML=bots.length?bots.map((bot: Record<string, any>)=>`<article class="rim-bot-card"><div class="rim-bot-avatar">⌘</div><div class="rim-bot-card-copy"><b>${esc(bot.display_name)}</b><span>@${esc(bot.username)} · ${bot.is_active?'Активен':'Отключён'}</span><small>${esc(bot.description||'Без описания')}</small></div><button type="button" data-bot-action="editor" data-bot-id="${esc(bot.id)}">Код</button><button type="button" data-bot-action="rotate" data-bot-id="${esc(bot.id)}" ${bot.is_active?'':'disabled'}>Сменить токен</button><button type="button" data-bot-action="revoke" data-bot-id="${esc(bot.id)}" ${bot.is_active?'':'disabled'}>Отключить</button></article>`).join(''):'<div class="rim-bot-empty">Пока нет ботов. Создай первого выше.</div>';
    } catch(error) { if (viewEpoch === this.viewEpoch && host === this.root?.querySelector('.rim-bot-list')) host.innerHTML='<div class="rim-bot-empty">Не удалось загрузить ботов. '+esc(errorMessage(error))+'</div>'; }
  }
  async #onSubmit(event: Event): Promise<void> {
    const form=(event.target as Element | null)?.closest<HTMLFormElement>('.rim-bot-create');if(!form||this.busy)return;event.preventDefault();this.busy=true;
    const viewEpoch=this.viewEpoch;
    const button=form.querySelector<HTMLButtonElement>('button[type="submit"]');if(button){button.disabled=true;button.textContent='Создаём…';}
    try {
      const data=new FormData(form);const result=await this.#invoke({action:'create',display_name:data.get('display_name'),username:data.get('username'),description:data.get('description')});
      if (viewEpoch !== this.viewEpoch || !this.root?.contains(form)) return;
      const host=this.root?.querySelector<HTMLElement>('.rim-bot-token-result');if(!host)throw new Error('Не найден блок токена бота.');host.hidden=false;host.innerHTML=`<div class="token-head"><b>Бот создан: @${esc(result.bot.username)}</b><span>Токен показывается только один раз</span></div><code>${esc(result.token)}</code><button type="button" data-bot-action="copy-token">Копировать токен</button><p>Сохрани токен в защищённом месте. После закрытия этого экрана восстановить его нельзя — потребуется ротация.</p>`;host.dataset.token=result.token;form.reset();await this.refresh();
    } catch(error) { this.notify('Не удалось создать бота: '+(errorMessage(error)||'ошибка')); }
    finally {this.busy=false;if(button){button.disabled=false;button.textContent='＋ Создать бота';}}
  }
  async #onClick(event: Event): Promise<void> {
    const viewEpoch=this.viewEpoch;
    const button=(event.target as Element | null)?.closest<HTMLButtonElement>('[data-bot-action],[data-bot-file]');if(!button)return;
    if(button.dataset.botAction==='back'){ this.viewEpoch++; if (this.root) this.root.hidden=true; const tools=this.document?.getElementById('toolsSection'); tools?.querySelector('.rim-page-grid')?.removeAttribute('hidden'); if (this.root) this.root.innerHTML=''; return; }
    if(button.dataset.botAction==='editor-back'){ if(!await this.#saveEditor())return; await this.open(); return; }
    if(button.dataset.botAction==='editor'){ const data=await this.#invoke({action:'list'}); if(viewEpoch!==this.viewEpoch)return; const bot=(data.bots||[]).find((item: Record<string, any>)=>String(item.id)===String(button.dataset.botId)); if(bot){try{await this.#editorTemplate(bot);}catch(error){if(viewEpoch===this.viewEpoch)this.notify('Не удалось открыть проект: '+(errorMessage(error)||''));}} return; }
    if(button.dataset.botAction==='editor-save'){ await this.#saveEditor({snapshot:true}); return; }
    if(button.dataset.botAction==='editor-new-file'){const path=this.document?.defaultView?.prompt('Имя нового файла','commands.js');if(!path)return;try{await this.#saveProjectFile(path,'// Новый файл бота\n');if(viewEpoch!==this.viewEpoch)return;await this.#renderProjectFiles(viewEpoch);if(viewEpoch!==this.viewEpoch)return;const editor=this.root?.querySelector<HTMLTextAreaElement>('[data-bot-code-editor]');if(!editor)return;editor.value='// Новый файл бота\n';const activeRoot = this.root;if (activeRoot) activeRoot.dataset.activeFile=path;this.#setEditorStatus(`Создан файл ${path}`);}catch(error){if(viewEpoch===this.viewEpoch)this.notify(errorMessage(error)||'Не удалось создать файл');}return;}
    if(button.dataset.botAction==='editor-stop'){const bot=this.selectedBot;if(!bot)return;const {error}=await this.client.rpc('rim_bot_request_runtime',{p_bot_id:bot.id,p_desired_state:'stopped'});if(viewEpoch!==this.viewEpoch||bot!==this.selectedBot)return;if(error)this.notify('Не удалось остановить: '+error.message);else this.#setEditorStatus('Остановка запрошена.');return;}
    if(button.dataset.botAction==='editor-run'){ 
      const project=this.project, bot=this.selectedBot;
      if(!project||!bot||!await this.#saveEditor({snapshot:true}))return;
      if(viewEpoch!==this.viewEpoch||project!==this.project||bot!==this.selectedBot)return;
      const activeEntry=this.root?.dataset?.activeFile||'index.js';
      const {error:entryError}=await this.client.from('rim_bot_projects').update({entry_file:activeEntry,updated_at:new Date().toISOString()}).eq('id',project.id);
      if(entryError){this.notify('Не удалось сохранить точку входа: '+entryError.message);return;}
      if(viewEpoch!==this.viewEpoch||project!==this.project||bot!==this.selectedBot)return;
      const {error}=await this.client.rpc('rim_bot_request_runtime',{p_bot_id:bot.id,p_desired_state:'running'});
      if(viewEpoch!==this.viewEpoch||project!==this.project||bot!==this.selectedBot)return;
      if(error){this.notify('Не удалось поставить бота в очередь: '+error.message);return;}
      this.#setEditorStatus('Запуск запрошен. Если runtime не установлен, бот останется в очереди.');
      this.notify('Команда запуска сохранена.');return;
    }
    if(button.dataset.botFile){
      const project=this.project, bot=this.selectedBot;
      if(!project||!bot||!await this.#saveEditor())return;
      if(viewEpoch!==this.viewEpoch||project!==this.project||bot!==this.selectedBot)return;
      const path=button.dataset.botFile;const {data,error}=await this.client.from('rim_bot_project_files').select('content').eq('project_id',project.id).eq('path',path).maybeSingle();
      if(viewEpoch!==this.viewEpoch||project!==this.project||bot!==this.selectedBot)return;
      if(error){this.notify('Не удалось открыть файл: '+error.message);return;}
      const editor=this.root?.querySelector<HTMLTextAreaElement>('[data-bot-code-editor]');if(editor&&data){editor.value=data.content;if (this.root) this.root.dataset.activeFile=path;this.#setEditorStatus(`Открыт файл ${path}`);}return;
    }
    if(button.dataset.botAction==='editor-download'){ this.#downloadEditorCode(); return; }
    if(button.dataset.botAction==='editor-copy'){ const code=this.root?.querySelector<HTMLTextAreaElement>('[data-bot-code-editor]')?.value||''; try{await this.document?.defaultView?.navigator.clipboard?.writeText(code);this.notify('Код скопирован.');}catch{this.notify('Не удалось скопировать код.');} return; }
    if(button.dataset.botAction==='refresh')await this.refresh(viewEpoch);
    if(button.dataset.botAction==='copy-token'){
      const token=this.root?.querySelector<HTMLElement>('.rim-bot-token-result')?.dataset.token;if(!token)return;
      try{await this.document?.defaultView?.navigator.clipboard?.writeText(token);this.notify('Токен скопирован. Сохрани его — он больше не будет показан.');}catch{this.notify('Не удалось скопировать токен.');}
    }
    if(button.dataset.botAction==='rotate'){
      if(!this.document?.defaultView?.confirm('Старый токен немедленно перестанет работать. Продолжить?'))return;
      button.disabled=true;try{const result=await this.#invoke({action:'rotate_token',bot_id:button.dataset.botId});if(viewEpoch!==this.viewEpoch){this.notify('Токен был изменён, но окно бота уже закрыто. При необходимости выполни повторную ротацию.');return;}const host=this.root?.querySelector<HTMLElement>('.rim-bot-token-result');if(!host)return;host.hidden=false;host.dataset.token=result.token;host.innerHTML=`<div class="token-head"><b>Новый токен создан</b><span>Предыдущий токен отозван</span></div><code>${esc(result.token)}</code><button type="button" data-bot-action="copy-token">Копировать токен</button><p>Сохрани токен сейчас. Повторно показать его нельзя.</p>`;this.notify('Токен бота обновлён.');}catch(error){if(viewEpoch===this.viewEpoch)this.notify('Не удалось сменить токен: '+(errorMessage(error)||''));}finally{button.disabled=false;}
    }
    if(button.dataset.botAction==='revoke'){
      if(!this.document?.defaultView?.confirm('Отключить бота? Его токен перестанет работать.'))return;
      button.disabled=true;try{await this.#invoke({action:'revoke',bot_id:button.dataset.botId});if(viewEpoch!==this.viewEpoch)return;await this.refresh(viewEpoch);this.notify('Бот отключён.');}catch(error){button.disabled=false;if(viewEpoch===this.viewEpoch)this.notify('Не удалось отключить бота: '+(errorMessage(error)||''));}
    }
  }
  dispose(): void {this.viewEpoch++;const pendingEditorTimer=this.editorTimer;this.editorTimer=null;if(pendingEditorTimer!==null)globalThis.clearTimeout(pendingEditorTimer); if(this.project && this.root?.querySelector?.('[data-bot-code-editor]')) void this.#saveEditor().catch(error=>this.logger?.warn?.('bot.editor.dispose_save_failed',{message:errorMessage(error)}));if(this.root)this.root.onchange=null;this.root?.removeEventListener('click',this.click);this.root?.removeEventListener('submit',this.submit);this.root?.removeEventListener('input',this.input);this.root=null;}
}
