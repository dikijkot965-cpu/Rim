import {
  ChannelDirectoryController,
  normalizeChannelScope,
  renderChannelDirectoryRows,
  type ChannelDirectoryRepository,
  type ChannelDirectoryRecord
} from '../../src/application/channel-directory-controller.ts';

const repository: ChannelDirectoryRepository = {
  async getDirectory(userId) {
    return { ok: true, value: { channels: [{ id: String(userId), title: 'Канал', is_public: true }], subscribedChannelIds: [] } };
  }
};
const controller = new ChannelDirectoryController({ repository, getUser: () => ({ id: 'user-1' }) });
const scope = normalizeChannelScope('subscribed');
const html: string = renderChannelDirectoryRows([{ id: 'channel-1' }], ['channel-1'], scope);
const loaded: Promise<ChannelDirectoryRecord[]> = controller.load();
void html;
void loaded;
void controller.setScope('all');
controller.dispose();
