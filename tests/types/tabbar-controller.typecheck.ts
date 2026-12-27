import { TabbarController } from '../../src/application/tabbar-controller.js';
const controller = new TabbarController({ documentRef: document, windowRef: window });
const installed: boolean = controller.install();
controller.start();
controller.dispose();
void installed;
