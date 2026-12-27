import { ReportService as RuntimeReportService } from "./report-service-runtime.js";
class ReportService extends RuntimeReportService {
  constructor(options = {}) {
    super(options);
  }
}
export {
  ReportService
};
