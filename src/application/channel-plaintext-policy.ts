/**
 * Fail-closed policy gate for legacy channel features that persist plaintext.
 * E2E-enabled private channels must never silently fall back to these paths.
 */
export interface ChannelPlaintextUser {
  readonly id: string | number;
}
export interface ChannelPlaintextChannel {
  readonly id: string | number;
  readonly is_public: boolean;
}
export interface ChannelPlaintextScopeValue {
  readonly enabled?: unknown;
  readonly pendingActivation?: unknown;
}
export interface ChannelPlaintextScopeResult {
  readonly ok: boolean;
  readonly value?: ChannelPlaintextScopeValue | null;
  readonly error?: unknown;
}
export interface ChannelPlaintextScopeRepository {
  getScope(
    scope: { readonly type: 'private_channel'; readonly id: string | number; readonly is_public: false },
    userId: string | number
  ): Promise<ChannelPlaintextScopeResult | null | undefined>;
}
export interface ChannelPlaintextLogger {
  warn?: (event: string, context: Record<string, unknown>) => void;
}
export interface ChannelPlaintextGateOptions {
  readonly getUser?: () => ChannelPlaintextUser | null | undefined;
  readonly getChannel?: () => ChannelPlaintextChannel | null | undefined;
  readonly e2eScopeRepository?: ChannelPlaintextScopeRepository | null;
  readonly notify?: (message: string) => void;
  readonly logger?: ChannelPlaintextLogger | null;
}
export type ChannelPlaintextGate = (
  operation: unknown,
  channelOverride?: ChannelPlaintextChannel | null
) => Promise<boolean>;

function errorMessage(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = (error as { readonly message?: unknown }).message;
    if (message) return String(message);
  }
  return String(error);
}

export function createChannelPlaintextGate({
  getUser,
  getChannel,
  e2eScopeRepository,
  notify = () => {},
  logger = null
}: ChannelPlaintextGateOptions = {}): ChannelPlaintextGate {
  return async function canPerformPlaintextChannelOperation(operation, channelOverride = null): Promise<boolean> {
    const channel = channelOverride || getChannel?.() || null;
    const user = getUser?.();
    const reject = (message: string): false => { notify?.(message); return false; };
    if (!user?.id) return reject('Для операции требуется вход в РИМ.');
    if (!channel?.id || typeof channel.is_public !== 'boolean') {
      return reject('Не удалось подтвердить тип канала. Операция остановлена.');
    }
    const sameContext = (): boolean => {
      const activeChannel = getChannel?.();
      return String(getUser?.()?.id || '') === String(user.id)
        && String(activeChannel?.id || '') === String(channel.id);
    };
    if (channel.is_public === true) {
      return sameContext() || reject('Операция отменена: аккаунт или канал изменился.');
    }
    if (typeof e2eScopeRepository?.getScope !== 'function') {
      return reject('Не удалось проверить режим защиты канала. Операция остановлена.');
    }
    let result: ChannelPlaintextScopeResult | null | undefined;
    try {
      result = await e2eScopeRepository.getScope({ type: 'private_channel', id: channel.id, is_public: false }, user.id);
    } catch (error) {
      logger?.warn?.('channels.plaintext_operation.scope_lookup_failed', {
        operation: String(operation || 'unknown'), channelId: String(channel.id), message: errorMessage(error)
      });
      return reject('Не удалось проверить режим защиты канала. Операция остановлена.');
    }
    if (!sameContext()) return reject('Операция отменена: аккаунт или канал изменился.');
    if (!result?.ok) {
      logger?.warn?.('channels.plaintext_operation.scope_lookup_failed', {
        operation: String(operation || 'unknown'), channelId: String(channel.id), message: result?.error ? errorMessage(result.error) : 'unknown'
      });
      return reject('Не удалось проверить режим защиты канала. Операция остановлена.');
    }
    if (typeof result.value?.enabled !== 'boolean') return reject('Не удалось подтвердить режим защиты канала. Операция остановлена.');
    if (result.value.pendingActivation === true && result.value.enabled !== true) return reject('Состояние ожидания E2E противоречиво. Операция остановлена.');
    if (result.value.enabled || result.value.pendingActivation === true) return reject('В этом канале требуется E2E. Операция с открытыми данными недоступна.');
    return true;
  };
}
