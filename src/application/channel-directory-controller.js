import {
  ChannelDirectoryController as RuntimeChannelDirectoryController,
  normalizeChannelScope,
  renderChannelDirectoryRows
} from "./channel-directory-controller-runtime.js";
class ChannelDirectoryController extends RuntimeChannelDirectoryController {
  constructor(options = {}) {
    super(options);
  }
}
export {
  ChannelDirectoryController,
  normalizeChannelScope,
  renderChannelDirectoryRows
};
