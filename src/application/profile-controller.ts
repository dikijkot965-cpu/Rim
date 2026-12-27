import { ProfileController as RuntimeProfileController } from './profile-controller-runtime.js';

export interface ProfileRecord extends Record<string, any> {
  id?: string | number | null;
  username?: string | null;
  display_name?: string | null;
}

export type ProfileControllerResult<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; error: unknown }>;

export interface ProfileControllerWindow extends Window {
  showModal?: (html: string) => void;
  closeModal?: () => void;
  startChatWith?: (userId: string) => void;
  startSecretChatWith?: (userId: string) => void;
  rimOpenAddUserToGroup?: (userId: string, username: string) => void;
  openMemberCard?: () => void;
  signOut?: () => void;
}

export interface ProfileControllerOptions extends Record<string, any> {
  client?: any;
  getUser?: () => { id?: string | number | null } | null | undefined;
  getProfile?: () => ProfileRecord | null | undefined;
  setProfile?: ((profile: ProfileRecord) => void) | null;
  isImperator?: () => boolean;
  notify?: (message: string) => void;
  showModal?: (html: string) => void;
  closeModal?: () => void;
  documentRef?: Document | null;
  windowRef?: ProfileControllerWindow | null;
  logger?: {
    warn?: (event: string, context?: Record<string, unknown>) => void;
  } | null;
}

export interface ProfileController extends RuntimeProfileController {
  ensureProfile(): Promise<ProfileControllerResult<ProfileRecord>>;
  loadProfile(): Promise<ProfileControllerResult<ProfileRecord | null>>;
  open(): Promise<ProfileControllerResult<ProfileRecord | null>>;
  openPublicProfile(profileId: unknown): Promise<ProfileControllerResult<ProfileRecord>>;
  saveFromDom(): Promise<ProfileControllerResult<ProfileRecord>>;
  dispose(): void;
}

/**
 * Typed application boundary over the TypeScript-owned profile runtime.
 * The generated JavaScript file preserves the existing browser import path.
 */
export class ProfileController extends RuntimeProfileController {
  constructor(options: ProfileControllerOptions = {}) {
    super(options);
  }
}
