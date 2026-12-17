export type SyncErrorCode =
  | 'NEED_PASSPHRASE'
  | 'DECRYPT_FAILED'
  | 'MISSING_SALT'
  | 'INVALID_ENVELOPE'
  | 'HTTP_ERROR'
  | 'NETWORK_ERROR'
  | 'NOT_CONFIGURED';

export class SyncError extends Error {
  code: SyncErrorCode;
  details?: Record<string, unknown>;

  constructor(code: SyncErrorCode, message?: string, details?: Record<string, unknown>) {
    super(message ?? code);
    this.name = 'SyncError';
    this.code = code;
    this.details = details;
  }
}