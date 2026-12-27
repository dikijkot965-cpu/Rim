export declare class ProfileController {
  constructor(options?: unknown);
  ensureProfile(): Promise<any>;
  loadProfile(): Promise<any>;
  open(): Promise<any>;
  openPublicProfile(profileId: unknown): Promise<any>;
  saveFromDom(): Promise<any>;
  dispose(): void;
}
