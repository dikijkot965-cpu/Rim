import { ReportService as RuntimeReportService } from '../../src/application/report-service-runtime.ts';
import type { ReportClient, ReportResult } from '../../src/application/report-service-contracts.ts';

declare const client: ReportClient;
const service = new RuntimeReportService({ client, getUser: () => ({ id: 'reporter-1' }) });
const result: Promise<ReportResult<boolean>> = service.submitStructured({
  type: 'channel',
  channelId: 'channel-1',
  reason: 'spam',
  details: 'Details'
});
service.openForm({ username: '@example' });
service.dispose();
void result;

// @ts-expect-error Runtime accepts only declared report types.
service.submitStructured({ type: 'private-message', details: 'Details' });
