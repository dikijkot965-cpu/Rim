import {
  MCPConnectionService,
  type MCPConnectionClient
} from '../../src/application/mcp-connection-service.ts';
import {
  MCPConnectionController,
  type MCPConnectionControllerDocument,
  type MCPConnectionControllerWindow
} from '../../src/application/mcp-connection-controller.ts';

const client: MCPConnectionClient = {
  functions: {
    invoke: async (_name, options) => ({
      data: options.body.action === 'list'
        ? { connections: [] }
        : { token: 'rim_mcp_once', connection: { id: '00000000-0000-4000-8000-000000000001' } },
      error: null
    })
  }
};
const service = new MCPConnectionService({ client, getUser: () => ({ id: 'user-1' }) });
const documentRef: MCPConnectionControllerDocument = { querySelector: () => null };
const windowRef: MCPConnectionControllerWindow = { showModal: () => undefined, confirm: () => true };
const controller = new MCPConnectionController({ service, documentRef, windowRef, notify: () => undefined });
void service.list();
void service.create({ name: 'Local assistant', scopes: ['identity:read'], expiresInDays: 30 });
void controller.refresh();
// @ts-expect-error connection identifiers are strings, not numbers.
void service.revoke(42);
