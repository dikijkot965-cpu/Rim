import {
  readChannelAdminActionLog,
  readChannelAdminRoster,
  readChannelJoinRequests,
  type ChannelAdminReadClient
} from '../../src/infrastructure/supabase/channel-admin-read-model.js';

export function verifyChannelAdminReadContract(client: ChannelAdminReadClient): void {
  void readChannelJoinRequests(client, 'channel-id', { limit: 50 });
  void readChannelAdminRoster(client, 'channel-id', { limit: 50 });
  void readChannelAdminActionLog(client, 'channel-id', { limit: 25 });
}
