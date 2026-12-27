import { ReportService as RuntimeReportService } from './report-service-runtime.js';
import type { ReportPrefill, ReportResult, ReportServiceOptions, StructuredReportInput } from './report-service-contracts.ts';

export type {
  ReportClient,
  ReportDatabaseError,
  ReportLogger,
  ReportPrefill,
  ReportQuery,
  ReportReason,
  ReportResponse,
  ReportResult,
  ReportServiceOptions,
  ReportType,
  ReportUser,
  ReportWindow,
  StructuredReportInput
} from './report-service-contracts.ts';

export interface ReportService extends RuntimeReportService {
  openForm(prefill?: ReportPrefill): void;
  submitFromDom(): Promise<ReportResult<boolean>>;
  submitStructured(input?: StructuredReportInput): Promise<ReportResult<boolean>>;
  dispose(): void;
}

/** Typed application boundary over the TypeScript-owned report service API. */
export class ReportService extends RuntimeReportService {
  constructor(options: ReportServiceOptions = {}) {
    super(options);
  }
}
