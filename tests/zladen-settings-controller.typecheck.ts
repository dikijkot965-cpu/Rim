import { ZladenSettingsController } from '../src/application/zladen-settings-controller.ts';
import type { ZladenSettingsService } from '../src/application/zladen-settings-controller.ts';

const service = {
  getOwnerProfile: async () => ({ ok: true as const, value: { display_name: 'Злыдя', username: 'zladen_bot' } }),
  getAvatarPreviewUrl: async (_path: string | null | undefined) => null,
  updateOwnerProfile: async (_input: { display_name: string; username: string; avatarFile?: Blob }) => ({ ok: true as const, value: {} })
} satisfies ZladenSettingsService;
const controller = new ZladenSettingsController({ service, isOwner: () => true, documentRef: document });
void controller.open();
void controller.save();
controller.dispose();
// @ts-expect-error owner settings require a service contract
new ZladenSettingsController({ service: {} });
