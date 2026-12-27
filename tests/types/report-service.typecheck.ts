import {
  ReportService,
  type ReportClient,
  type ReportReason,
  type ReportResult,
  type StructuredReportInput
} from '../../src/application/report-service.ts';

const client = {} as ReportClient;
const reason: ReportReason = 'spam';
const input: StructuredReportInput = {
  type: 'channel',
  channelId: 'channel-1',
  reason,
  details: 'Report details'
};
const service = new ReportService({ client, getUser: () => ({ id: 'user-1' }) });
const result: Promise<ReportResult<boolean>> = service.submitStructured(input);
service.openForm({ username: '@example' });
service.dispose();
void result;

// @ts-expect-error Report types are a closed union.
service.submitStructured({ type: 'private-message', details: 'Details', reason: 'spam' });
// @ts-expect-error Report reasons are a closed union.
service.submitStructured({ type: 'message', messageId: 'm1', details: 'Details', reason: 'unsafe' });
