/** A run that cannot keep its files apart from other edits: outside git, over a dirty state, or a failed commit. */
export class IngestCommitError extends Error {
  override readonly name = 'IngestCommitError';
}
