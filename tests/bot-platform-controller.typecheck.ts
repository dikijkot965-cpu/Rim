import { BotPlatformController, normalizeBotProjectPath } from '../src/application/bot-platform-controller.ts';
import type { BotPlatformControllerOptions } from '../src/application/bot-platform-controller.ts';
const path: string = normalizeBotProjectPath('commands/moderation.ts');
const options: BotPlatformControllerOptions = { notify: (message: string) => { void message; } };
const controller = new BotPlatformController(options);
void path;
void controller.open();
controller.dispose();
