import type { RunStreams } from '../run.ts';

/** Creates writers that collect what a run writes, with readers of the collected text. */
export function captureStreams(): RunStreams & { readonly out: () => string; readonly err: () => string } {
  let out = '';
  let err = '';
  return {
    stdout: {
      write: (chunk: string) => {
        out += chunk;
        return true;
      },
    },
    stderr: {
      write: (chunk: string) => {
        err += chunk;
        return true;
      },
    },
    out: () => out,
    err: () => err,
  };
}
