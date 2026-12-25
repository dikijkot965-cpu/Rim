import { ForwardMessageService, type ForwardMessageServiceOptions, type ForwardResult } from '../../src/application/forward-message-service.ts';

declare const options: ForwardMessageServiceOptions;
const service = new ForwardMessageService(options);
const result: Promise<ForwardResult<{ id: string | number; conversation_id?: string | number; created_at?: string }>> =
  service.forward('message-1', 'conversation-2', false, 'caption');
void result;
service.dispose();
