import { ImperialFeaturesController } from '../src/application/imperial-features-controller.ts';
import type { ImperialFeaturesControllerOptions, ImperialFeaturesClient } from '../src/application/imperial-features-controller.ts';

const options: ImperialFeaturesControllerOptions = {
  getUser: () => ({ id: 'user-1' }),
  isImperator: () => true,
  showModal: (html: string) => { void html; },
  notify: (message: string) => { void message; },
  windowRef: null
};
const controller = new ImperialFeaturesController(options);
const client: ImperialFeaturesClient | null = null;
void client;
void controller.bindGlobals();
void controller.moderateBulletin('post-1', 'approved');
