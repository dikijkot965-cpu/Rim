import { ShellModalController } from '../src/application/shell-modal-controller.ts';
import type { ShellModalControllerOptions } from '../src/application/shell-modal-controller.ts';
const options: ShellModalControllerOptions = { windowRef: null, documentRef: undefined, rootId: 'modalRoot' };
const modal = new ShellModalController(options);
void modal.bindGlobals();
void modal.show('<p>trusted</p>');
modal.dispose();
