import {
  installRimMcpOAuthBridge,
  type RimMcpOAuthBridge,
  type RimMcpOAuthOptions
} from '../../src/application/rim-mcp-oauth-bridge.js';

declare const options: RimMcpOAuthOptions;
const bridge: RimMcpOAuthBridge = installRimMcpOAuthBridge(options);
void bridge.active;
void bridge.onAuthenticated({ access_token: 'session-token' });
bridge.destroy();
