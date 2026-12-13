import test from 'node:test';
import assert from 'node:assert/strict';
import { MCPConnectionService } from '../src/application/mcp-connection-service.js';

const id='00000000-0000-4000-8000-000000000001';
function fixture(user={id}) {
  const calls=[];
  const client={functions:{invoke:async(name,options)=>{calls.push({name,body:options.body});return {data:{connections:[],token:'rim_mcp_test',...options.body},error:null};}}};
  return {service:new MCPConnectionService({client,getUser:()=>user}),calls};
}

test('MCP connection manager requires an authenticated RIM account',async()=>{
 const {service,calls}=fixture(null);
 await assert.rejects(()=>service.list(),/войдите/);
 assert.equal(calls.length,0);
});

test('MCP connection list calls the dedicated management function',async()=>{
 const {service,calls}=fixture();
 assert.deepEqual(await service.list(),[]);
 assert.deepEqual(calls,[{name:'rim-mcp-manage',body:{action:'list'}}]);
});

test('MCP token creation validates least-privilege scopes and bounded expiry',async()=>{
 const {service,calls}=fixture();
 await assert.rejects(()=>service.create({name:'AI',scopes:['finance:write']}),/Имя подключения|разрешённое право/);
 await assert.rejects(()=>service.create({name:'Local AI',scopes:[]}),/разрешённое право/);
 await assert.rejects(()=>service.create({name:'Local AI',scopes:['identity:read'],expiresInDays:366}),/Срок токена/);
 assert.equal(calls.length,0);
 const result=await service.create({name:'Local AI',scopes:['identity:read','identity:read','exchange:read','messages:read','finance:read','conversations:metadata:read'],expiresInDays:30});
 assert.equal(result.token,'rim_mcp_test');
 assert.deepEqual(calls[0].body,{action:'create',name:'Local AI',scopes:['identity:read','exchange:read','messages:read','finance:read','conversations:metadata:read'],expires_in_days:30});
});

test('MCP revoke and rotation require UUID connection identifiers',async()=>{
 const {service,calls}=fixture();
 await assert.rejects(()=>service.revoke('not-a-uuid'),/идентификатор/);
 await assert.rejects(()=>service.rotate('not-a-uuid'),/идентификатор/);
 await service.revoke(id);
 await service.rotate(id);
 assert.deepEqual(calls.map(x=>x.body),[
  {action:'revoke',connection_id:id},{action:'rotate',connection_id:id}
 ]);
});

test('MCP management surfaces backend errors without swallowing them',async()=>{
 const failure=new Error('mcp_connection_create_failed');
 const client={functions:{invoke:async()=>({data:null,error:failure})}};
 const service=new MCPConnectionService({client,getUser:()=>({id})});
 await assert.rejects(()=>service.list(),failure);
});


test('MCP management results are discarded if the authenticated account changes in flight', async () => {
  let currentUser = { id };
  const client = {
    functions: {
      async invoke() {
        currentUser = { id: '00000000-0000-4000-8000-000000000002' };
        return { data: { token: 'rim_mcp_token_for_previous_account' }, error: null };
      }
    }
  };
  const service = new MCPConnectionService({ client, getUser: () => currentUser });
  await assert.rejects(
    () => service.create({ name: 'Local assistant', scopes: ['identity:read'], expiresInDays: 30 }),
    /аккаунт изменился во время операции MCP/i
  );
});
