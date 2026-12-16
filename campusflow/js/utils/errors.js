// Converts technical errors into safe, human messages. Never surfaces SQL, keys, or stack traces.
export class AppError extends Error { constructor(message, code) { super(message); this.name = 'AppError'; this.code = code; } }

export function friendlyError(err) {
  const msg = String(err?.message ?? '');
  const code = err?.code ?? err?.status;
  if (err instanceof AppError) return err.message;
  if (/invalid login credentials/i.test(msg)) return 'Incorrect email or password.';
  if (/email not confirmed/i.test(msg)) return 'Please confirm your email address before signing in.';
  if (/rate limit|too many/i.test(msg) || code === 429) return 'Too many attempts. Please wait a few minutes and try again.';
  if (/failed to fetch|networkerror|network request failed|load failed/i.test(msg)) return 'Network problem. Check your connection and try again.';
  if (/jwt expired|refresh token|not authenticated/i.test(msg)) return 'Your session has expired. Please sign in again.';
  if (code === '42501' || code === 401 || code === 403 || /permission denied|row-level security/i.test(msg)) return 'You do not have permission to do that.';
  if (code === '23505') return 'That code or name is already in use.';
  if (code === '23503') return 'This record is linked to other data and cannot be changed that way.';
  if (code === '23514') return 'One or more values are outside the allowed range.';
  if (code === '23502') return 'A required field is missing.';
  if (code === 'P0001' && msg) return msg;          // business-rule messages raised by our RPCs are written to be user-safe
  if (/should be different from the old password|same password/i.test(msg)) return 'Choose a password you have not used before.';
  if (/password should|weak password/i.test(msg)) return 'That password is too weak. Use a longer, less common password.';
  return 'Something went wrong. Please try again, and contact support if it continues.';
}
export function logError(scope, err) { console.error(`[CampusFlow:${scope}]`, err); } // hook for an error-monitoring service
