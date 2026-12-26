import {
  PrivacySettingsService,
  type PrivacyClient,
  type PrivacySettingsOptions
} from '../src/application/privacy-settings-service.js';

const client: PrivacyClient = {
  from(table) {
    if (table === 'user_settings') {
      return { async upsert(_payload) { return { error: null }; } };
    }
    return {
      update(_payload) {
        return { async eq(_column, _value) { return { error: null }; } };
      }
    };
  }
};
const options: PrivacySettingsOptions = {
  client,
  getUser: () => ({ id: 'user-1' }),
  getTheme: () => 'dark',
  getLanguage: () => 'ru'
};
const service = new PrivacySettingsService(options);
const local = service.readLocal();
service.writeLocal({ ...local, blurLastMessagePreviews: true });
service.setBlurLastMessagePreviews(false);
void service.saveFromDom({ showOnline: false, allowForward: true, showRead: false });
