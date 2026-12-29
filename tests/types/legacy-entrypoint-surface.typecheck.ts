import { bindLegacyEntrypointSurface, type LegacyEntrypointSurfaceOptions, type LegacySurfaceWindow } from '../../src/composition/legacy-entrypoint-surface.ts';

const options: LegacyEntrypointSurfaceOptions = {
  conversationList: { paintList() {}, refresh: async () => undefined, load: async () => undefined },
  conversationState: { sort() {}, hydrateActivity: async () => undefined, refreshUnread: async () => undefined, startRealtime: async () => undefined, markActiveConversationRead: () => undefined },
  messageListRenderer: { render: async () => undefined },
  messageDecorations: { decorate: () => undefined },
  readReceipts: { render: () => undefined },
  windowRef: {} as LegacySurfaceWindow,
  lifecycle: { add: dispose => void dispose }
};
const binding = bindLegacyEntrypointSurface(options);
binding.entrypoints.dispose();
