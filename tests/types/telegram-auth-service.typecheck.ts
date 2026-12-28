import {
  TelegramAuthService,
  type TelegramAuthServiceOptions
} from '../../src/application/telegram-auth-service.js';

declare const options: TelegramAuthServiceOptions;
const service = new TelegramAuthService(options);
const start: Promise<{ ok: true }> = service.start({ mode: 'link' });
const callback = service.handleCallback();
void start;
void callback;

// @ts-expect-error Telegram supports only login and account-link intents.
void service.start({ mode: 'register' });
