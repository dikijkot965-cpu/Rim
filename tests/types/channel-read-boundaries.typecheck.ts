import { ChannelRepository, type ChannelRepositoryClient } from '../../src/infrastructure/supabase/channel-repository.ts';
import { ChannelSettingsRepository, type ChannelSettingsClient } from '../../src/infrastructure/supabase/channel-settings-repository.ts';
import { createLegacyBridge, type LegacyBridge, type LegacyBridgeContext } from '../../src/compatibility/legacy-bridge.ts';
import { parseE2ELabMarker, type E2ELabMarker } from '../../src/security/e2e/e2e-lab-marker.ts';

declare const channelClient: ChannelRepositoryClient;
declare const settingsClient: ChannelSettingsClient;
declare const legacyContext: LegacyBridgeContext;

const channels = new ChannelRepository(channelClient);
const settings = new ChannelSettingsRepository(settingsClient);
const bridge: LegacyBridge = createLegacyBridge(legacyContext);
const marker: E2ELabMarker | null = parseE2ELabMarker('RIM_E2E_LAB_TEST:123e4567-e89b-42d3-a456-426614174000:direct');
void channels.getDirectory('user-1');
void settings.canManage({ id: 'channel-1', owner_id: 'user-1' }, 'user-1');
void settings.getAncillary('channel-1', { includeInvites: true });
void bridge.getUser();
void marker;
