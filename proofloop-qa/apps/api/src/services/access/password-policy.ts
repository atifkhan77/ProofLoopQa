const MIN_LENGTH = 8;
/** bcrypt silently ignores everything after byte 72, so longer passwords would be truncated. */
const MAX_BYTES = 72;

// Most used passwords (length >= 8) from public breach lists. Compared in lower case.
const COMMON_PASSWORDS = new Set([
  '12345678', '123456789', '1234567890', '11111111', '00000000', '87654321', '12341234', '123123123',
  'password', 'password1', 'password12', 'password123', 'password1!', 'password!', 'passw0rd', 'p@ssw0rd', 'p@ssword',
  'qwertyui', 'qwertyuiop', 'qwerty123', 'qwerty1234', '1q2w3e4r', '1q2w3e4r5t', '1qaz2wsx', 'q1w2e3r4', 'asdfghjkl',
  'abcd1234', 'abc12345', 'a1b2c3d4', 'iloveyou', 'sunshine', 'princess', 'football', 'baseball', 'superman',
  'trustno1', 'welcome1', 'welcome123', 'letmein1', 'letmein123', 'admin123', 'admin1234', 'administrator',
  'changeme', 'changeme123', 'computer', 'internet', 'whatever', 'starwars', 'dragon123', 'monkey123', 'master123',
]);

/** Why a new password is not acceptable, or null. Applies to new passwords only, never to login. */
export function passwordIssue(password: string): string | null {
  if (password.length < MIN_LENGTH) return `Password must be at least ${MIN_LENGTH} characters`;
  if (Buffer.byteLength(password, 'utf8') > MAX_BYTES) {
    return `Password must be at most ${MAX_BYTES} characters (accented letters and emoji count more than once)`;
  }
  if (COMMON_PASSWORDS.has(password.toLowerCase())) return 'This password is too common';
  return null;
}

export const isPasswordSameAsEmail = (password: string, email: string): boolean =>
  password.trim().toLowerCase() === email.trim().toLowerCase();
