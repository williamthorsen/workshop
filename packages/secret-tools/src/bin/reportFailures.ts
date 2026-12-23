import { UsageError, type Writer } from '@williamthorsen/toolbelt.cli/candidate';
import { describeError } from '@williamthorsen/toolbelt.errors';
import { SecretPromptError, SecretStoreError, UnstorableSecretError } from '@williamthorsen/toolbelt.secrets/candidate';

export const EXIT_BACKEND = 3;
export const EXIT_NO_RESULT = 1;
export const EXIT_OK = 0;

/** The invocation name, which prefixes every message that the CLI writes to stderr. */
export const PROGRAM_NAME = 'thor-secret';

/**
 * Runs a command's body, writing a backend failure to stderr with exit 3 and reporting a prompt that produced no
 * secret or a secret that the backend cannot store as a usage error, which exits 2 with a pointer to help. Any other
 * error propagates.
 */
export async function reportFailures(stderr: Writer, body: () => number | Promise<number>): Promise<number> {
  try {
    return await body();
  } catch (error) {
    if (error instanceof SecretStoreError) {
      stderr.write(`${PROGRAM_NAME}: ${describeError(error)}\n`);
      return EXIT_BACKEND;
    }
    if (error instanceof SecretPromptError || error instanceof UnstorableSecretError) {
      throw new UsageError(describeError(error), { cause: error });
    }

    throw error;
  }
}
