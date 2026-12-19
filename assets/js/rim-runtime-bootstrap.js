/* RIM runtime bootstrap — last classic-script shim (Stage C).
 * Extracted from legacy/02. Provides: Supabase client, lexical state, auth,
 * initializeApp, baseline helpers. Modular app.js owns open/send/timeline after load.
 * File lives outside assets/js/legacy/ so Stage C can retire the legacy/ tree from HTML.
 */

/* =====================================================
   SUPABASE
===================================================== */

const SUPABASE_URL = "https://xxvcsaomkyknudoaixbs.supabase.co";
const SUPABASE_KEY = "sb_publishable_8uEQ0o-7uF66sPZi8EVp5g_SDHXXJx0";
window.RIM_SUPABASE_PUBLISHABLE_KEY = SUPABASE_KEY;

// Storage RLS for E2E ciphertext objects is installed in production.
// This flag only enables the client media path; server policies remain authoritative.
window.__RIM_CONFIG__ = Object.freeze({
  ...window.__RIM_CONFIG__,
  e2eEncryptedMediaStorageEnabled: true,
  e2eDeviceLinkPrimaryProofEnabled: true
});

// The classic bootstrap can finish Supabase getSession() before the large
// modular application graph has loaded. Authenticated UI must wait for the
// real module-ready signal, but a fixed wall-clock cutoff is not a load strategy:
// slow mobile networks must not be mistaken for a broken application.
let __rimResolveModulesReady;
let __rimRejectModulesReady;
let __rimModulesReadyResolved = false;
window.__RIM_APP_MODULES_READY_STATE = 'loading';
window.__RIM_APP_MODULES_READY_PROMISE = new Promise((resolve, reject) => {
  __rimResolveModulesReady = resolve;
  __rimRejectModulesReady = reject;
});
// Mark the shared readiness promise as observed even if a module fails before
// the auth callback attaches its own waiter. Awaiters still receive the reject.
window.__RIM_APP_MODULES_READY_PROMISE.catch(() => {});
window.__rimMarkAppModulesReady = () => {
  if (__rimModulesReadyResolved || window.__RIM_APP_MODULES_READY_STATE === 'failed') return false;
  __rimModulesReadyResolved = true;
  window.__RIM_APP_MODULES_READY_STATE = 'ready';
  try { __rimResolveModulesReady?.(true); } catch (_) { /* no-op */ }
  return true;
};
window.__rimFailAppModules = reason => {
  if (__rimModulesReadyResolved || window.__RIM_APP_MODULES_READY_STATE === 'failed') return false;
  const error = reason instanceof Error ? reason : new Error(String(reason || 'Unknown application module error'));
  window.__RIM_APP_MODULES_READY_STATE = 'failed';
  window.__RIM_APP_MODULES_READY_ERROR = error.message;
  try { __rimRejectModulesReady?.(error); } catch (_) { /* no-op */ }
  return true;
};

// Catch both module-script network failures and uncaught exceptions originating
// in the app entry/chunks. This turns a silent 20-second timeout into the real
// browser error, while allowing arbitrarily slow but successful downloads.
window.addEventListener('error', event => {
  const targetSrc = String(event.target?.src || '');
  const filename = String(event.filename || '');
  const isAppModule = /(?:rim-app\.bundle\.js|\/chunks\/)/.test(targetSrc)
    || /(?:rim-app\.bundle\.js|\/chunks\/)/.test(filename);
  if (!isAppModule) return;
  const detail = event.message || (targetSrc ? `Не удалось загрузить ${targetSrc}` : 'Ошибка выполнения модулей RIM');
  window.__rimFailAppModules(new Error(detail));
}, true);

