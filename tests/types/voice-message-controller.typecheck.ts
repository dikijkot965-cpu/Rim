import {
  VoiceMessageController,
  type VoiceMessageClient,
  type VoiceMessageControllerOptions,
  type VoiceRecordContext
} from '../../src/application/voice-message-controller.ts';

const recordContext: VoiceRecordContext = {
  userId: 'user-1',
  conversationId: 'conversation-1'
};

const options: VoiceMessageControllerOptions = {
  client: {} as VoiceMessageClient,
  getUser: () => ({ id: recordContext.userId }),
  getActiveConversation: () => ({ id: recordContext.conversationId, type: 'direct' }),
  reloadMessages: async () => {},
  notify: () => {}
};

const controller = new VoiceMessageController(options);
void controller.send(new Blob(['voice'], { type: 'audio/webm' }), 2, recordContext);
void controller.sendPreview();
controller.cancelRecording();
controller.dispose();

// @ts-expect-error mediaDevices must expose getUserMedia.
new VoiceMessageController({ mediaDevices: 42 });

// @ts-expect-error voice record context must contain both identity dimensions.
const invalidContext: VoiceRecordContext = { userId: 'user-1' };

void invalidContext;
