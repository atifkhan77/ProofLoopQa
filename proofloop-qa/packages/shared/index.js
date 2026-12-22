const { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } = require('node:crypto');

const PREFIX = 'enc:v1:';
const IV_BYTES = 12;
const TAG_BYTES = 16;

/** ENCRYPTION_KEY (32 bytes, base64 or hex). Outside production a key is derived from JWT_SECRET. */
function vaultKey(env = process.env) {
  const raw = env.ENCRYPTION_KEY;
  if (raw) {
    const key = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64');
    if (key.length !== 32) throw new Error('ENCRYPTION_KEY must be 32 bytes encoded as base64 or hex');
    return key;
  }
  if (env.NODE_ENV === 'production') throw new Error('ENCRYPTION_KEY must be set in production');
  if (!env.JWT_SECRET) throw new Error('ENCRYPTION_KEY or JWT_SECRET must be set');
  return Buffer.from(hkdfSync('sha256', env.JWT_SECRET, 'proofloop', 'vault-dev-key', 32));
}

const isEncrypted = (value) => typeof value === 'string' && value.startsWith(PREFIX);

/** AES-256-GCM. `context` is authenticated, so a ciphertext cannot be moved to another field. */
function encryptSecret(plaintext, context) {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', vaultKey(), iv);
  cipher.setAAD(Buffer.from(context));
  const body = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
}

/** Values stored before encryption existed have no prefix and are returned unchanged. */
function decryptSecret(stored, context) {
  if (!isEncrypted(stored)) return stored;
  const data = Buffer.from(stored.slice(PREFIX.length), 'base64');
  const decipher = createDecipheriv('aes-256-gcm', vaultKey(), data.subarray(0, IV_BYTES), { authTagLength: TAG_BYTES });
  decipher.setAAD(Buffer.from(context));
  decipher.setAuthTag(data.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
  return Buffer.concat([decipher.update(data.subarray(IV_BYTES + TAG_BYTES)), decipher.final()]).toString('utf8');
}

const VAULT_CONTEXT = Object.freeze({
  environmentVariable: 'EnvironmentVariable.value',
  databaseConnection: 'ProjectEnvironment.dbConnectionString',
  jiraToken: 'Integration.jiraApiToken',
  slackWebhook: 'Integration.webhookUrl',
});

/** One-way hash for high-entropy random tokens (invitations, API tokens). Not for passwords. */
const hashToken = (token) => createHash('sha256').update(token).digest('hex');

module.exports = { encryptSecret, decryptSecret, isEncrypted, vaultKey, hashToken, VAULT_CONTEXT };
