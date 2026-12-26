import { installAuthEntrypoint, type AuthEntrypointClient, type AuthEntrypointWindow } from '../../src/application/auth-entrypoint.ts';
const client: AuthEntrypointClient = { auth: {} };
const browserWindow = window as AuthEntrypointWindow;
installAuthEntrypoint({ windowRef: browserWindow, documentRef: document, client, logger: console });
// @ts-expect-error auth entrypoint requires a client with an auth adapter
installAuthEntrypoint({ windowRef: browserWindow, documentRef: document, client: { auth: null } });
