import type { RunStreams } from './run.ts';

/** What a command writes to each stream, and the code with which it exits. */
export interface RenderedOutput {
  readonly exitCode: number;
  readonly stderr: string;
  readonly stdout: string;
}

/** Writes a command's rendered output to its streams and returns its exit code. */
export function writeOutput(output: RenderedOutput, streams: RunStreams): number {
  if (output.stderr !== '') streams.stderr.write(output.stderr);
  if (output.stdout !== '') streams.stdout.write(output.stdout);
  return output.exitCode;
}
