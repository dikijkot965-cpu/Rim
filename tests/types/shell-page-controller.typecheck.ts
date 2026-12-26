import { ShellPageController, type ShellPageWindow } from '../../src/application/shell-page-controller.ts';
const win: ShellPageWindow = {};
const controller = new ShellPageController({ windowRef: win });
controller.setNavActive('chats');
controller.fullPage('Tools', '<p>Tools</p>');
controller.bindGlobals();
controller.dispose();
// @ts-expect-error navigation key must be a string
controller.setNavActive(42);
