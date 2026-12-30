/** How a command that a run ran ended, with what it wrote to stderr. */
export type CommandOutcome =
  | { readonly status: 'exited'; readonly code: number; readonly stderr: string }
  | { readonly status: 'signaled'; readonly signal: string; readonly stderr: string }
  | { readonly status: 'timed-out'; readonly stderr: string }
  | { readonly status: 'errored'; readonly error: string; readonly stderr: string };

/** Runs a command, such as the config's `after-commit` command, without a shell. */
export interface CommandRunner {
  /** Runs `argv` in `cwd` and resolves with how it ended; never rejects. */
  run(argv: readonly string[], cwd: string): Promise<CommandOutcome>;
}
