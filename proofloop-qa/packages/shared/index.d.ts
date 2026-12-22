export declare const VAULT_CONTEXT: {
  readonly environmentVariable: string;
  readonly databaseConnection: string;
  readonly jiraToken: string;
  readonly slackWebhook: string;
};
/** AES-256-GCM encryption for secrets at rest. Pass the matching VAULT_CONTEXT entry. */
export declare function encryptSecret(plaintext: string, context: string): string;
/** Reverses encryptSecret. Legacy plaintext values are returned unchanged. */
export declare function decryptSecret(stored: string, context: string): string;
export declare function isEncrypted(value: unknown): value is string;
/** Resolves the vault key; throws when the configuration is missing or invalid. */
export declare function vaultKey(env?: Record<string, string | undefined>): Buffer;
/** SHA-256 hex digest for high-entropy random tokens. Not for passwords. */
export declare function hashToken(token: string): string;
