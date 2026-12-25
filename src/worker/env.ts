export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  /** Slows down password guessing. */
  AUTH_LIMIT: { limit(o: { key: string }): Promise<{ success: boolean }> };
  NAME_LIMIT: { limit(o: { key: string }): Promise<{ success: boolean }> };
  /** Everything one signed-in person does. */
  USER_LIMIT: { limit(o: { key: string }): Promise<{ success: boolean }> };
  /** Signs sign-in cookies and strengthens stored password hashes. Changing it invalidates every password. */
  SESSION_SECRET: string;
  /** SHA-256 (hex) of the owner's access key, which claims or recovers the owner account. */
  ACCESS_KEY_HASH: string;
  /** VAPID private key as a JWK string. Optional: without it, reminders are unavailable. */
  VAPID_PRIVATE_JWK?: string;
  /** Contact address push services may use, e.g. your app URL. */
  VAPID_CONTACT?: string;
  /** SHA-256 (hex) of the read-only assistant token. Optional. */
  ASSISTANT_TOKEN_HASH?: string;
}
export interface User { id: string; username: string; password: string }
export type App = { Bindings: Env; Variables: { user: User } };
export const OWNER = 'owner';
