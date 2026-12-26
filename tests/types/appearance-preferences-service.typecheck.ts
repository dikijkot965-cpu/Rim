import {
  AppearancePreferencesService,
  type AppearanceClient,
  type AppearanceTable,
  type AppearanceTheme,
  type AppearancePreferencesServiceOptions
} from '../../src/application/appearance-preferences-service.ts';

const table: AppearanceTable = {
  upsert: async () => ({ error: null }),
  select: () => table,
  eq: () => table,
  maybeSingle: async () => ({ data: { theme_preference: 'new-year', language: 'ru' }, error: null })
};
const client: AppearanceClient = { from: () => table };
const options: AppearancePreferencesServiceOptions = {
  client,
  getUser: () => ({ id: 'user-123' }),
  storage: { getItem: () => null, setItem: () => {} },
  windowRef: { currentTheme: 'imperial', currentLanguage: 'ru' },
  documentRef: {
    body: { dataset: {} },
    documentElement: { style: { backgroundColor: '' } },
    querySelector: () => null,
    getElementById: () => null
  },
  notify: (message: string) => { void message; }
};
const service = new AppearancePreferencesService(options);
const theme: AppearanceTheme = service.getTheme();
void service.changeTheme('new-year');
void service.changeLanguage('en');
void service.loadFromServer();
void theme;
// @ts-expect-error only the five supported languages are exposed as typed values
const invalidLanguage: 'ru' | 'be' | 'pl' | 'fi' | 'en' = 'uk';
// @ts-expect-error a client must support both settings reads and writes
new AppearancePreferencesService({ client: { from: () => ({ upsert: async () => ({ error: null }) }) } });
void invalidLanguage;
