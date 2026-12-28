import { CallsPlaceholderController } from '../src/application/calls-placeholder-controller.ts';
import type { CallsPlaceholderControllerOptions } from '../src/application/calls-placeholder-controller.ts';
const options: CallsPlaceholderControllerOptions = { windowRef: null, openPage: (title: string, html: string) => { void title; void html; } };
new CallsPlaceholderController(options).open();
