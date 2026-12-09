import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const mcp = await readFile(new URL('../supabase/functions/rim-mcp/index.ts', import.meta.url),'utf8');
const manage = await readFile(new URL('../supabase/functions/rim-mcp-manage/index.ts', import.meta.url),'utf8');
const controller = await readFile(new URL('../src/application/mcp-connection-controller.js', import.meta.url),'utf8');
const scopeMigration = await readFile(new URL('../supabase/migrations/20261209182000_rim_mcp_messages_read_scope.sql', import.meta.url),'utf8');
const migration = await readFile(new URL('../supabase/migrations/20261209045346_rim_mcp_v1.sql', import.meta.url),'utf8');
const toolArguments = await readFile(new URL('../supabase/functions/rim-mcp/tool-arguments.js', import.meta.url),'utf8');

test('RIM MCP implements stateless JSON-RPC tools over POST and requires scoped bearer tokens',()=>{
 assert.match(mcp,/jsonrpc:\s*"2\.0"/);
 assert.match(mcp,/tools\/list/);
 assert.match(mcp,/tools\/call/);
 assert.match(mcp,/rim_mcp_check_rate_limit/);
 assert.match(mcp,/token_hash/);
 assert.match(mcp,/rim_mcp_/);
 assert.match(mcp,/readOnlyHint:\s*true/);
});

test('RIM MCP exposes ordinary message bodies only with messages:read and excludes protected conversations',()=>{
 assert.match(mcp,/name: "rim\\.conversations\\.messages"/);
 assert.match(mcp,/scope: "messages:read"/);
 assert.match(mcp,/conversation\\.data\\.is_secret \\|\\| conversation\\.data\\.e2e_mode !== "off"/);
 assert.match(mcp,/\\.is\\("encryption_version", null\\)/);
 assert.match(mcp,/\\.is\\("encrypted_payload", null\\)/);
 assert.match(mcp,/\\.eq\\("user_id", ownerId\\)/);
 assert.match(controller,/messages:read/);
 assert.match(controller,/отдельное разрешение/);
 assert.match(scopeMigration,/messages:read/);
 assert.match(scopeMigration,/cardinality\\(scopes\\) between 1 and 5/);
 assert.doesNotMatch(mcp,/rim\\.messages\\.send/);
});

test('MCP management only returns the raw token at creation or rotation',()=>{
 assert.match(manage,/token_warning/);
 assert.match(manage,/token_hash:\s*await digest\(token\)/);
 assert.match(manage,/rim_mcp_connections/);
 assert.doesNotMatch(manage,/select\(".*token_hash/);
});

test('MCP database contract denies API table access and grants helper RPCs to service_role only',()=>{
 assert.match(migration,/enable row level security/);
 assert.match(migration,/revoke all on public\.rim_mcp_connections.*authenticated/s);
 assert.match(migration,/grant execute on function public\.rim_mcp_check_rate_limit.*to service_role/s);
 assert.match(migration,/rim_mcp_list_financial_accounts/);
 assert.match(migration,/rim_mcp_get_order_book/);
});

test('MCP runtime enforces the JSON Schema contract advertised by tools/list',()=>{
 assert.ok(mcp.includes('validateMcpToolArguments(spec, rawArgs)'));
 assert.ok(toolArguments.includes('additionalProperties === false'));
 assert.ok(toolArguments.includes('Number.isSafeInteger'));
 assert.ok(toolArguments.includes('rule.format === "uuid"'));
});
