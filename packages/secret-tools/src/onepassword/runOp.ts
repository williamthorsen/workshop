import { spawnSync } from 'node:child_process';
import process from 'node:process';

import { describeError } from '@williamthorsen/toolbelt.errors';
import { SecretStoreError } from '@williamthorsen/toolbelt.secrets/candidate';

/** What one run of `op` takes besides its arguments. */
export interface OpOptions {
  /** What to write to `op`'s stdin, which is closed when this is omitted. */
  readonly stdin?: string;
  /** The service account's token, which reaches `op` in its environment alone. */
  readonly token: string;
}

/** How one run of `op` ended. */
export interface OpResult {
  readonly status: number;
  readonly stderr: string;
  readonly stdout: string;
}

/**
 * Runs the 1Password CLI as the service account and waits for it to end. The child's environment is this process's,
 * with the token set and without the 1Password Connect variables, which `op` prefers to a service account's token.
 * An `op` that is not installed, cannot be started, or is killed by a signal throws a `SecretStoreError`; a non-zero
 * exit is returned for the caller to interpret.
 */
export function runOp(args: readonly string[], { stdin, token }: OpOptions): OpResult {
  const { OP_CONNECT_HOST: _connectHost, OP_CONNECT_TOKEN: _connectToken, ...inherited } = process.env;
  const result = spawnSync('op', args, {
    encoding: 'utf8',
    env: { ...inherited, OP_SERVICE_ACCOUNT_TOKEN: token },
    input: stdin,
    maxBuffer: MAX_OUTPUT_BYTES,
    stdio: [stdin === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
  });

  if (result.error !== undefined) {
    if ('code' in result.error && result.error.code === 'ENOENT') {
      throw new SecretStoreError(
        'The 1Password CLI (`op`) is not on PATH. Install it, such as with `brew install --cask 1password-cli`.',
      );
    }
    throw new SecretStoreError(`The 1Password CLI (\`op\`) could not be run (${describeError(result.error)}).`);
  }
  if (result.status === null) {
    throw new SecretStoreError(`The 1Password CLI (\`op\`) was killed by ${result.signal ?? 'a signal'}.`);
  }

  return { status: result.status, stderr: result.stderr, stdout: result.stdout };
}

/** Runs `op`, as `runOp` does; a store or a command takes one, so that a test supplies an in-memory vault. */
export type RunOp = (args: readonly string[], options: OpOptions) => OpResult;

// region | Helpers

/** The ceiling on what one run of `op` may print, which a list of a large vault's items approaches first. */
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

// endregion | Helpers
