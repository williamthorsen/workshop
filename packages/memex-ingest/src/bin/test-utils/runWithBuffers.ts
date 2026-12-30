import { createTextBuffer } from '@williamthorsen/toolbelt.cli/candidate';

import { run, type RunEffects } from '../run.ts';

/** What a run of the CLI wrote to each stream, and the exit code with which it ended. */
export interface BufferedRun {
  readonly exitCode: number;
  readonly stderr: string;
  readonly stdout: string;
}

/** Runs the CLI against text buffers and returns what it wrote to each and the exit code. */
export async function runWithBuffers(args: readonly string[], effects: RunEffects): Promise<BufferedRun> {
  const stdout = createTextBuffer();
  const stderr = createTextBuffer();
  const exitCode = await run(args, effects, { stderr, stdout });
  return { exitCode, stderr: stderr.text, stdout: stdout.text };
}
