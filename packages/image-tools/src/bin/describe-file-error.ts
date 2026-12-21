import { describeError } from '@williamthorsen/toolbelt.errors';

/** Names a filesystem error by its code, such as `ENOENT`, or by its message when it lacks one. */
export function describeFileError(error: unknown): string {
  return error instanceof Error && 'code' in error && typeof error.code === 'string'
    ? error.code
    : describeError(error);
}
