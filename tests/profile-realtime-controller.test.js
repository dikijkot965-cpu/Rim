import test from 'node:test';
import assert from 'node:assert/strict';
import { ProfileRealtimeController } from '../src/application/profile-realtime-controller.js';
const ownId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const peerId='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
function fixture(){
 const handlers=[],channels=[],calls=[];
 const chat={id:'dm-1',type:'direct',other_profile:{id:peerId,display_name:'Старое имя',username:'old_name',last_seen_at:'2026-12-20T10:00:00Z'}};
 const windowRef={addEventListener(){},removeEventListener(){},dispatchEvent(e){calls.push('event:'+e.type);},CustomEvent:class{constructor(type,options){this.type=type;this.detail=options?.detail;}},__rimMessageListRenderer:{updateProfile(p){calls.push('message-profile:'+p.display_name);}}};
 const client={channel(topic){const item={topic,on(_e,filter,handler){item.filter=filter;handlers.push(handler);return item;},subscribe(){return item;}};channels.push(item);return item;},async removeChannel(){}};
 const list={async refresh(options){calls.push('list-refresh:'+String(options.resolvePeers));}};
 const shell={paintProvisionalHeader(){calls.push('header-refresh');}};
 const controller=new ProfileRealtimeController({client,getUser:()=>({id:ownId}),getConversations:()=>[chat],getActiveConversation:()=>chat,getMessages:()=>[],conversationList:list,conversationShell:shell,applyPeerAvatar:async()=>calls.push('avatar-refresh'),getHeaderSequence:()=>7,documentRef:{getElementById:()=>({})},windowRef,logger:{warn(){}}});
 return {controller,chat,channels,handlers,calls};
}
test('profile realtime subscribes to own profile and visible chat peers',async()=>{
 const f=fixture();await f.controller.sync();assert.equal(f.channels.length,1);
 assert.match(f.channels[0].filter.filter,new RegExp(ownId));assert.match(f.channels[0].filter.filter,new RegExp(peerId));
 assert.match(f.channels[0].filter.filter,/^id=in\.\(/);
 assert.ok(f.channels[0].filter.select.includes('display_name'));
 assert.equal(f.channels[0].filter.select.includes('last_seen_at'),false);
 await f.controller.dispose();
});
test('profile UPDATE refreshes chat names, active header, message names and avatars',async()=>{
 const f=fixture();await f.controller.sync();
 f.handlers[0]({new:{id:peerId,display_name:'Новое имя',username:'new_name',avatar_path:'peer/avatar.webp',bio:'Обновлено',name_color:'#abcdef',last_seen_at:'2026-12-20T11:00:00Z'}});
 await Promise.resolve();
 assert.equal(f.chat.other_profile.display_name,'Новое имя');assert.equal(f.chat.other_profile.username,'new_name');
 assert.equal(f.chat.other_profile.avatar_path,'peer/avatar.webp');assert.equal('last_seen_at' in f.chat.other_profile,false);assert.ok(f.calls.includes('header-refresh'));
 assert.ok(f.calls.includes('message-profile:Новое имя'));assert.ok(f.calls.includes('list-refresh:false'));
 await f.controller.dispose();
});
