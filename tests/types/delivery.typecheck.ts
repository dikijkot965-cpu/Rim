import {
  DELIVERY,
  resolveDeliveryStatus,
  shouldShowDeliveryTicks,
  type DeliveryMessage,
  type DeliveryStatus
} from '../../src/domain/delivery.ts';

const message: DeliveryMessage = {
  id: 'message-1',
  sender_id: 'user-1',
  created_at: new Date().toISOString(),
  _rimOutboxStatus: 'sent'
};
const status: DeliveryStatus = resolveDeliveryStatus(message, { receiptsEnabled: true }).status;
const readStatus: DeliveryStatus = DELIVERY.READ;
const shouldShow: boolean = shouldShowDeliveryTicks(message, 'user-1');
void status;
void readStatus;
void shouldShow;

// Delivery states are a closed domain union, not arbitrary server strings.
// @ts-expect-error unknown states must not leak into UI state
const invalidStatus: DeliveryStatus = 'seen';
// @ts-expect-error receipt timestamps are numeric epoch milliseconds
resolveDeliveryStatus(message, { peerReadAt: 'yesterday' });
void invalidStatus;
