import {
  AppBootstrapController,
  type AppBootstrapControllerOptions,
  type AppBootstrapResult
} from '../../src/application/app-bootstrap-controller.js';

const options: AppBootstrapControllerOptions = {
  documentRef: document,
  windowRef: window,
  getUser: () => ({ id: 'bootstrap-user' }),
  loadProfile: async () => undefined,
  loadConversations: async () => undefined,
  loadSettings: async () => undefined,
  loadChannels: async () => undefined
};
const controller = new AppBootstrapController(options);
const result: Promise<AppBootstrapResult | undefined> = controller.initialize();
void result;
controller.bindGlobals();
controller.dispose();
