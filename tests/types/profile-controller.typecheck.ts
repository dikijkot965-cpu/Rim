import {
  ProfileController,
  type ProfileControllerOptions,
  type ProfileRecord,
  type ProfileControllerResult
} from '../../src/application/profile-controller.js';

const options: ProfileControllerOptions = {
  getUser: () => ({ id: 'profile-owner' }),
  documentRef: document,
  windowRef: window,
  notify: (message: string) => console.info(message)
};
const controller = new ProfileController(options);
const loaded: Promise<ProfileControllerResult<ProfileRecord | null>> = controller.loadProfile();
const opened: Promise<ProfileControllerResult<ProfileRecord | null>> = controller.open();
const saved: Promise<ProfileControllerResult<ProfileRecord>> = controller.saveFromDom();
void Promise.all([loaded, opened, saved]);
controller.dispose();