window.addEventListener('unhandledrejection', event => {
  if (window.__RIM_APP_MODULES_READY_STATE !== 'loading') return;
  const reason = event.reason;
  const source = String(reason?.stack || '') + ' ' + String(reason?.message || reason || '');
  if (!['rim-app.bundle.js', '/chunks/', 'src/app.js'].some(part => source.includes(part))) return;
  const detail = reason?.message || String(reason || 'Неизвестная ошибка выполнения модулей RIM');
  window.__rimFailAppModules(reason instanceof Error ? reason : new Error(detail));
}, true);

function reportRimStartupFailure(error) {
  const message = error?.message || 'Не удалось запустить RIM.';
  console.error('[RIM] startup failed', error);
  const list = document.getElementById('chatList');
  if (list) {
    if (list.querySelector?.('[data-rim-startup-failure]')) return;
    const notice = document.createElement('div');
    notice.className = 'notice';
    notice.dataset.rimStartupFailure = 'true';
    notice.textContent = message;
    const reload = document.createElement('button');
    reload.className = 'action-btn';
    reload.type = 'button';
    reload.textContent = 'Перезагрузить RIM';
    reload.addEventListener('click', () => window.location.reload());
    list.replaceChildren(notice, reload);
    return;
  }
  const status = document.getElementById('authStatus');
  if (status) status.textContent = message;
  else toast(message);
}

async function waitForRimAppModulesReady() {
  if (window.__RIM_APP_MODULES_READY_STATE === 'ready') return true;
  if (window.__RIM_APP_MODULES_READY_STATE === 'failed') {
    throw new Error(window.__RIM_APP_MODULES_READY_ERROR || 'Не удалось запустить модули RIM.');
  }
  const promise = window.__RIM_APP_MODULES_READY_PROMISE;
  if (!promise || typeof promise.then !== 'function') return true;
  try {
    await promise;
    return true;
  } catch (error) {
    const message = `Не удалось запустить модули RIM: ${error?.message || error}`;
    const list = document.getElementById('chatList');
    if (list) {
      const notice = document.createElement('div');
      notice.className = 'notice';
      notice.dataset.rimStartupFailure = 'true';
      notice.textContent = message;
      const reload = document.createElement('button');
      reload.className = 'action-btn';
      reload.type = 'button';
      reload.textContent = 'Перезагрузить RIM';
      reload.addEventListener('click', () => window.location.reload());
      list.replaceChildren(notice, reload);
    }
    throw new Error(message, { cause: error });
  }
}

window.signInWithTelegram = () => {
  const status = document.getElementById('authStatus');
  if (typeof window.__RIM_AUTH_FORM_SIGN_IN_WITH_TELEGRAM === 'function') {
    return window.__RIM_AUTH_FORM_SIGN_IN_WITH_TELEGRAM();
  }
  if (status) status.textContent = 'Модуль авторизации ещё загружается. Подождите несколько секунд и повторите попытку.';
};

const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
 auth: {
  persistSession: true,
  autoRefreshToken: true,
  detectSessionInUrl: true,
  storage: window.localStorage,
  flowType: 'pkce'
 }
});

let currentUser = null;
let currentProfile = null;
let conversations = [];
let activeConversation = null;
let messagesCache = [];
let replyTarget = null;
let realtimeChannel = null;
let reactionChannel = null;
let currentSection = "chats";
let currentTheme = "imperial";
let currentLanguage = "ru";
let currentChannel = null;

const translations={ru:{chats:"Чаты",channels:"Каналы",music:"Музыка",search:"Поиск...",message:"Сообщение...",settings:"Настройки",profile:"Профиль",login:"Войти",register:"Регистрация",email:"Электронная почта",password:"Пароль",private:"Только я",public:"Для всех пользователей"},be:{chats:"Чаты",channels:"Каналы",music:"Музыка",search:"Пошук...",message:"Паведамленне...",settings:"Налады",profile:"Профіль",login:"Увайсці",register:"Рэгістрацыя",email:"Электронная пошта",password:"Пароль",private:"Толькі я",public:"Для ўсіх карыстальнікаў"}};
function tr(key){return translations[currentLanguage]?.[key]||translations.ru[key]||key;}
function toast(message){if(window.__rimPrimitives?.toast)return window.__rimPrimitives.toast(message);const el=document.getElementById("toast");if(!el)return;el.textContent=message;el.style.display="block";clearTimeout(window.toastTimer);window.toastTimer=setTimeout(()=>el.style.display="none",3000);}





