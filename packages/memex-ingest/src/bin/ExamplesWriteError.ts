/** A failure to write the examples file of `run --examples`, which ends the run. */
export class ExamplesWriteError extends Error {
  override readonly name = 'ExamplesWriteError';
}
