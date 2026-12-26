import { NavigationSectionController } from '../src/application/navigation-section-controller.ts';
const controller = new NavigationSectionController({ loadChannels: async () => true, loadMusic: () => undefined });
controller.show('channels');
controller.bindGlobals();
// @ts-expect-error Section loader must be callable.
new NavigationSectionController({ loadChannels: 'load' });
