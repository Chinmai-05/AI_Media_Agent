/**
 * Credential helper: decrypts a SocialAccount's access token when it is stored encrypted.
 * The decrypted token is used only within the server-side publishing pipeline and never
 * returned to the client in API responses.
 */
import { decrypt } from "@/lib/security/encryption";

export interface RawCredential {
  accessToken: string;
  encrypted?: boolean;
}

/**
 * Returns the plaintext access token from a stored credential.
 * If encrypted=true, decrypts using AES-256-GCM before returning.
 * Returns null if credential is missing or decryption fails.
 */
export function resolveAccessToken(credential: RawCredential | null | undefined): string | null {
  if (!credential?.accessToken) return null;
  if (credential.encrypted) {
    const decrypted = decrypt(credential.accessToken);
    return decrypted || null;
  }
  return credential.accessToken;
}
