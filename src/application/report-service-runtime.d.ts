import type {
  ReportPrefill,
  ReportResult,
  ReportServiceOptions,
  StructuredReportInput
} from './report-service-contracts.ts';

export declare class ReportService {
  constructor(options?: ReportServiceOptions);
  openForm(prefill?: ReportPrefill): void;
  submitFromDom(): Promise<ReportResult<boolean>>;
  submitStructured(input?: StructuredReportInput): Promise<ReportResult<boolean>>;
  dispose(): void;
}
