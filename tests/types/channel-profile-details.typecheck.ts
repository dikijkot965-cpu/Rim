import { readChannelProfileDetails, type ChannelProfileReadClient } from '../../src/infrastructure/supabase/channel-profile-details.js';

export function verifyChannelProfileReadContract(client: ChannelProfileReadClient): void {
  void readChannelProfileDetails(client, 'channel-id');
}
