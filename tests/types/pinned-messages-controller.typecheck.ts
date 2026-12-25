import { PinnedMessagesController, type PinnedMessagesControllerOptions, type PinnedResult, type PinnedCompactResult, type PinnedOpenResult } from '../../src/application/pinned-messages-controller.ts';

declare const options: PinnedMessagesControllerOptions;
const controller = new PinnedMessagesController(options);
const compact: Promise<PinnedResult<PinnedCompactResult>> = controller.renderCompactBanner({ force: true });
const modal: Promise<PinnedResult<PinnedOpenResult>> = controller.open();
void compact;
void modal;
controller.dispose();
