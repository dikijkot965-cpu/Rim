import { normalizeError, RimError, type RimErrorOptions } from '../../src/core/errors.js';
const options: RimErrorOptions = { retryable: true, correlationId: 'trace-1', cause: new Error('cause') };
const error = new RimError('NETWORK', 'Offline', options);
const normalized: RimError = normalizeError(error);
const retryable: boolean = normalized.retryable;
const cause: unknown = normalized.cause;
void retryable; void cause;
// @ts-expect-error retryability must be boolean.
const invalid: RimErrorOptions = { retryable: 'yes' };
void invalid;
