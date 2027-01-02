import {
  ImperialCabinetController,
  type ImperialCabinetControllerOptions,
  type ImperialCabinetWindow
} from '../../src/application/imperial-cabinet-controller.ts';

const host: ImperialCabinetWindow = {
  showModal: html => html.length
};
const options: ImperialCabinetControllerOptions = {
  windowRef: host,
  notificationCount: () => 3,
  showModal: html => html.length
};
new ImperialCabinetController(options).open();

// @ts-expect-error Notification count must be provided by a callback.
const invalidOptions: ImperialCabinetControllerOptions = { notificationCount: 3 };
// @ts-expect-error The window port only accepts HTML modal content.
const invalidWindow: ImperialCabinetWindow = { showModal: (html: number) => html };
void invalidOptions;
void invalidWindow;
