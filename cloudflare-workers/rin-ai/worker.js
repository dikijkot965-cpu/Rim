const MODEL_DEFAULT = "@cf/google/gemma-4-26b-a4b-it";
const MODELS = new Set([MODEL_DEFAULT]);
const HTML = "<!doctype html>\n<html lang=\"ru\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><meta name=\"theme-color\" content=\"#101114\"><title>RIN — Русская Императорская Нейросеть</title>\n<style>\n:root{color-scheme:dark;--bg:#101114;--panel:#15171c;--panel2:#1c1f25;--line:#30343d;--gold:#e4a04a;--gold2:#f2c184;--text:#f1f2f4;--muted:#9298a4;--danger:#d97777;font-family:Inter,system-ui,-apple-system,sans-serif}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);height:100dvh}button,input,textarea,select{font:inherit}button{cursor:pointer}.hidden{display:none!important}.auth{min-height:100dvh;display:grid;place-items:center;padding:22px;background:radial-gradient(ellipse at 50% 30%,#2b241b 0,#101114 58%)}.auth-card{width:min(440px,100%);padding:32px;border:1px solid #51402b;border-radius:20px;background:#17191e;box-shadow:0 24px 90px #0008}.brand{display:flex;align-items:center;gap:13px}.mark{width:48px;height:48px;border:1px solid #79552e;border-radius:15px;display:grid;place-items:center;color:var(--gold);font:30px Georgia}.brand b{letter-spacing:.14em;font-size:15px}.brand small{display:block;color:var(--muted);font-size:10px;letter-spacing:.14em;margin-top:4px}.auth h1{font:500 38px/1.08 Georgia;margin:30px 0 12px}.auth h1 span{color:var(--gold2)}.muted{color:var(--muted);line-height:1.65;font-size:13px}.primary{border:0;border-radius:11px;background:var(--gold);color:#17130f;padding:12px 16px;font-weight:750}.secondary{border:1px solid var(--line);background:#22252b;color:#d7dbe2;border-radius:10px;padding:9px 12px}.danger{border:1px solid #744343;background:#2a1c1c;color:#e6a1a1;border-radius:10px;padding:8px 11px}.app{height:100dvh;display:grid;grid-template-columns:265px minmax(0,1fr)}.mobile-history{display:none}.side{background:#14161a;border-right:1px solid var(--line);padding:17px 13px;display:flex;flex-direction:column;min-height:0}.side .brand{padding:4px 5px 20px}.side .mark{width:39px;height:39px;border-radius:12px;font-size:25px}.new{width:100%;background:#282119;border:1px solid #76552f;color:var(--gold2);border-radius:11px;padding:12px;font-weight:700;text-align:left}.hist-label{margin:20px 8px 8px;color:#777e89;font-size:10px;letter-spacing:.15em;text-transform:uppercase}.history{display:grid;gap:4px;overflow:auto}.history button{background:none;border:0;color:#bbc0c9;text-align:left;padding:10px;border-radius:8px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.history button.active,.history button:hover{background:#252830;color:white}.side-bottom{margin-top:auto;border-top:1px solid var(--line);padding-top:12px;display:grid;gap:9px}.mode-line{display:flex;align-items:center;justify-content:space-between;gap:8px;color:var(--muted);font-size:11px}.mode-line select{max-width:130px}.side-actions{display:flex;gap:7px;flex-wrap:wrap}.side-actions button{flex:1;font-size:11px}.main{min-width:0;display:flex;flex-direction:column}.top{height:62px;border-bottom:1px solid var(--line);display:flex;align-items:center;justify-content:space-between;padding:0 22px;gap:12px}.top-title{font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.top-right{display:flex;align-items:center;gap:8px}.model{font-size:10px;color:#d7b17d;border:1px solid #5a442b;background:#261f17;padding:7px 10px;border-radius:99px;white-space:nowrap}.scroll{flex:1;overflow:auto}.wrap{width:min(850px,100%);margin:auto;padding:30px 24px}.welcome{margin:7vh auto 0;max-width:650px}.eyebrow{color:var(--gold);font-size:10px;letter-spacing:.2em;text-transform:uppercase}.welcome h1{font:500 clamp(36px,6vw,55px)/1.06 Georgia;margin:16px 0}.welcome h1 span{color:#f0b86f}.welcome p{color:#a5abb5;line-height:1.7;font-size:14px}.cards{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:28px}.cards button{background:#17191e;border:1px solid var(--line);border-radius:12px;padding:15px;text-align:left;color:#ddd}.cards button b{display:block;font-size:12px;margin-bottom:6px}.cards button span{font-size:11px;color:var(--muted)}.messages{display:grid;gap:23px}.msg{display:grid;grid-template-columns:32px minmax(0,1fr);gap:12px;line-height:1.7;font-size:14px}.msg.user{grid-template-columns:minmax(0,1fr) 32px}.msg.user .body{grid-column:1;grid-row:1;justify-self:end;background:#20232a;border:1px solid #30343d;border-radius:14px 5px 14px 14px;padding:12px 15px;max-width:92%}.msg.user .avatar{grid-column:2;grid-row:1}.avatar{width:31px;height:31px;border-radius:10px;background:#2b231a;color:#f0b86f;display:grid;place-items:center;font:18px Georgia}.body{white-space:pre-wrap;overflow-wrap:anywhere;padding:2px 0}.msg-actions{grid-column:2;display:flex;gap:7px;margin-top:-5px;flex-wrap:wrap}.message-time{font-size:9px;line-height:1.2;color:#69717d;letter-spacing:.02em}.assistant-time{text-align:left;margin:0 0 4px}.assistant-time:last-child{margin:4px 0 0}.user-time{text-align:right;margin:5px 1px 0}.copy-message{border:1px solid #343943;background:#1a1d22;color:#aeb5c0;border-radius:8px;padding:5px 9px;font-size:10px}.copy-message:hover{border-color:#76552f;color:#f0b86f}.composer{border-top:1px solid var(--line);padding:14px 18px 16px}.box{width:min(850px,100%);margin:auto;border:1px solid #373b44;background:#1a1d22;border-radius:15px;padding:10px}.box textarea{width:100%;min-height:54px;max-height:190px;resize:vertical;border:0;outline:0;background:none;color:#fff;padding:8px;font:14px/1.5 inherit}.sendrow{display:flex;justify-content:space-between;align-items:center;color:#777e89;font-size:10px}.send{background:var(--gold);border:0;border-radius:9px;width:38px;height:35px;font-size:18px;font-weight:bold}.send:disabled{opacity:.4}.note{text-align:center;color:#666d77;font-size:10px;margin-top:9px}.modal-back{position:fixed;inset:0;background:#000a;display:grid;place-items:center;padding:16px;z-index:20}.modal{width:min(680px,100%);max-height:88dvh;overflow:auto;background:#17191e;border:1px solid var(--line);border-radius:16px;padding:20px}.modal h2{font:500 24px Georgia;margin:0 0 15px}.field{display:grid;gap:6px;margin:12px 0}.field label{color:#c3c8d1;font-size:12px}.field input,.field textarea,.field select,.mode-line select{width:100%;background:#101216;color:var(--text);border:1px solid #3a3f49;border-radius:9px;padding:10px;outline:none}.field textarea{min-height:100px;resize:vertical}.modal-actions{display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;margin-top:16px}.chat-access-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 0;border-bottom:1px solid var(--line)}.chat-access-row b{font-size:13px}.chat-access-row small{display:block;color:var(--muted);font-size:11px;margin-top:3px}.status{font-size:11px;color:var(--gold2)}.toast{position:fixed;bottom:18px;left:50%;transform:translateX(-50%);background:#282b32;border:1px solid #484e59;padding:10px 14px;border-radius:10px;z-index:40;font-size:12px;max-width:90vw}.quota{font-size:10px;color:var(--muted)}@media(max-width:760px){.app{grid-template-columns:1fr}.side{display:none}.side.mobile-open{display:flex;position:fixed;z-index:30;inset:0 auto 0 0;width:min(86vw,320px);height:100dvh;box-shadow:18px 0 55px #000b}.mobile-history{display:inline-flex}.top{height:auto;min-height:62px;flex-wrap:wrap;padding:8px 13px}.top-title{flex:1 1 100%;font-size:12px}.top-right{width:100%;justify-content:flex-end}.top-right button{padding:7px 9px;font-size:11px}.wrap{padding:22px 15px}.welcome{margin-top:4vh}.cards{grid-template-columns:1fr}.composer{padding:10px 12px 14px}.model{display:none}}\n</style></head>\n<body>\n<section class=\"auth\" id=\"authGate\"><div class=\"auth-card\"><div class=\"brand\"><div class=\"mark\">R</div><div><b>RIN</b><small>РУССКАЯ ИМПЕРАТОРСКАЯ НЕЙРОСЕТЬ</small></div></div><h1>Интеллект без<br><span>лишних границ.</span></h1><p class=\"muted\">Войдите через свою учётную запись RIM ID. Отдельная регистрация в RIN не нужна. Ваши диалоги и настройки будут привязаны к аккаунту RIM.</p><button class=\"primary\" id=\"login\" style=\"width:100%;margin-top:18px\">Войти через RIM ID</button><p class=\"muted\" id=\"authStatus\" style=\"margin-top:12px\">Доступ к перепискам RIM по умолчанию выключен.</p></div></section>\n<div class=\"app hidden\" id=\"app\">\n<aside class=\"side\"><div class=\"brand\"><div class=\"mark\">R</div><div><b>RIN</b><small>РУССКАЯ НЕЙРОСЕТЬ</small></div></div><button class=\"new\" id=\"new\">＋ Новый диалог</button><div class=\"hist-label\">История диалогов</div><div class=\"history\" id=\"history\"></div><div class=\"side-bottom\"><div class=\"mode-line\"><span>Хранение истории</span><select id=\"storageMode\"><option value=\"browser\">Браузер · 30</option><option value=\"server\">Сервер · 10</option></select></div><div class=\"quota\" id=\"quota\">Лимит: —</div><div class=\"side-actions\"><button class=\"secondary\" id=\"settings\">Персонализация</button><button class=\"secondary\" id=\"shared\">Доступ к чатам</button></div><div class=\"side-actions\"><button class=\"secondary hidden\" id=\"admin\">Лимиты</button><button class=\"secondary\" id=\"logout\">Выйти</button></div></div></aside>\n<main class=\"main\"><header class=\"top\"><b class=\"top-title\" id=\"title\">Новый диалог</b><div class=\"top-right\"><button class=\"secondary mobile-history\" id=\"historyToggle\" type=\"button\">История</button><span class=\"model\">Gemma 4 · 26B A4B</span><button class=\"secondary\" id=\"exportChat\" title=\"Сохранить текущий диалог в Markdown\">Экспорт .md</button><button class=\"secondary\" id=\"rename\">Переименовать</button><button class=\"danger\" id=\"delete\">Удалить</button></div></header><section class=\"scroll\" id=\"scroll\"><div class=\"wrap\"><div class=\"welcome\" id=\"welcome\"><div class=\"eyebrow\">Русская Императорская Нейросеть</div><h1>Интеллект без<br><span>лишних границ.</span></h1><p>Исследования, анализ, программирование и творчество. С характером, памятью диалогов и настройками под пользователя.</p><div class=\"cards\"><button data-p=\"Составь подробный план изучения новой технической темы с практическими этапами.\"><b>📚 Изучить сложную тему</b><span>Структурированный разбор с примерами.</span></button><button data-p=\"Помоги спроектировать архитектуру программного продукта: компоненты, API, база данных, безопасность и тесты.\"><b>⌘ Спроектировать приложение</b><span>Архитектура, API и тестирование.</span></button><button data-p=\"Разбери эту задачу пошагово, проверь допущения и покажи альтернативные решения.\"><b>◈ Разобрать задачу</b><span>Проверка предположений и альтернативы.</span></button><button data-p=\"Отдели подтверждённые факты от гипотез в небольшом исследовании выбранной темы.\"><b>⌕ Провести исследование</b><span>Факты, гипотезы и выводы.</span></button></div></div><div class=\"messages\" id=\"messages\"></div></div></section><div class=\"composer\"><div class=\"box\"><textarea id=\"input\" placeholder=\"Напишите сообщение РИН…\" rows=\"2\"></textarea><div class=\"sendrow\"><span>Enter — отправить · Shift + Enter — новая строка</span><button class=\"send\" id=\"send\" disabled>↑</button></div></div><div class=\"note\">РИН может ошибаться. Проверяйте важные сведения по надёжным источникам.</div></div></main></div>\n<div class=\"modal-back hidden\" id=\"modalBack\"><section class=\"modal\" id=\"modal\"></section></div><div class=\"toast hidden\" id=\"toast\"></div>\n<script>\n(()=>{'use strict';\nconst RIM_ORIGIN='https://dikijkot965-cpu.github.io',RIM_URL=RIM_ORIGIN+'/Rim/?rin_popup=1';\nconst $=id=>document.getElementById(id);const state={token:null,user:null,settings:null,policy:null,mode:'browser',chats:[],activeId:null,messages:[],busy:false,quota:null,embedded:new URLSearchParams(location.search).get('embedded')==='1',loginPopup:null};\nconst localKey=()=> 'rin.chats.v2:'+String(state.user?.id||'anonymous');\nfunction toast(text){const el=$('toast');el.textContent=text;el.classList.remove('hidden');clearTimeout(state.toastTimer);state.toastTimer=setTimeout(()=>el.classList.add('hidden'),3200)}\nfunction authHeaders(){return state.token?{Authorization:'Bearer '+state.token}:{}}\nasync function post(path,body={},opts={}){const r=await fetch(path,{method:'POST',headers:{'content-type':'application/json',...authHeaders()},body:JSON.stringify(body),credentials:'same-origin'});const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||d.detail||('HTTP '+r.status));return d}\nasync function api(action,payload={}){const d=await post('/api/rin',{action,...payload});if(d.ok===false)throw Error(d.error||'Запрос отклонён');return d.result??d}\nfunction showAuth(message){$('authGate').classList.remove('hidden');$('app').classList.add('hidden');if(state.embedded){$('login').hidden=true;if(!message)message='Ожидаем защищённую сессию из RIM…'}if(message)$('authStatus').textContent=message}\nfunction showApp(){ $('authGate').classList.add('hidden');$('app').classList.remove('hidden'); }\nasync function acceptToken(token){state.token=token;await bootstrap();}\nasync function login(){if(state.embedded){window.parent.postMessage({type:'RIN_AUTH_REQUEST'},RIM_ORIGIN);$('authStatus').textContent='Запрашиваем подтверждение у RIM…';return}const popup=window.open('about:blank','rin-rim-id-login','popup,width=520,height=720');if(!popup){toast('Разрешите всплывающее окно для входа через RIM ID.');return}state.loginPopup=popup;$('authStatus').textContent='Подготавливаем защищённый вход RIM ID…';try{const response=await fetch('/auth/start',{credentials:'same-origin'});const data=await response.json();if(!response.ok||!data.auth_url)throw Error(data.error||'Не удалось начать вход RIM ID');popup.location.replace(data.auth_url);$('authStatus').textContent='Подтвердите вход в открывшемся окне RIM.'}catch(error){popup.close();state.loginPopup=null;showAuth('Ошибка начала авторизации: '+error.message)}}\nwindow.addEventListener('message',event=>{if(event.origin===location.origin&&event.data?.type==='RIN_OAUTH_COMPLETE'&&event.source===state.loginPopup){state.loginPopup=null;bootstrap().catch(e=>showAuth('Ошибка авторизации: '+e.message));return}if(event.origin!==RIM_ORIGIN)return;if(state.embedded&&event.source!==window.parent)return;if(event.data?.type==='RIN_AUTH_ERROR'){if(state.embedded)showAuth('Не удалось получить сессию RIM. Войдите в RIM и повторно откройте РИН.');return}if(event.data?.type==='RIN_SIGNED_OUT'){state.token=null;state.user=null;showAuth('Сессия RIM завершена. Войдите в RIM повторно.');return}if(event.data?.type!=='RIN_AUTH'||!event.data.access_token)return;if(!state.embedded&&state.loginPopup&&event.source!==state.loginPopup)return;acceptToken(event.data.access_token).catch(e=>showAuth('Ошибка сессии RIM: '+e.message))});\nif(state.embedded)window.parent.postMessage({type:'RIN_AUTH_REQUEST'},RIM_ORIGIN);\nasync function bootstrap(){try{const profile=await api('profile');state.user=profile.user;state.settings=profile.settings;state.policy=profile.policy;state.mode=profile.settings.storage_mode||'browser';$('storageMode').value=state.mode;showApp();await loadChats();await detectAdmin();render();}catch(e){state.token=null;showAuth('Не удалось подтвердить RIM ID: '+e.message)}}\nasync function detectAdmin(){try{await api('admin_get_policy');$('admin').classList.remove('hidden')}catch{$('admin').classList.add('hidden')}}\nfunction loadLocal(){try{const value=JSON.parse(localStorage.getItem(localKey())||'[]');return Array.isArray(value)?value:[]}catch{return[]}}\nfunction saveLocal(){try{localStorage.setItem(localKey(),JSON.stringify(state.chats))}catch{toast('Недостаточно места в браузере для сохранения истории.')}}\nasync function loadChats(){if(state.mode==='server'){const result=await api('list_chats');state.chats=result.chats||[]}else state.chats=loadLocal();if(!state.chats.length){await createChat(false)}else{state.activeId=state.chats[0].id;await loadMessages()}}\nasync function createChat(renderNow=true){if(state.mode==='server'){const result=await api('create_chat');state.chats.unshift(result.chat);state.activeId=result.chat.id}else{const chat={id:'local-'+crypto.randomUUID(),title:'Новый диалог',messages:[],updated_at:new Date().toISOString()};state.chats.unshift(chat);state.activeId=chat.id;saveLocal()}await loadMessages();if(renderNow)render()}\nasync function loadMessages(){const chat=state.chats.find(x=>x.id===state.activeId);if(!chat){state.messages=[];return}if(state.mode==='server'){const result=await api('list_messages',{conversation_id:chat.id});state.messages=(result.messages||[]).map(m=>({id:m.id,role:m.role,content:m.content,created_at:m.created_at}))}else state.messages=Array.isArray(chat.messages)?chat.messages:[]}\nfunction render(){const chat=state.chats.find(x=>x.id===state.activeId);$('title').textContent=chat?.title||'Новый диалог';$('welcome').style.display=state.messages.length?'none':'block';$('messages').replaceChildren();for(const m of state.messages)addMessage(m.role,m.content,m);$('history').replaceChildren();state.chats.forEach(chat=>{const b=document.createElement('button');b.textContent=chat.title||'Новый диалог';b.className=chat.id===state.activeId?'active':'';b.onclick=async()=>{state.activeId=chat.id;$('app').querySelector('.side')?.classList.remove('mobile-open');await loadMessages();render()};$('history').append(b)});$('scroll').scrollTop=$('scroll').scrollHeight}\nfunction exportChat(){const chat=state.chats.find(x=>x.id===state.activeId);if(!chat||!state.messages.length){toast('В этом диалоге пока нет сообщений.');return}const title=String(chat.title||'Диалог РИН').trim()||'Диалог РИН';const stamp=new Date().toISOString();const body=['# '+title,'','Экспортировано из РИН: '+stamp,'','---','',...state.messages.map(m=>'## '+(m.role==='user'?'Пользователь':'РИН')+'\\n\\n'+String(m.content??'').replace(/\\r\\n?/g,'\\n'))].join('\\n\\n');const blob=new Blob(['\\uFEFF',body],{type:'text/markdown;charset=utf-8'});const url=URL.createObjectURL(blob);const link=document.createElement('a');const safe=title.replace(/[\\\\/:*?\"<>|]+/g,'-').replace(/\\s+/g,' ').slice(0,70)||'rin-chat';link.href=url;link.download=safe+'.md';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('Диалог сохранён в Markdown.');}\nasync function copyMessage(content,button){const original=button.textContent;try{if(navigator.clipboard&&window.isSecureContext){await navigator.clipboard.writeText(content)}else{const area=document.createElement('textarea');area.value=content;area.setAttribute('readonly','');area.style.position='fixed';area.style.opacity='0';document.body.append(area);area.select();const copied=document.execCommand('copy');area.remove();if(!copied)throw Error('Копирование недоступно в этом браузере')}button.textContent='Скопировано';toast('Ответ РИН скопирован.');setTimeout(()=>{button.textContent=original},1400)}catch(e){button.textContent=original;toast('Не удалось скопировать. Выделите текст вручную.')}}\nfunction formatStamp(value){if(!value)return '';const d=new Date(value);if(Number.isNaN(d.getTime()))return '';return new Intl.DateTimeFormat('ru-RU',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}).format(d)}\nfunction addMessage(role,content,meta={}){const el=document.createElement('div');el.className='msg '+role;const avatar=document.createElement('div');avatar.className='avatar';avatar.textContent=role==='user'?'Я':'R';const body=document.createElement('div');body.className='body';const stamp=formatStamp(meta.created_at);if(role==='assistant'&&stamp){const top=document.createElement('div');top.className='message-time assistant-time';top.textContent=stamp;body.append(top)}const text=document.createElement('div');text.className='message-content';text.textContent=content;body.append(text);if(role==='user'&&stamp){const time=document.createElement('div');time.className='message-time user-time';time.textContent=stamp;body.append(time)}if(role==='assistant'&&stamp){const bottom=document.createElement('div');bottom.className='message-time assistant-time';bottom.textContent=stamp;body.append(bottom)}el.append(avatar,body);if(role==='assistant'&&content!=='РИН формулирует ответ…'&&!String(content).startsWith('Ошибка: ')){const actions=document.createElement('div');actions.className='msg-actions';const copy=document.createElement('button');copy.type='button';copy.className='copy-message';copy.textContent='Копировать';copy.title='Скопировать ответ РИН';copy.onclick=()=>copyMessage(String(content??''),copy);const forward=document.createElement('button');forward.type='button';forward.className='copy-message';forward.textContent='Переслать';forward.onclick=()=>forwardMessage(String(content??''));const like=document.createElement('button');like.type='button';like.className='copy-message';like.textContent='👍';like.title='Полезный ответ';like.onclick=()=>rateMessage(meta.id||crypto.randomUUID(),1,String(content??''));const dislike=document.createElement('button');dislike.type='button';dislike.className='copy-message';dislike.textContent='👎';dislike.title='Оценить ответ';dislike.onclick=()=>rateMessage(meta.id||crypto.randomUUID(),-1,String(content??''));actions.append(copy,forward,like,dislike);el.append(actions)}$('messages').append(el);return body}\nasync function send(text){if(state.busy)return;text=(text||$('input').value).trim();if(!text)return;if(!state.activeId)await createChat(false);const chat=state.chats.find(x=>x.id===state.activeId);state.busy=true;$('send').disabled=true;$('input').value='';if(chat.title==='Новый диалог'){chat.title=text.slice(0,44);if(state.mode==='server')await api('rename_chat',{conversation_id:chat.id,title:chat.title});else saveLocal()}if(state.mode==='browser'){state.messages.push({id:crypto.randomUUID(),role:'user',content:text,created_at:new Date().toISOString()});chat.messages=state.messages.slice();chat.updated_at=new Date().toISOString();saveLocal()}render();const target=addMessage('assistant','РИН формулирует ответ…');try{const body=state.mode==='server'?{storage_mode:'server',conversation_id:chat.id,message:text}:{storage_mode:'browser',messages:state.messages.map(m=>({role:m.role,content:m.content}))};const result=await post('/api/chat',body);if(!result.response)throw Error('Модель вернула пустой ответ');state.quota=result.quota||null;if(state.mode==='browser'){state.messages.push({id:crypto.randomUUID(),role:'assistant',content:result.response,created_at:new Date().toISOString()});chat.messages=state.messages.slice();saveLocal()}else await loadMessages();render();if(state.quota)$('quota').textContent='Сегодня использовано '+state.quota.used+' из '+state.quota.limit+' генераций';}catch(e){target.textContent='Ошибка: '+e.message;toast(e.message)}finally{state.busy=false;$('send').disabled=!$('input').value.trim();}}\nfunction openModal(html){$('modal').innerHTML=html;$('modalBack').classList.remove('hidden')}\nfunction closeModal(){$('modalBack').classList.add('hidden');$('modal').replaceChildren()}\nasync function openSettings(){const s=state.settings||{},style=s.speech_style||{sharpness:55,warmth:35,irony:60};openModal('<h2>Манера РИН</h2><p class=\"muted\">Основа личности неизменна: российская имперская позиция и сдержанная ирония Печорина. Здесь можно настроить только подачу.</p><div class=\"field\"><label>Резкость · <output id=\"vSharp\">'+(style.sharpness??55)+'</output>/100</label><input id=\"sSharp\" type=\"range\" min=\"0\" max=\"100\" value=\"'+(style.sharpness??55)+'\"></div><div class=\"field\"><label>Теплота · <output id=\"vWarm\">'+(style.warmth??35)+'</output>/100</label><input id=\"sWarm\" type=\"range\" min=\"0\" max=\"100\" value=\"'+(style.warmth??35)+'\"></div><div class=\"field\"><label>Ирония · <output id=\"vIrony\">'+(style.irony??60)+'</output>/100</label><input id=\"sIrony\" type=\"range\" min=\"0\" max=\"100\" value=\"'+(style.irony??60)+'\"></div><div class=\"field\"><label>Длина ответов</label><select id=\"sLength\"><option value=\"short\">Кратко</option><option value=\"average\">Средне</option><option value=\"above_average\">Чуть выше среднего</option><option value=\"detailed\">Подробно</option></select></div><div class=\"field\"><label>Дополнительные инструкции</label><textarea id=\"sCustom\" maxlength=\"2000\" placeholder=\"Например: чаще приводи исторические примеры, используй таблицы…\"></textarea></div><div class=\"modal-actions\"><button class=\"secondary\" id=\"cancel\">Отмена</button><button class=\"primary\" id=\"saveSettings\">Сохранить</button></div>');$('sLength').value=s.response_length||'above_average';$('sCustom').value=s.custom_instructions||'';[['sSharp','vSharp'],['sWarm','vWarm'],['sIrony','vIrony']].forEach(([id,out])=>$(id).oninput=()=>$(out).textContent=$(id).value);$('cancel').onclick=closeModal;$('saveSettings').onclick=async()=>{try{const r=await api('settings_update',{response_length:$('sLength').value,speech_style:{sharpness:Number($('sSharp').value),warmth:Number($('sWarm').value),irony:Number($('sIrony').value)},custom_instructions:$('sCustom').value});state.settings=r.settings;closeModal();toast('Манера РИН обновлена. Основа личности сохранена.')}catch(e){toast(e.message)}}}\nasync function analyzeOwnChat(id,title){closeModal();toast('РИН анализирует только ваши собственные сообщения…');try{const result=await post('/api/analyze-own-messages',{conversation_id:id});if(!result.response)throw Error('Пустой результат анализа');openModal('<h2>Анализ ваших сообщений</h2><p class=\"muted\">'+escapeText(title||'Переписка')+' · использованы только сообщения, отправленные вами.</p><div style=\"white-space:pre-wrap;line-height:1.65;font-size:13px;color:#e5e7eb;max-height:58dvh;overflow:auto\">'+escapeText(result.response)+'</div><div class=\"modal-actions\"><button class=\"secondary\" id=\"analysisCopy\">Копировать</button><button class=\"primary\" id=\"analysisClose\">Закрыть</button></div>');$('analysisClose').onclick=closeModal;$('analysisCopy').onclick=()=>copyMessage(result.response,$('analysisCopy'))}catch(e){toast('Анализ не выполнен: '+e.message)}}\nasync function openShared(){try{const r=await api('list_shared_chats');const rows=r.chats||[];let html='<h2>Анализ и доступ к перепискам RIM</h2><p class=\"muted\">«Анализ моих сообщений» работает по вашему единоличному запросу и передаёт РИН только текст, который отправили вы. Сообщения собеседников не читаются. Автоматический триггер и ответы РИН в общей переписке требуют согласия всех участников. Секретные и E2E-чаты исключены из анализа.</p>';if(!rows.length)html+='<p class=\"muted\">Обычных доступных переписок пока нет.</p>';for(const chat of rows){const on=chat.consent?.read_enabled===true;html+='<div class=\"chat-access-row\"><div style=\"min-width:0;flex:1\"><b>'+escapeText(chat.title||'Без названия')+'</b><small>'+escapeText(chat.type||'чат')+' · '+(on?'ваше согласие для триггера включено':'автоматический доступ выключен')+'</small></div><div style=\"display:flex;gap:6px;flex-wrap:wrap\"><button class=\"secondary\" data-analyze-id=\"'+escapeText(chat.id)+'\" data-title=\"'+escapeText(chat.title||'Переписка')+'\">Мои сообщения</button><button class=\"'+(on?'danger':'secondary')+'\" data-chat-id=\"'+escapeText(chat.id)+'\" data-enabled=\"'+(on?'1':'0')+'\">'+(on?'Отключить триггер':'Настроить триггер')+'</button></div></div>'}html+='<div class=\"modal-actions\"><button class=\"secondary\" id=\"closeShared\">Закрыть</button></div>';openModal(html);$('closeShared').onclick=closeModal;$('modal').querySelectorAll('[data-analyze-id]').forEach(btn=>btn.onclick=()=>analyzeOwnChat(btn.dataset.analyzeId,btn.dataset.title));$('modal').querySelectorAll('[data-chat-id]').forEach(btn=>btn.onclick=async()=>{const id=btn.dataset.chatId,enabled=btn.dataset.enabled!=='1';try{await api('grant_chat_access',{conversation_id:id,enabled});window.parent.postMessage({type:'RIN_REFRESH_SUBSCRIPTIONS'},RIM_ORIGIN);toast(enabled?'Согласие сохранено. Автоматический триггер заработает только после согласия всех участников.':'Автоматический доступ отключён.');await openShared()}catch(e){toast(e.message)}})}catch(e){toast(e.message)}}\nfunction escapeText(v){return String(v??'').replace(/[&<>\"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',\"'\":'&#39;'}[c]))}\nasync function openAdmin(){try{const [p,f]=await Promise.all([api('admin_get_policy'),api('admin_list_feedback')]);const rows=f.feedback||[];let html='<h2>Императорская панель РИН</h2><p class=\"muted\">Лимиты генераций и обратная связь пользователей.</p><div class=\"field\"><label>Хранение в браузере · генераций/сутки</label><input id=\"aBrowser\" type=\"number\" min=\"1\" max=\"1000\" value=\"'+p.policy.browser_daily_limit+'\"></div><div class=\"field\"><label>Хранение на сервере · генераций/сутки</label><input id=\"aServer\" type=\"number\" min=\"1\" max=\"1000\" value=\"'+p.policy.server_daily_limit+'\"></div><div class=\"modal-actions\"><button class=\"secondary\" id=\"aCancel\">Закрыть</button><button class=\"primary\" id=\"aSave\">Сохранить лимиты</button></div><h2 style=\"margin-top:24px\">Оценки ответов · '+rows.length+'</h2>';if(!rows.length)html+='<p class=\"muted\">Оценок пока нет.</p>';for(const row of rows){html+='<div class=\"chat-access-row\" style=\"display:block\"><b>'+(row.rating===1?'👍 Полезный ответ':'👎 Замечание')+'</b><small>'+escapeText(row.created_at||'')+' · пользователь '+escapeText(String(row.user_id||'').slice(0,8))+'</small><p class=\"muted\">'+escapeText(row.reason||'Без пояснения')+'</p><div style=\"white-space:pre-wrap;font-size:12px;color:#c9cdd5\">'+escapeText(row.response_excerpt||'')+'</div></div>'}openModal(html);$('aCancel').onclick=closeModal;$('aSave').onclick=async()=>{try{const r=await api('admin_update_policy',{browser_daily_limit:Number($('aBrowser').value),server_daily_limit:Number($('aServer').value)});state.policy=r.policy;toast('Лимиты обновлены.');}catch(e){toast(e.message)}}}catch(e){toast('Императорские права не подтверждены: '+e.message)}}\nasync function rateMessage(messageId,rating,content){let reason=null;if(rating===-1){openModal('<h2>Что не так с ответом?</h2><div class=\"field\"><label>Причина дизлайка</label><select id=\"feedbackReason\"><option value=\"Фактическая ошибка\">Фактическая ошибка</option><option value=\"Неполный ответ\">Неполный ответ</option><option value=\"Не по теме\">Не по теме</option><option value=\"Манера речи\">Манера речи</option><option value=\"Непонятное объяснение\">Непонятное объяснение</option><option value=\"Другое\">Другое</option></select></div><div class=\"field\"><label>Комментарий (необязательно)</label><textarea id=\"feedbackDetails\" maxlength=\"350\" placeholder=\"Что именно исправить?\"></textarea></div><div class=\"modal-actions\"><button class=\"secondary\" id=\"fCancel\">Отмена</button><button class=\"primary\" id=\"fSend\">Отправить</button></div>');$('fCancel').onclick=closeModal;$('fSend').onclick=async()=>{const detail=$('feedbackDetails').value.trim();reason=$('feedbackReason').value+(detail?': '+detail:'');await submitRating(messageId,rating,reason,content);closeModal()};return}await submitRating(messageId,rating,null,content)}\nasync function submitRating(messageId,rating,reason,content){try{const result=await api('feedback_submit',{storage_mode:state.mode,message_id:messageId,rating,reason,response_excerpt:String(content||'').slice(0,3000),conversation_id:state.mode==='server'?state.activeId:null});if(result?.saved!==true)throw Error('Сервер не подтвердил сохранение оценки');toast(rating===1?'Спасибо за оценку.':'Замечание отправлено в императорскую панель.');return true}catch(e){toast('Не удалось сохранить оценку: '+e.message);return false}}\nfunction forwardMessage(content){if(!state.embedded){toast('Пересылка в чаты RIM доступна при открытии РИН внутри RIM.');return}window.parent.postMessage({type:'RIN_FORWARD_REQUEST',content:String(content||'').slice(0,24000)},RIM_ORIGIN)}\n$('exportChat').onclick=exportChat;$('login').onclick=login;$('historyToggle').onclick=()=> $('app').querySelector('.side')?.classList.toggle('mobile-open');$('new').onclick=()=>createChat();$('send').onclick=()=>send();$('settings').onclick=openSettings;$('shared').onclick=openShared;$('admin').onclick=openAdmin;$('logout').onclick=async()=>{try{await post('/api/auth/logout',{})}catch{}state.token=null;state.user=null;showAuth('Вы вышли из RIN.')};$('storageMode').onchange=async()=>{try{const r=await api('settings_update',{storage_mode:$('storageMode').value});state.settings=r.settings;state.mode=r.settings.storage_mode;await loadChats();render();toast('Режим хранения изменён.')}catch(e){$('storageMode').value=state.mode;toast(e.message)}};$('rename').onclick=async()=>{const chat=state.chats.find(x=>x.id===state.activeId);if(!chat)return;const title=prompt('Название диалога',chat.title||'');if(!title?.trim())return;try{if(state.mode==='server'){await api('rename_chat',{conversation_id:chat.id,title:title.trim()});}chat.title=title.trim().slice(0,120);if(state.mode==='browser')saveLocal();else await loadChats();render()}catch(e){toast(e.message)}};$('delete').onclick=async()=>{const chat=state.chats.find(x=>x.id===state.activeId);if(!chat||!confirm('Удалить этот диалог?'))return;try{if(state.mode==='server')await api('delete_chat',{conversation_id:chat.id});state.chats=state.chats.filter(x=>x.id!==chat.id);if(state.mode==='browser')saveLocal();state.activeId=state.chats[0]?.id||null;if(!state.activeId)await createChat(false);await loadMessages();render()}catch(e){toast(e.message)}};$('input').addEventListener('input',()=>{$('send').disabled=state.busy||!$('input').value.trim()});$('input').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();send()}});$('modalBack').addEventListener('click',e=>{if(e.target===$('modalBack'))closeModal()});document.querySelectorAll('[data-p]').forEach(b=>b.onclick=()=>send(b.dataset.p));\nif(state.embedded){$('login').hidden=true;showAuth('Ожидаем защищённую сессию из RIM…');window.parent.postMessage({type:'RIN_AUTH_REQUEST'},RIM_ORIGIN)}else{fetch('/api/auth/me').then(r=>r.ok?r.json():null).then(d=>{if(d?.ok&&d?.result){state.user=d.result.user;state.settings=d.result.settings;state.policy=d.result.policy;state.mode=state.settings.storage_mode||'browser';$('storageMode').value=state.mode;showApp();loadChats().then(detectAdmin).then(render)}else showAuth()}).catch(()=>showAuth())}\n})();\n</script></body></html>";
const SUPABASE_URL = "https://xxvcsaomkyknudoaixbs.supabase.co";
const SUPABASE_KEY = "sb_publishable_8uEQ0o-7uF66sPZi8EVp5g_SDHXXJx0";
const RIN_API = SUPABASE_URL + "/functions/v1/rim-rin";
const RIM_ORIGIN = "https://dikijkot965-cpu.github.io";
const RIM_URL = RIM_ORIGIN + "/Rim/";
const RIM_ID = SUPABASE_URL + "/functions/v1/rim-id";
const RIM_ID_CLIENT_ID = "9f7b1d5e-5c24-4c6b-8f7a-3d2e1a0b9c8d";
const RIM_ID_REDIRECT = "https://rin-ai.dikijkot965.workers.dev/auth/callback";
const json = (data, status = 200, extraHeaders = {}) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extraHeaders }
});
const cookieValue = (request, name) => {
  const raw = request.headers.get("cookie") || "";
  const part = raw.split(";").map(x => x.trim()).find(x => x.startsWith(name + "="));
  return part ? decodeURIComponent(part.slice(name.length + 1)) : "";
};
const SESSION_ENVELOPE_PREFIX = "rinenc:v1:";
const sessionEncoder = new TextEncoder();
const sessionDecoder = new TextDecoder();
const base64UrlEncode = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
const base64UrlDecode = value => {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - base64.length % 4) % 4));
  return Uint8Array.from(binary, ch => ch.charCodeAt(0));
};
async function sessionEncryptionKey(env) {
  const secret = String(env.RIN_SESSION_ENCRYPTION_KEY || "");
  if (secret.length < 32) throw new Error("session_encryption_key_missing_or_weak");
  const material = await crypto.subtle.importKey("raw", sessionEncoder.encode(secret), "HKDF", false, ["deriveKey"]);
  return await crypto.subtle.deriveKey({
    name: "HKDF",
    hash: "SHA-256",
    salt: sessionEncoder.encode("RIN_AUTH_SESSIONS_V1"),
    info: sessionEncoder.encode("AES_256_GCM")
  }, material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
async function encodeAuthSession(env, storageKey, value) {
  const key = await sessionEncryptionKey(env);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const additionalData = sessionEncoder.encode("RIN_AUTH_SESSIONS:v1:" + storageKey);
  const ciphertext = await crypto.subtle.encrypt({
    name: "AES-GCM", iv, additionalData
  }, key, sessionEncoder.encode(value));
  return SESSION_ENVELOPE_PREFIX + base64UrlEncode(iv) + "." + base64UrlEncode(new Uint8Array(ciphertext));
}
async function decodeAuthSession(env, storageKey, stored) {
  if (!stored.startsWith("rinenc:")) return stored; // Legacy values remain readable until their original KV TTL expires.
  const match = /^rinenc:v1:([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/.exec(stored);
  if (!match) throw new Error("invalid_session_envelope");
  const key = await sessionEncryptionKey(env);
  const iv = base64UrlDecode(match[1]);
  const ciphertext = base64UrlDecode(match[2]);
  const additionalData = sessionEncoder.encode("RIN_AUTH_SESSIONS:v1:" + storageKey);
  const plaintext = await crypto.subtle.decrypt({
    name: "AES-GCM", iv, additionalData
  }, key, ciphertext);
  return sessionDecoder.decode(plaintext);
}
async function getAuthSession(env, storageKey) {
  const stored = await env.AUTH_SESSIONS.get(storageKey);
  if (stored === null || stored === undefined) return null;
  return await decodeAuthSession(env, storageKey, stored);
}
async function putAuthSession(env, storageKey, value, options) {
  const encrypted = await encodeAuthSession(env, storageKey, value);
  return await env.AUTH_SESSIONS.put(storageKey, encrypted, options);
}
const bearer = request => (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
async function sessionToken(request, env) {
  const direct = bearer(request);
  if (direct) return direct;
  const id = cookieValue(request, "rin_session");
  if (!id || !env.AUTH_SESSIONS) return null;
  let raw;
  try { raw = await getAuthSession(env, "session:" + id); }
  catch (error) {
    console.error("rin_session_decrypt_failed", error?.name);
    return null;
  }
  if (!raw) return null;
  let record;
  try { record = JSON.parse(raw); } catch { return raw; }
  if (record.supabase_access_token) return record.supabase_access_token;
  if (!record.rim_id_access_token) return null;
  if (Number(record.expires_at || 0) > Date.now() + 60000) return record.rim_id_access_token;
  if (!record.rim_id_refresh_token) return null;
  const refreshed = await fetch(RIM_ID + "/token", {
    method: "POST",
    headers: { "content-type": "application/json", apikey: SUPABASE_KEY },
    body: JSON.stringify({ grant_type: "refresh_token", client_id: RIM_ID_CLIENT_ID, refresh_token: record.rim_id_refresh_token })
  });
  if (!refreshed.ok) return null;
  const next = await refreshed.json().catch(() => ({}));
  if (!next.access_token || !next.refresh_token) return null;
  record.rim_id_access_token = next.access_token;
  record.rim_id_refresh_token = next.refresh_token;
  record.expires_at = Date.now() + Number(next.expires_in || 3600) * 1000;
  try {
    await putAuthSession(env, "session:" + id, JSON.stringify(record), { expirationTtl: 2592000 });
  } catch (error) {
    console.error("rin_session_refresh_persist_failed", error?.name);
    return null;
  }
  return record.rim_id_access_token;
}
async function rinApi(token, body) {
  return await fetch(RIN_API, {
    method: "POST",
    headers: { "content-type": "application/json", apikey: SUPABASE_KEY, authorization: "Bearer " + token },
    body: JSON.stringify(body)
  });
}
async function authenticate(request, env) {
  const token = await sessionToken(request, env);
  if (!token) return null;
  return { token };
}
async function infer(request, env, body, token) {
  if (!env.AI) return json({ error: "Workers AI binding is not configured" }, 503);
  if (!Array.isArray(body.messages) && body.storage_mode !== "server") return json({ error: "Invalid messages" }, 400);
  const prepareResponse = await rinApi(token, {
    action: "prepare_generation",
    storage_mode: body.storage_mode,
    source: body.source,
    conversation_id: body.conversation_id,
    message: body.message,
    messages: body.messages
  });
  const prepared = await prepareResponse.json().catch(() => ({}));
  if (!prepareResponse.ok || prepared.ok === false) {
    const status = prepareResponse.status === 429 ? 429 : (prepareResponse.status || 502);
    return json({ error: prepared.error || "generation_preparation_failed", quota: prepared.quota }, status);
  }
  const context = prepared.result || prepared;
  if (!Array.isArray(context.messages) || !context.messages.length) return json({ error: "empty_generation_context" }, 502);
  const model = MODELS.has(body.model) ? body.model : MODEL_DEFAULT;
  const maxTokens = Math.min(Math.max(Number(body.max_tokens) || 900, 64), 1400);
  const result = await env.AI.run(model, {
    messages: context.messages,
    max_tokens: maxTokens,
    temperature: 0.78,
    stream: false,
    chat_template_kwargs: { enable_thinking: false }
  });
  const answer = String(result?.response ?? result?.choices?.[0]?.message?.content ?? "").trim();
  if (!answer) return json({ error: "empty_model_response" }, 502);
  const completeResponse = await rinApi(token, {
    action: "complete_generation",
    storage_mode: context.storage_mode || body.storage_mode,
    source: context.source || body.source,
    conversation_id: body.conversation_id,
    answer,
    model
  });
  const complete = await completeResponse.json().catch(() => ({}));
  if (!completeResponse.ok) return json({ error: "answer_generated_but_persistence_failed", response: answer, model, quota: context.quota }, 502);
  return json({ response: answer, model, quota: context.quota, saved: complete?.result?.saved === true });
}
async function ipKey(request) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(request.headers.get("CF-Connecting-IP") || "unknown"));
  return [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, "0")).join("").slice(0, 24);
}
export default { async fetch(request, env) {
  const url = new URL(request.url);
  if (url.pathname === "/" || url.pathname === "/index.html") {
    const embedded = url.searchParams.get("embedded") === "1";
    const page = embedded
      ? HTML
        .replace('id="login"', 'id="login" hidden')
        .replace("Доступ к перепискам RIM по умолчанию выключен.", "Ожидаем защищённую сессию из RIM…")
      : HTML;
    return new Response(page, { headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store, max-age=0, must-revalidate",
      "pragma": "no-cache",
      "x-content-type-options": "nosniff",
      "referrer-policy": "strict-origin-when-cross-origin",
      "content-security-policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'self' " + RIM_ORIGIN + "; base-uri 'none'"
    }});
  }
  if (url.pathname === "/api/health") return json({ ok: true, app: "RIN", version: "0.3.1", model: MODEL_DEFAULT, provider: "Cloudflare Workers AI" });
  if (url.pathname === "/api/models") return json({ default: MODEL_DEFAULT, models: [...MODELS].map(id => ({ id })) });
  if (url.pathname === "/auth/start" && request.method === "GET") {
    try {
    if (!env.AUTH_SESSIONS) return json({ error: "RIN session storage is not configured" }, 503);
    if (!env.RIN_SESSION_ENCRYPTION_KEY || String(env.RIN_SESSION_ENCRYPTION_KEY).length < 32) return json({ error: "session_encryption_not_configured" }, 503);
    const bytes = crypto.getRandomValues(new Uint8Array(48));
    const verifier = [...bytes].map(b => b.toString(16).padStart(2, "0")).join("");
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
    const challenge = btoa(String.fromCharCode(...new Uint8Array(digest))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
    const state = crypto.randomUUID();
    await putAuthSession(env, "oauth:" + state, JSON.stringify({ verifier }), { expirationTtl: 600 });
    const authUrl = new URL(RIM_URL);
    authUrl.searchParams.set("rin_oauth_start", "1");
    authUrl.searchParams.set("state", state);
    authUrl.searchParams.set("challenge", challenge);
    authUrl.searchParams.set("redirect_uri", RIM_ID_REDIRECT);
    return json({ auth_url: authUrl.toString() });
    } catch (error) {
      console.error("rin_oauth_start_failed", error?.name, error?.message, error?.stack);
      return json({ error: "oauth_start_failed", detail: String(error?.message || error).slice(0, 180) }, 500);
    }
  }
  if (url.pathname === "/auth/callback" && request.method === "GET") {
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    if (!code || !state || !env.AUTH_SESSIONS) return json({ error: "invalid_oauth_callback" }, 400);
    if (!env.RIN_SESSION_ENCRYPTION_KEY || String(env.RIN_SESSION_ENCRYPTION_KEY).length < 32) return json({ error: "session_encryption_not_configured" }, 503);
    const stateRaw = await getAuthSession(env, "oauth:" + state);
    if (!stateRaw) return json({ error: "oauth_state_expired" }, 400);
    const { verifier } = JSON.parse(stateRaw);
    const tokenResponse = await fetch(RIM_ID + "/token", {
      method: "POST",
      headers: { "content-type": "application/json", apikey: SUPABASE_KEY },
      body: JSON.stringify({ grant_type: "authorization_code", client_id: RIM_ID_CLIENT_ID, redirect_uri: RIM_ID_REDIRECT, code, code_verifier: verifier })
    });
    const tokenSet = await tokenResponse.json().catch(() => ({}));
    if (!tokenResponse.ok || !tokenSet.access_token || !tokenSet.refresh_token) {
      return json({ error: "rim_id_token_exchange_failed", detail: tokenSet.error || "invalid_token_response" }, 401);
    }
    const userInfoResponse = await fetch(RIM_ID + "/userinfo", {
      headers: { apikey: SUPABASE_KEY, authorization: "Bearer " + tokenSet.access_token }
    });
    const userInfo = await userInfoResponse.json().catch(() => ({}));
    if (!userInfoResponse.ok || !userInfo.sub || userInfo.sub !== tokenSet.user_id) return json({ error: "rim_id_userinfo_failed" }, 401);
    const id = crypto.randomUUID();
    const record = {
      rim_id_access_token: tokenSet.access_token,
      rim_id_refresh_token: tokenSet.refresh_token,
      user_id: userInfo.sub,
      expires_at: Date.now() + Number(tokenSet.expires_in || 3600) * 1000
    };
    await putAuthSession(env, "session:" + id, JSON.stringify(record), { expirationTtl: 2592000 });
    await env.AUTH_SESSIONS.delete("oauth:" + state);
    const html = `<!doctype html><meta charset="utf-8"><title>RIN — вход выполнен</title><p>RIM ID подтверждён. Возвращаемся в РИН…</p><script>if(window.opener){window.opener.postMessage({type:"RIN_OAUTH_COMPLETE"},${JSON.stringify(url.origin)});window.close()}else{location.replace("/")}</script>`;
    return new Response(html, { headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "set-cookie": "rin_session=" + encodeURIComponent(id) + "; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000"
    }});
  }
  if (url.pathname === "/api/auth/session" && request.method === "POST") {
    return json({
      error: "session_cookie_storage_disabled",
      detail: "Embedded RIM sessions are held in iframe memory and sent as bearer tokens; use RIM ID PKCE for standalone login."
    }, 410);
  }
  if (url.pathname === "/api/auth/me" && request.method === "GET") {
    const auth = await authenticate(request, env);
    if (!auth) return json({ error: "login_required" }, 401);
    const response = await rinApi(auth.token, { action: "profile" });
    const data = await response.json().catch(() => ({}));
    return json(data, response.status);
  }
  if (url.pathname === "/api/auth/logout" && request.method === "POST") {
    const id = cookieValue(request, "rin_session");
    if (id && env.AUTH_SESSIONS) await env.AUTH_SESSIONS.delete("session:" + id);
    return json({ ok: true }, 200, { "set-cookie": "rin_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0" });
  }
  if (url.pathname === "/api/rin" && request.method === "POST") {
    const auth = await authenticate(request, env);
    if (!auth) return json({ error: "login_required" }, 401);
    let body; try { body = await request.json(); } catch { return json({ error: "invalid_json" }, 400); }
    if (!body || typeof body.action !== "string") return json({ error: "action_required" }, 400);
    const response = await rinApi(auth.token, body);
    const data = await response.json().catch(() => ({}));
    return json(data, response.status);
  }
  if (url.pathname === "/api/analyze-own-messages" && request.method === "POST") {
    const auth = await authenticate(request, env);
    if (!auth) return json({ error: "login_required" }, 401);
    let body; try { body = await request.json(); } catch { return json({ error: "invalid_json" }, 400); }
    if (!body || typeof body.conversation_id !== "string" || !body.conversation_id) return json({ error: "conversation_required" }, 400);
    try {
      if (env.RATE_LIMIT) {
        const key = "rin-own-analysis:" + new Date().toISOString().slice(0, 10) + ":" + await ipKey(request);
        const count = Number(await env.RATE_LIMIT.get(key) || 0);
        if (count >= 40) return json({ error: "analysis_rate_limit_reached" }, 429);
        await env.RATE_LIMIT.put(key, String(count + 1), { expirationTtl: 86400 });
      }
      return await infer(request, env, {
        storage_mode: "server", source: "own_analysis",
        conversation_id: body.conversation_id, max_tokens: 1200
      }, auth.token);
    } catch (error) {
      return json({ error: "own_message_analysis_failed", detail: String(error?.message || error).slice(0, 300) }, 502);
    }
  }
  if (url.pathname === "/api/chat" && request.method === "POST") {
    const auth = await authenticate(request, env);
    if (!auth) return json({ error: "login_required" }, 401);
    let body; try { body = await request.json(); } catch { return json({ error: "invalid_json" }, 400); }
    if (!body || typeof body !== "object") return json({ error: "invalid_request" }, 400);
    if (body.storage_mode === "browser" && (!Array.isArray(body.messages) || body.messages.length < 1 || body.messages.length > 32)) return json({ error: "invalid_messages" }, 400);
    if (body.storage_mode === "server" && (!body.conversation_id || typeof body.message !== "string")) return json({ error: "server_message_required" }, 400);
    try {
      if (env.RATE_LIMIT) {
        const key = "rin-ip:" + new Date().toISOString().slice(0, 10) + ":" + await ipKey(request);
        const count = Number(await env.RATE_LIMIT.get(key) || 0);
        if (count >= 120) return json({ error: "ip_daily_limit_reached" }, 429);
        await env.RATE_LIMIT.put(key, String(count + 1), { expirationTtl: 86400 });
      }
      return await infer(request, env, body, auth.token);
    } catch (error) {
      return json({ error: "model_inference_failed", detail: String(error?.message || error).slice(0, 300) }, 502);
    }
  }
  if (url.pathname === "/v1/models") return json({ object: "list", data: [...MODELS].map(id => ({ id, object: "model", owned_by: "cloudflare" })) });
  if (url.pathname === "/v1/chat/completions" && request.method === "POST") {
    const auth = await authenticate(request, env);
    if (!auth) return json({ error: "login_required" }, 401);
    let body; try { body = await request.json(); } catch { return json({ error: "invalid_json" }, 400); }
    if (!Array.isArray(body.messages) || !body.messages.length || body.messages.length > 32) return json({ error: "invalid_messages" }, 400);
    const messages = body.messages.filter(m => m && ["user","assistant"].includes(m.role) && typeof m.content === "string").map(m => ({ role: m.role, content: m.content }));
    if (!messages.length) return json({ error: "invalid_messages" }, 400);
    const response = await infer(request, env, { storage_mode: "browser", messages, model: body.model, max_tokens: body.max_tokens }, auth.token);
    const data = await response.json();
    if (!response.ok) return json(data, response.status);
    return json({ id: crypto.randomUUID(), object: "chat.completion", model: data.model, choices: [{ index: 0, message: { role: "assistant", content: data.response }, finish_reason: "stop" }] });
  }
  return json({ error: "Not found" }, 404);
}};
