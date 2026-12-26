import {
  NotificationPreferencesService,
  type NotificationClient,
  type NotificationPreferencesOptions
} from '../src/application/notification-preferences-service.js';

const client: NotificationClient = {
  from(_table) {
    const query: ReturnType<NotificationClient['from']> = {
      select(_columns: string) { return query; },
      eq(_column: string, _value: string) { return query; },
      async maybeSingle() { return { data: null, error: null }; },
      async upsert(_payload) { return { error: null }; }
    };
    return query;
  },
  functions: {
    async invoke(_name, _options) { return { data: { public_key: 'key' }, error: null }; }
  }
};
const options: NotificationPreferencesOptions = { client, getUser: () => ({ id: 'user-1' }) };
const service = new NotificationPreferencesService(options);
void service.open();
void service.subscribePush();
void service.unsubscribePush();
void service.saveFromDom({ messages_enabled: true, show_message_preview: false });
service.dispose();
