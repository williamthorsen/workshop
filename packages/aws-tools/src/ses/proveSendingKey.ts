import type { AccessKey, AwsClient, AwsOutcome } from '../clients/aws/createAwsClient.ts';

/** The address of SES's mailbox simulator that accepts every message. */
export const SIMULATOR_ADDRESS = 'success@simulator.amazonses.com';

// The waits between attempts of the accepted send while a new key propagates; the last one repeats to the limit.
const PROOF_WAITS_MS = [2000, 4000, 8000, 10_000];
const PROOF_LIMIT_MS = 60_000;

// The error codes with which a send fails while a new key or its policy propagates.
const PROPAGATION_CODES: ReadonlySet<string> = new Set([
  'AccessDenied',
  'AccessDeniedException',
  'InvalidClientTokenId',
  'SignatureDoesNotMatch',
  'UnrecognizedClientException',
]);

/**
 * Proves that a key may send from `from` and from no other address: A send from `from` to SES's mailbox simulator
 * must succeed, retried while the key propagates, and a send from another address on the identity must then be
 * refused.
 */
export async function proveSendingKey(
  aws: AwsClient,
  accessKey: AccessKey,
  { from, identity }: { readonly from: string; readonly identity: string },
  sleep: (ms: number) => Promise<void>,
): Promise<SendingKeyProof> {
  let waited = 0;
  let attempt = 0;
  for (;;) {
    const sent = aws.sendProofEmail({ accessKey, from, to: SIMULATOR_ADDRESS });
    if (sent.kind === 'ok') break;

    const wait = PROOF_WAITS_MS[Math.min(attempt, PROOF_WAITS_MS.length - 1)] ?? 0;
    if (!isPropagating(sent) || waited + wait > PROOF_LIMIT_MS) {
      return { kind: 'failed', reason: `the key could not send from ${from}: ${describeSendFailure(sent)}` };
    }
    await sleep(wait);
    waited += wait;
    attempt += 1;
  }

  const otherFrom = pickOtherFrom(from, identity);
  const refused = aws.sendProofEmail({ accessKey, from: otherFrom, to: SIMULATOR_ADDRESS });
  if (refused.kind === 'ok') {
    return {
      kind: 'failed',
      reason: `the key could send from ${otherFrom}, so the policy does not limit the From address`,
    };
  }
  if (refused.kind === 'missing' || refused.code?.startsWith('AccessDenied') !== true) {
    return {
      kind: 'failed',
      reason: `the send from ${otherFrom} failed for a reason other than a refusal: ${describeSendFailure(refused)}`,
    };
  }

  return { kind: 'proved', otherFrom };
}

/** What proving a key found: the address whose send was refused, or the reason that the proof failed. */
export type SendingKeyProof = { kind: 'failed'; reason: string } | { kind: 'proved'; otherFrom: string };

// region | Helpers

/** Describes a failed send. */
function describeSendFailure(outcome: AwsOutcome): string {
  if (outcome.kind === 'missing') return 'aws is not on PATH';
  return outcome.kind === 'failed' ? outcome.detail : 'it succeeded';
}

/** Reports whether a failed send is one that a key or policy still propagating explains. */
function isPropagating(outcome: AwsOutcome): boolean {
  return outcome.kind === 'failed' && outcome.code !== undefined && PROPAGATION_CODES.has(outcome.code);
}

/** Returns the From address of the send that the key must not be allowed to make. */
function pickOtherFrom(from: string, identity: string): string {
  const candidate = `thor-aws-proof@${identity}`;
  return candidate === from ? `thor-aws-proof-2@${identity}` : candidate;
}

// endregion | Helpers
