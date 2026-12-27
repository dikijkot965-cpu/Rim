import { Logger, type LoggerContext, type LoggerSink } from '../../src/core/logger.js';

const sink: LoggerSink = {
  info: (...args: unknown[]) => { void args; },
  warn: (...args: unknown[]) => { void args; },
  error: (...args: unknown[]) => { void args; }
};
const logger = new Logger({ app: 'RIM', version: '4', sink });
const context: LoggerContext = logger.context({ correlationId: 'trace-1', requestId: 'request-1' });
logger.info('auth.started', context);
logger.warn('auth.retry', { attempt: 2 });
logger.error('auth.failed', new Error('offline'), { requestId: 'request-1' });

// @ts-expect-error logger sinks must expose callable log methods.
new Logger({ sink: 42 });
void context;
