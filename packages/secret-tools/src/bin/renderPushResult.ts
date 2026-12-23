import type { ConsumerPushOutcome } from '../consumers/pushToConsumer.ts';

/** Renders a push as one JSON document, with `null` for each field that an outcome does not have. */
export function renderPushJson({ consumers, recorded, secret }: PushReport): string {
  const document = {
    secret,
    consumers: consumers.map((outcome) => ({
      address: outcome.address,
      status: outcome.status,
      pushedAt: outcome.status === 'pushed' ? outcome.pushedAt : null,
      detail: outcome.status === 'failed' ? outcome.detail : null,
    })),
    recorded,
  };

  return `${JSON.stringify(document, undefined, 2)}\n`;
}

/**
 * Renders a push as one line per consumer, then a line that counts the consumers pushed, or that would be under a
 * dry run, and those that failed. A secret without consumers renders as nothing.
 */
export function renderPushText({ consumers, dryRun, secret }: PushReport): string {
  if (consumers.length === 0) return '';

  const verb = dryRun ? 'would push' : 'pushed';
  const lines = consumers.map((outcome) =>
    outcome.status === 'failed' ? `failed ${outcome.address}: ${outcome.detail}` : `${verb} ${outcome.address}`,
  );
  const failed = consumers.filter(({ status }) => status === 'failed').length;
  const noun = consumers.length === 1 ? 'consumer' : 'consumers';
  const summary = `${verb} ${consumers.length - failed} of ${consumers.length} ${noun} of ${secret}`;

  return `${[...lines, failed === 0 ? summary : `${summary}; ${failed} failed`].join('\n')}\n`;
}

/** What a push did, as the renderers read it. */
export interface PushReport {
  readonly consumers: readonly ConsumerPushOutcome[];
  readonly dryRun: boolean;
  /** Whether at least one push was recorded on the item. */
  readonly recorded: boolean;
  /** The item's title, which names the secret as `<service>[:<account>]`. */
  readonly secret: string;
}
