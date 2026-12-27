import { RecoveryCodesService as RuntimeRecoveryCodesService } from "./recovery-codes-service-runtime.js";
class RecoveryCodesService extends RuntimeRecoveryCodesService {
  constructor(options = {}) {
    super(options);
  }
}
export {
  RecoveryCodesService
};
