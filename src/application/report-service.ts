import { ReportService as RuntimeReportService } from './report-service-runtime.js';

export type ReportReason = 'spam' | 'harassment' | 'scam' | 'inappropriate' | 'other';
export type ReportType = 'message' | 'channel' | 'comment' | 'group';

export interface ReportUser {
  readonly id: string | number;
}

export interface ReportResponse {
  readonly data: unknown;
  readonly error: Error | null;
}

export interface ReportQuery extends PromiseLike<ReportResponse> {
  select(columns: string): ReportQuery;
  eq(column: string, value: unknown): ReportQuery;
  maybeSingle(): PromiseLike<ReportResponse>;
  insert(values: Record<string, unknown>): PromiseLike<ReportResponse>;
}

export interface ReportClient {
  from(table: string): ReportQuery;
}

export interface ReportLogger {
  warn?: (event: string, context?: Record<string, unknown>) => void;
}

export interface ReportWindow {
  closeModal?: () => void;
  showModal?: (html: string) => void;
}

export interface ReportPrefill {
  readonly username?: unknown;
}

export interface StructuredReportInput {
  readonly type?: ReportType;
  readonly messageId?: string | number | null;
  readonly conversationId?: string | number | null;
  readonly channelId?: string | number | null;
  readonly commentId?: string | number | null;
  readonly reason?: ReportReason;
  readonly details?: unknown;
}

export interface ReportServiceOptions {
  readonly client?: ReportClient;
  readonly getUser?: () => ReportUser | null | undefined;
  readonly notify?: (message: string) => void;
  readonly closeModal?: (() => void) | null;
  readonly documentRef?: Document | null;
  readonly showModal?: ((html: string) => void) | null;
  readonly windowRef?: Window | ReportWindow | null;
  readonly logger?: ReportLogger | null;
}

export type ReportResult<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; error: Error }>;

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