/* =====================================================
   AUTHENTICATION
===================================================== */

function rimTogglePassword(id,button){if(typeof window.rimTogglePassword==='function'&&window.rimTogglePassword!==rimTogglePassword)return window.rimTogglePassword(id,button);const input=document.getElementById(id);if(!input)return;input.type=input.type==='password'?'text':'password';if(button)button.textContent=input.type==='password'?'Показать':'Скрыть';}

function showLoginForm(){if(typeof window.showLoginForm==='function'&&window.showLoginForm!==showLoginForm)return window.showLoginForm();toast('Модуль формы авторизации ещё не готов.');}

function startRegistration(){if(typeof window.startRegistration==='function'&&window.startRegistration!==startRegistration)return window.startRegistration();toast('Модуль регистрации ещё не готов.');}

async function rimResetPassword(){if(typeof window.rimResetPassword==='function'&&window.rimResetPassword!==rimResetPassword)return window.rimResetPassword();toast('Модуль восстановления доступа ещё не готов.');}

window.rimTogglePassword=rimTogglePassword;
window.startRegistration=startRegistration;
window.showLoginForm=showLoginForm;
window.rimResetPassword=rimResetPassword;

async function signIn(){if(typeof window.signIn==='function'&&window.signIn!==signIn)return window.signIn();toast('Модуль авторизации ещё не готов.');}

async function signUp(){if(typeof window.signUp==='function'&&window.signUp!==signUp)return window.signUp();toast('Модуль регистрации ещё не готов.');}
async function signInWithGoogle(){if(typeof window.signInWithGoogle==='function'&&window.signInWithGoogle!==signInWithGoogle)return window.signInWithGoogle();toast('Модуль входа через Google ещё загружается.');}

async function signOut(){if(typeof window.signOut==='function'&&window.signOut!==signOut)return window.signOut();toast('Модуль завершения сеанса ещё не готов.');}

// Supabase persists the refreshable session in localStorage. Defer initialization
// outside the auth callback to avoid holding the auth lock during database requests.
db.auth.onAuthStateChange((event,session)=>{if((event==='INITIAL_SESSION'||event==='SIGNED_IN'||event==='TOKEN_REFRESHED')&&session?.user&&!currentUser){currentUser=session.user;window.currentUser=currentUser;setTimeout(()=>{void initializeApp().catch(reportRimStartupFailure);},0);}if(event==='SIGNED_OUT'){currentUser=null;window.currentUser=null;}});

/* =====================================================
   STARTUP
===================================================== */

async function initializeApp(){await waitForRimAppModulesReady();if(typeof window.initializeApp==='function'&&window.initializeApp!==initializeApp)return window.initializeApp();throw new Error('Модуль запуска RIM не зарегистрировал initializeApp.');}

async function loadProfile(){if(typeof window.loadProfile==='function'&&window.loadProfile!==loadProfile)return window.loadProfile();toast('Модуль профиля ещё не готов.');}

async function loadSettings(){if(typeof window.loadSettings==='function'&&window.loadSettings!==loadSettings)return window.loadSettings();toast('Модуль настроек ещё не готов.');}

async function saveSettings(){if(typeof window.saveSettings==='function'&&window.saveSettings!==saveSettings)return window.saveSettings();toast('Модуль настроек ещё загружается.');}

/* =====================================================
   CHAT LIST
===================================================== */

async function loadConversations(){if(typeof window.loadConversations==='function'&&window.loadConversations!==loadConversations)return window.loadConversations();return null;}



function renderConversationList(){if(typeof window.renderConversationList==='function'&&window.renderConversationList!==renderConversationList)return window.renderConversationList();return null;}

