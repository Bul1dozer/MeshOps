import { ERROR_CODES, type ErrorCode, type IpcError } from './types';

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export const isErrorCode = (v: unknown): v is ErrorCode =>
  typeof v === 'string' && (ERROR_CODES as readonly string[]).includes(v);

export function makeError(
  code: ErrorCode,
  message: string,
  retryable = false,
  details: unknown | null = null,
): IpcError {
  return { code, message, details, retryable };
}

/**
 * Normalise anything a transport may reject with into the contract's error envelope.
 * Tauri rejects with the serialised `IpcError` for command errors, but with a bare string for
 * framework-level failures (for example an unregistered command).
 */
export function normaliseError(e: unknown): IpcError {
  if (isRecord(e) && typeof e.message === 'string') {
    if (isErrorCode(e.code)) {
      return {
        code: e.code,
        message: e.message,
        details: e.details ?? null,
        retryable: e.retryable === true,
      };
    }
    return makeError('internal_error', e.message, false, { unrecognisedCode: String(e.code) });
  }
  if (typeof e === 'string') {
    if (/not found/i.test(e)) {
      return makeError('not_available', 'The backend does not provide this command yet.', false, e);
    }
    return makeError('internal_error', e);
  }
  if (e instanceof Error) return makeError('internal_error', e.message);
  return makeError('internal_error', 'The backend returned an unrecognised error.');
}

export function malformed(command: string, problem?: string): IpcError {
  return makeError(
    'internal_error',
    `The backend returned an unexpected response for "${command}".`,
    false,
    problem === undefined ? null : { command, problem },
  );
}
