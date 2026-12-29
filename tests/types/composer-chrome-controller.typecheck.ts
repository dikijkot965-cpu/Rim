import { ComposerChromeController, type ComposerChromeControllerOptions } from '../../src/application/composer-chrome-controller.ts';

const options: ComposerChromeControllerOptions = {
  sendMessage: async () => undefined,
  notify: message => void message,
  logger: { warn: (event, details) => void [event, details.message] }
};
const controller = new ComposerChromeController(options);
controller.messageKeydown({ key: 'Enter', shiftKey: false, preventDefault: () => undefined });
controller.resizeComposer();
controller.restoreComposerFocus(null);
controller.installDomHooks();
controller.bindGlobals();
controller.dispose();
