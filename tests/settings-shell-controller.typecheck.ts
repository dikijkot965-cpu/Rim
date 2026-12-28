import { SettingsShellController } from '../src/application/settings-shell-controller.ts';
import type { SettingsShellControllerOptions, SettingsPrivacyState } from '../src/application/settings-shell-controller.ts';
const privacy: SettingsPrivacyState = { showOnline: true, allowForward: false, showRead: true, blurLastMessagePreviews: true };
const options: SettingsShellControllerOptions = { getTheme: () => 'imperial', getLanguage: () => 'ru', getPrivacy: () => privacy, showModal: (html: string) => { void html; } };
const settings = new SettingsShellController(options);
settings.open();
