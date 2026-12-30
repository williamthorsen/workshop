import type { CommandOutcome, CommandRunner } from '../CommandRunner.ts';

/** A call that a fake command runner recorded. */
export interface FakeCommandCall {
  readonly argv: readonly string[];
  readonly cwd: string;
}

/** A `CommandRunner` that records its calls, with the array that holds them. */
export interface FakeCommandRunner extends CommandRunner {
  readonly calls: FakeCommandCall[];
}

/**
 * Creates a `CommandRunner` that records each call and resolves with the next of `outcomes`, repeating the last one,
 * or with a zero exit when `outcomes` is empty.
 */
export function createFakeCommandRunner(outcomes: readonly CommandOutcome[] = []): FakeCommandRunner {
  const calls: FakeCommandCall[] = [];
  return {
    calls,
    run(argv, cwd) {
      calls.push({ argv: [...argv], cwd });
      const outcome = outcomes[Math.min(calls.length, outcomes.length) - 1];
      return Promise.resolve(outcome ?? { status: 'exited', code: 0, stderr: '' });
    },
  };
}
