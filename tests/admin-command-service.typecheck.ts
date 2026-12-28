import { AdminCommandService } from '../src/application/admin-command-service.ts';
import type { AdminCommandServiceOptions, NotificationCampaignInput, SaveAdInput } from '../src/application/admin-command-service.ts';

const options: AdminCommandServiceOptions = {
  getUser: () => ({ id: 'admin-user' }),
  canManage: () => true,
  confirm: (message: string) => message.length > 0
};
const service = new AdminCommandService(options);
const ad: SaveAdInput = { title: 'Campaign', body: 'Announcement', amount: 0 };
const campaign: NotificationCampaignInput = {
  title: 'Maintenance', body: 'Scheduled notice', design: 'imperial', deliveryMode: 'both'
};
void service.normalizeAdUrl(ad.url);
void campaign;
