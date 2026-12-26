import { ReplyTargetController, type ReplyMessage } from '../../src/application/reply-target-controller.js';

let selected: ReplyMessage | null = null;
const controller = new ReplyTargetController({
  getMessages: () => [{ id: 'message-1', body: 'Reply target' }],
  setReplyTarget: message => { selected = message; },
  documentRef: undefined
});
const changed: boolean = controller.setReply('message-1');
controller.cancel();
controller.dispose();
void selected;
void changed;
