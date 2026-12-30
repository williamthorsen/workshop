/**
 * A judge's model output that is not a valid list of actions. The run reports the group as a judgment failure, writes
 * nothing for it, and judges it again on the next run.
 */
export class JudgeOutputError extends Error {
  override readonly name = 'JudgeOutputError';
}