function filterChats(){const q=(document.getElementById('chatSearch')?.value||'').trim().toLowerCase();document.querySelectorAll('#chatList .chat-item').forEach(el=>{el.style.display=!q||(el.innerText||'').toLowerCase().includes(q)?'':'none';});}

/* =====================================================
   OPEN CONVERSATION
===================================================== */

async function openConversation(id){if(typeof window.openConversation==='function'&&window.openConversation!==openConversation)return window.openConversation(id);toast('Модуль открытия чата ещё загружается.');}

function backToChats(){if(typeof window.backToChats==='function'&&window.backToChats!==backToChats)return window.backToChats();toast('Модуль навигации чатов ещё не готов.');}

async function loadMessages(){if(typeof window.loadMessages==='function'&&window.loadMessages!==loadMessages)return window.loadMessages();toast('Модуль ленты сообщений ещё загружается.');}

async function getProfiles(ids){if(typeof window.getProfiles==='function'&&window.getProfiles!==getProfiles)return window.getProfiles(ids);return{};}

async function renderMessages(){if(typeof window.renderMessages==='function'&&window.renderMessages!==renderMessages)return window.renderMessages();toast('Модуль отрисовки сообщений ещё загружается.');}



/* =====================================================
   REALTIME
===================================================== */

function subscribeToMessages(){if(typeof window.subscribeToMessages==='function'&&window.subscribeToMessages!==subscribeToMessages)return window.subscribeToMessages();}

/* =====================================================
   SEND / EDIT / DELETE / REPLY
===================================================== */

async function sendMessage(){if(typeof window.sendMessage==='function'&&window.sendMessage!==sendMessage)return window.sendMessage();toast('Модуль сообщений ещё загружается.');}

function messageKeydown(event){if(typeof window.messageKeydown==='function'&&window.messageKeydown!==messageKeydown)return window.messageKeydown(event);toast('Модуль редактора сообщений ещё не готов.');}

function resizeComposer(el){if(typeof window.resizeComposer==='function'&&window.resizeComposer!==resizeComposer)return window.resizeComposer(el);return false;}

function setReply(id){if(typeof window.setReply==='function'&&window.setReply!==setReply)return window.setReply(id);toast('Модуль ответов ещё не готов.');}

function cancelReply(){if(typeof window.cancelReply==='function'&&window.cancelReply!==cancelReply)return window.cancelReply();toast('Модуль ответов ещё не готов.');}

async function editMessage(id){if(typeof window.editMessage==='function'&&window.editMessage!==editMessage)return window.editMessage(id);toast('Модуль сообщений ещё загружается.');}

async function deleteMessage(id){if(typeof window.deleteMessage==='function'&&window.deleteMessage!==deleteMessage)return window.deleteMessage(id);toast('Модуль сообщений ещё загружается.');}

async function reactToMessage(messageId,emoji){if(typeof window.reactToMessage==='function'&&window.reactToMessage!==reactToMessage)return window.reactToMessage(messageId,emoji);toast('Модуль сообщений ещё загружается.');}

function toggleStickers(){if(typeof window.toggleStickers==='function'&&window.toggleStickers!==toggleStickers)return window.toggleStickers();toast('Модуль стикеров ещё не готов.');}

async function sendSticker(sticker){if(typeof window.sendSticker==='function'&&window.sendSticker!==sendSticker)return window.sendSticker(sticker);toast('Модуль сообщений ещё загружается.');}

/* =====================================================
   IMAGE UPLOAD
===================================================== */

async function sendImage(file){if(typeof window.sendImage==='function'&&window.sendImage!==sendImage)return window.sendImage(file);toast('Модуль сообщений ещё загружается.');}

/* =====================================================
   CREATE DIRECT CHAT
===================================================== */

async function newDirectChat(){if(typeof window.newDirectChat==='function'&&window.newDirectChat!==newDirectChat)return window.newDirectChat();toast('Модуль создания чата ещё загружается.');}

