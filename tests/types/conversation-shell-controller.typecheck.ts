import type { ConversationShellOptions, ShellConversation } from '../../src/application/conversation-shell-controller.ts';
import { ConversationShellController } from '../../src/application/conversation-shell-controller.ts';

const conversation: ShellConversation = { id: 'group-1', type: 'group', avatar_path: 'group/avatar.webp' };
const options: ConversationShellOptions = {
  client: {
    storage: {
      from: bucket => ({
        createSignedUrl: async (path, expiresIn) => {
          void bucket; void path; void expiresIn;
          return { data: { signedUrl: 'https://storage.example.test/avatar.webp' }, error: null };
        }
      })
    }
  },
  documentRef: null,
  windowRef: null
};
const controller = new ConversationShellController(options);
controller.paintProvisionalHeader(conversation);
const avatar: Promise<string | null> = controller.applyGroupAvatar(conversation);
const shellResult: Promise<string | null> | null = controller.applyAfterSelection(conversation, { renderList: false });
void avatar; void shellResult;
// @ts-expect-error conversation IDs must be strings or numbers
const invalidConversation: ShellConversation = { id: {}, type: 'group' };
void invalidConversation;
