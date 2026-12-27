import { ProfileController as RuntimeProfileController } from "./profile-controller-runtime.js";
class ProfileController extends RuntimeProfileController {
  constructor(options = {}) {
    super(options);
  }
}
export {
  ProfileController
};