/* =====================================================
   CREATE GROUP
===================================================== */

async function newGroupChat(){if(typeof window.newGroupChat==='function'&&window.newGroupChat!==newGroupChat)return window.newGroupChat();toast('Модуль создания группы ещё загружается.');}

/* =====================================================
   USER SEARCH / PROFILE
===================================================== */

async function findUserByName(username){if(typeof window.findUserByName==='function'&&window.findUserByName!==findUserByName)return window.findUserByName(username);toast('Модуль поиска пользователей ещё загружается.');}

function showUserProfile(profile){if(typeof window.showUserProfile==='function'&&window.showUserProfile!==showUserProfile)return window.showUserProfile(profile);toast('Модуль профиля собеседника ещё загружается.');}

async function startChatWith(userId){if(typeof window.startChatWith==='function'&&window.startChatWith!==startChatWith)return window.startChatWith(userId);toast('Модуль личных чатов ещё загружается.');}

async function openProfile(){if(typeof window.openProfile==='function'&&window.openProfile!==openProfile)return window.openProfile();toast('Модуль профиля ещё загружается.');}

async function saveProfile(){if(typeof window.saveProfile==='function'&&window.saveProfile!==saveProfile)return window.saveProfile();toast('Модуль профиля ещё загружается.');}
function openSettings(){if(typeof window.openSettings==='function'&&window.openSettings!==openSettings)return window.openSettings();toast('Модуль настроек ещё загружается.');}

function applyTheme(){if(typeof window.applyTheme==='function'&&window.applyTheme!==applyTheme)return window.applyTheme();if(!["imperial","dark","light","halloween","halloween-imperial"].includes(currentTheme))currentTheme="imperial";try{document.body.dataset.theme=currentTheme;}catch(_){}try{document.querySelector('meta[name="theme-color"]')?.setAttribute("content",({imperial:"#17130e",dark:"#101216",light:"#f1f2f5",halloween:"#160e20","halloween-imperial":"#100d19"})[currentTheme]||"#17130e");}catch(_){}}

function applyLanguage(){if(typeof window.applyLanguage==='function'&&window.applyLanguage!==applyLanguage)return window.applyLanguage();try{window.currentLanguage=currentLanguage||'ru';}catch(_){}}

async function changeTheme(value){if(typeof window.changeTheme==='function'&&window.changeTheme!==changeTheme)return window.changeTheme(value);toast('Модуль оформления ещё загружается.');}

async function changeLanguage(value){if(typeof window.changeLanguage==='function'&&window.changeLanguage!==changeLanguage)return window.changeLanguage(value);toast('Модуль оформления ещё загружается.');}

/* =====================================================
   CHAT INFORMATION
===================================================== */

async function openChatInfo(){if(typeof window.openChatInfo==='function'&&window.openChatInfo!==openChatInfo)return window.openChatInfo();toast('Модуль сведений о чате ещё загружается.');}

async function addGroupMember(){if(typeof window.addGroupMember==='function'&&window.addGroupMember!==addGroupMember)return window.addGroupMember();toast('Модуль участников ещё загружается.');}

/* =====================================================
   CHANNELS
===================================================== */

async function loadChannels(){if(typeof window.loadChannels==='function'&&window.loadChannels!==loadChannels)return window.loadChannels();toast('Модуль каталога каналов ещё загружается.');}
async function createChannel(){if(typeof window.createChannel==='function'&&window.createChannel!==createChannel)return window.createChannel();toast('Модуль создания канала ещё загружается.');}
async function openChannel(id){if(typeof window.openChannel==='function'&&window.openChannel!==openChannel)return window.openChannel(id);toast('Модуль каналов ещё загружается.');}

async function publishChannelPost(){if(typeof window.publishChannelPost==='function'&&window.publishChannelPost!==publishChannelPost)return window.publishChannelPost();toast('Модуль публикаций канала ещё загружается.');}
async function reactToPost(postId,emoji){if(typeof window.reactToPost==='function'&&window.reactToPost!==reactToPost)return window.reactToPost(postId,emoji);toast('Модуль реакций канала ещё загружается.');}

