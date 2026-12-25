/**
 * Pure connection / transport status labels for the client shell.
 */

export const CONNECTION = Object.freeze({
  ONLINE: 'online',
  OFFLINE: 'offline',
  RECONNECTING: 'reconnecting',
  UNKNOWN: 'unknown'
} as const);

export type ConnectionStatus = typeof CONNECTION[keyof typeof CONNECTION];
export type ConnectionSeverity = 'ok' | 'warn' | 'bad';

export interface ConnectionSnapshot {
  readonly online?: boolean | null;
  readonly reconnecting?: boolean;
}

export interface ConnectionStatusView {
  readonly status: ConnectionStatus;
  readonly label: string;
  readonly severity: ConnectionSeverity;
}

export function resolveConnectionStatus(snap: ConnectionSnapshot = {}): ConnectionStatusView {
  if (snap.online === false) {
    return { status: CONNECTION.OFFLINE, label: 'Нет сети', severity: 'bad' };
  }
  if (snap.reconnecting) {
    return { status: CONNECTION.RECONNECTING, label: 'Восстановление связи…', severity: 'warn' };
  }
  if (snap.online === true) {
    return { status: CONNECTION.ONLINE, label: 'На связи', severity: 'ok' };
  }
  return { status: CONNECTION.UNKNOWN, label: 'Статус связи неизвестен', severity: 'warn' };
}
