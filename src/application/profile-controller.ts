import { ProfileController as RuntimeProfileController } from './profile-controller-runtime.js';

export interface ProfileRecord {
  [key: string]: unknown;
  id?: string | number | null;
  username?: string | null;
  display_name?: string | null;
}

export interface ProfileControllerResult<T> {
  readonly ok: boolean;
  readonly value?: T;
  readonly error?: unknown;
}

export interface ProfileControllerWindow extends Window {
  showModal?: (html: string) => void;
  closeModal?: () => void;
  startChatWith?: (userId: string) => void;
  startSecretChatWith?: (userId: string) => void;
  rimOpenAddUserToGroup?: (userId: string, username: string) => void;
  openMemberCard?: () => void;
  signOut?: () => void;
}

export interface ProfileControllerOptions {
  client?: unknown;
  getUser?: () => { id?: string | number | null } | null | undefined;
  getProfile?: () => ProfileRecord | null | undefined;
  setProfile?: (profile: ProfileRecord) => void;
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
 * Typed application boundary around the existing browser runtime.
 * Runtime behavior remains in profile-controller-runtime.js until its
 * internal Supabase/DOM contracts can be migrated without changing callers.
 */
export class ProfileController extends RuntimeProfileController {
  constructor(options: ProfileControllerOptions = {}) {
    super(options);
  }
}