/* =====================================================
   MUSIC
===================================================== */

async function uploadMusic(){if(typeof window.uploadMusic==='function'&&window.uploadMusic!==uploadMusic)return window.uploadMusic();toast('Модуль музыки ещё загружается.');}

async function loadMusic(){if(typeof window.loadMusic==='function'&&window.loadMusic!==loadMusic)return window.loadMusic();if(typeof window.rimOpenMusic==='function')return window.rimOpenMusic();toast('Модуль музыки ещё загружается.');}

/* =====================================================
   SECTIONS / MODALS
===================================================== */

function showSection(section){if(typeof window.showSection==='function'&&window.showSection!==showSection)return window.showSection(section);toast('Модуль навигации ещё не готов.');}

function showModal(html){if(typeof window.showModal==='function'&&window.showModal!==showModal)return window.showModal(html);toast('Модуль модальных окон ещё не готов.');}

function closeModal(){if(typeof window.closeModal==='function'&&window.closeModal!==closeModal)return window.closeModal();toast('Модуль модальных окон ещё не готов.');}

/* =====================================================
   ANDROID KEYBOARD FIX
===================================================== */

function updateViewport(){if(typeof window.updateViewport==='function'&&window.updateViewport!==updateViewport)return window.updateViewport();const vv=window.visualViewport;document.documentElement.style.setProperty("--app-height",(vv?vv.height:window.innerHeight)+"px");}

/* Viewport listeners: modular ViewportController installs when app binds; keep minimal early boot. */
if(window.updateViewport===updateViewport){const vv=window.visualViewport;if(vv){vv.addEventListener("resize",updateViewport);vv.addEventListener("scroll",updateViewport);}window.addEventListener("resize",updateViewport);}

/* =====================================================
   PWA SERVICE WORKER
===================================================== */

async function registerServiceWorker(){if(!("serviceWorker" in navigator))return;try{await navigator.serviceWorker.register("/service-worker.js");}catch(e){console.warn("SW register failed",e);}}

(async function start(){
  updateViewport();registerServiceWorker();
  const {data,error}=await db.auth.getSession();
  if(error){const s=document.getElementById("authStatus");if(s)s.textContent=error.message;return;}
  if(data.session?.user){currentUser=data.session.user;window.currentUser=currentUser;try{await initializeApp();}catch(error){reportRimStartupFailure(error);}}
})();

window.db=db;window.currentUser=currentUser;window.currentProfile=currentProfile;window.conversations=conversations;window.activeConversation=activeConversation;window.messagesCache=messagesCache;window.replyTarget=replyTarget;window.currentTheme=currentTheme;window.currentLanguage=currentLanguage;window.currentChannel=currentChannel;
const __rimMirrorState=()=>{window.currentUser=currentUser;window.currentProfile=currentProfile;window.conversations=conversations;window.activeConversation=activeConversation;window.messagesCache=messagesCache;window.replyTarget=replyTarget;window.currentTheme=currentTheme;window.currentLanguage=currentLanguage;window.currentChannel=currentChannel;};
window.__rimMirrorLegacyState=__rimMirrorState;
window.__RIM_SET_CURRENT_USER=user=>{currentUser=user||null;window.currentUser=currentUser;try{window.__rimMirrorLegacyState?.();}catch(_){}};

function rimOpenAttachSheet(){if(typeof window.rimOpenAttachSheet==='function'&&window.rimOpenAttachSheet!==rimOpenAttachSheet)return window.rimOpenAttachSheet();toast('Модуль вложений ещё загружается.');}
// ComposerChromeController owns attach and microphone click listeners.
// Do not bind a second mic listener here: two toggles per tap can stop and
// immediately restart MediaRecorder on the same user gesture.
window.rimOpenAttachSheet=rimOpenAttachSheet;
