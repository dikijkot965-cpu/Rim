import {
  CONNECTION,
  resolveConnectionStatus,
  type ConnectionSeverity,
  type ConnectionStatus
} from '../../src/domain/connection.ts';

const online: ConnectionStatus = resolveConnectionStatus({ online: true }).status;
const severity: ConnectionSeverity = resolveConnectionStatus({ online: false }).severity;
const unknown: ConnectionStatus = CONNECTION.UNKNOWN;
void online;
void severity;
void unknown;

// @ts-expect-error transport states are a closed union
const invalidStatus: ConnectionStatus = 'connected';
// @ts-expect-error severity is not a free-form string
const invalidSeverity: ConnectionSeverity = 'critical';
void invalidStatus;
void invalidSeverity;
