import test from 'node:test';
import assert from 'node:assert/strict';
import { validateMcpToolArguments } from '../supabase/functions/rim-mcp/tool-arguments.js';

const spec = {
  name: 'rim.exchange.order_book',
  inputSchema: {
    type: 'object',
    properties: {
      market_id: { type: 'string', format: 'uuid' },
      depth: { type: 'integer', minimum: 1, maximum: 50, default: 20 }
    },
    required: ['market_id'],
    additionalProperties: false
  }
};
const marketId = '00000000-0000-4000-8000-000000000001';

test('MCP schema validator accepts valid typed arguments and omitted optional values', () => {
  assert.deepEqual(validateMcpToolArguments(spec, { market_id: marketId }), { market_id: marketId });
  assert.deepEqual(validateMcpToolArguments(spec, { market_id: marketId, depth: 50 }), { market_id: marketId, depth: 50 });
});

test('MCP schema validator rejects unknown properties and missing required fields', () => {
  assert.throws(() => validateMcpToolArguments(spec, { market_id: marketId, debug: true }), /invalid_arguments/);
  assert.throws(() => validateMcpToolArguments(spec, { depth: 10 }), /invalid_arguments/);
});

test('MCP integer arguments must be JSON numbers, safe integers and within schema bounds', () => {
  for (const depth of ['20', true, 1.5, Number.MAX_SAFE_INTEGER + 1, 0, 51, null]) {
    assert.throws(() => validateMcpToolArguments(spec, { market_id: marketId, depth }), /invalid_arguments/);
  }
});

test('MCP UUID arguments must be strings in canonical UUID shape', () => {
  for (const market_id of [12, null, '', 'not-a-uuid', '00000000-0000-0000-0000-000000000000']) {
    assert.throws(() => validateMcpToolArguments(spec, { market_id }), /invalid_arguments/);
  }
});

test('MCP schema validator rejects non-object argument payloads', () => {
  for (const value of [null, [], 'market', 42, true]) {
    assert.throws(() => validateMcpToolArguments(spec, value), /invalid_arguments/);
  }
});

test('MCP no-argument tools reject every additional property', () => {
  const noArgs = { inputSchema: { type: 'object', properties: {}, additionalProperties: false } };
  assert.deepEqual(validateMcpToolArguments(noArgs, {}), {});
  assert.throws(() => validateMcpToolArguments(noArgs, { user_id: marketId }), /invalid_arguments/);
});

const messagesSpec = {
  name: 'rim.conversations.messages',
  inputSchema: {
    type: 'object',
    properties: {
      conversation_id: { type: 'string', format: 'uuid' },
      limit: { type: 'integer', minimum: 1, maximum: 50, default: 20 }
    },
    required: ['conversation_id'],
    additionalProperties: false
  }
};

test('MCP ordinary-message reader validates conversation UUID and bounded message limit', () => {
  assert.deepEqual(validateMcpToolArguments(messagesSpec, { conversation_id: marketId }), { conversation_id: marketId });
  assert.deepEqual(validateMcpToolArguments(messagesSpec, { conversation_id: marketId, limit: 50 }), { conversation_id: marketId, limit: 50 });
  for (const value of [
    { conversation_id: 'not-a-uuid' },
    { conversation_id: marketId, limit: 0 },
    { conversation_id: marketId, limit: 51 },
    { conversation_id: marketId, include_secret: true },
    { limit: 20 }
  ]) assert.throws(() => validateMcpToolArguments(messagesSpec, value), /invalid_arguments/);
});
