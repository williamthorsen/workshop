import type { RenderedOutput } from './renderCheck.ts';
import type { RunStreams } from './run.ts';

/** Writes a command's rendered output to its streams and returns its exit code. */
export function writeOutput(output: RenderedOutput, streams: RunStreams): number {
  if (output.stderr !== '') streams.stderr.write(output.stderr);
  if (output.stdout !== '') streams.stdout.write(output.stdout);
  return output.exitCode;
}
