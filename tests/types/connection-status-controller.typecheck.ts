import { ConnectionStatusController, type ConnectionStatusWindowPort } from '../../src/application/connection-status-controller.js';

const windowPort: ConnectionStatusWindowPort = {
  navigator: { onLine: true },
  addEventListener: (_type, _listener) => {},
  removeEventListener: (_type, _listener) => {}
};
const controller = new ConnectionStatusController({ windowRef: windowPort, documentRef: undefined });
const status = controller.markReconnecting(false);
const accepted: 'online' | 'offline' | 'reconnecting' | 'unknown' = status.status;
void accepted;
controller.dispose();
