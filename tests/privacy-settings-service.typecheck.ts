import {
  PrivacySettingsService,
  type PrivacyClient,
  type PrivacySettingsOptions,
  type UserSettingsTable,
  type ProfilesTable
} from '../src/application/privacy-settings-service.js';

class FakePrivacyClient implements PrivacyClient {
  from(table: 'user_settings'): UserSettingsTable;
  from(table: 'profiles'): ProfilesTable;
  from(table: 'user_settings' | 'profiles'): UserSettingsTable | ProfilesTable {
    if (table === 'user_settings') {
      return { async upsert(_payload) { return { error: null }; } };
    }
    return {
      update(_payload) {
        return { async eq(_column, _value) { return { error: null }; } };
      }
    };
  }
}
const options: PrivacySettingsOptions = {
  client: new FakePrivacyClient(),
  getUser: () => ({ id: 'user-1' }),
  getTheme: () => 'dark',
  getLanguage: () => 'ru'
};
const service = new PrivacySettingsService(options);
const local = service.readLocal();
service.writeLocal({ ...local, blurLastMessagePreviews: true });
service.setBlurLastMessagePreviews(false);
void service.saveFromDom({ showOnline: false, allowForward: true, showRead: false });
