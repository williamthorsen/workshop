import { describe, expect, it } from 'vitest';

import type { AwsClient, AwsOutcome } from '../../clients/aws/createAwsClient.ts';
import { proveSendingKey } from '../proveSendingKey.ts';

const ACCESS_KEY = { accessKeyId: 'AKIANEW', secretAccessKey: 'secret' };

const TARGET = { from: 'sign-in@example.com', identity: 'example.com' };

const PROPAGATING: AwsOutcome = {
  kind: 'failed',
  code: 'InvalidClientTokenId',
  detail: 'invalid',
  isLoginFailure: false,
};

describe(proveSendingKey, () => {
  it('gives up once the waits would pass 60 seconds', async () => {
    const waits: number[] = [];

    const proof = await proveSendingKey(
      createSender(() => PROPAGATING),
      ACCESS_KEY,
      TARGET,
      (ms) => {
        waits.push(ms);
        return Promise.resolve();
      },
    );

    expect(proof).toStrictEqual({ kind: 'failed', reason: 'the key could not send from sign-in@example.com: invalid' });
    expect(waits).toStrictEqual([2000, 4000, 8000, 10_000, 10_000, 10_000, 10_000]);
  });

  it('fails when the other send fails for a reason other than a refusal', async () => {
    const throttled: AwsOutcome = { kind: 'failed', code: 'Throttling', detail: 'slow down', isLoginFailure: false };

    const proof = await proveSendingKey(
      createSender((from) => (from === TARGET.from ? { kind: 'ok' } : throttled)),
      ACCESS_KEY,
      TARGET,
      () => Promise.resolve(),
    );

    expect(proof).toStrictEqual({
      kind: 'failed',
      reason: 'the send from thor-aws-proof@example.com failed for a reason other than a refusal: slow down',
    });
  });

  it('picks another address when the From address is the default other one', async () => {
    const froms: string[] = [];
    const denied: AwsOutcome = { kind: 'failed', code: 'AccessDenied', detail: 'denied', isLoginFailure: false };

    const proof = await proveSendingKey(
      createSender((from) => {
        froms.push(from);
        return froms.length === 1 ? { kind: 'ok' } : denied;
      }),
      ACCESS_KEY,
      { from: 'thor-aws-proof@example.com', identity: 'example.com' },
      () => Promise.resolve(),
    );

    expect(proof).toStrictEqual({ kind: 'proved', otherFrom: 'thor-aws-proof-2@example.com' });
  });
});

// region | Helpers

/** Returns a client whose only method, `sendProofEmail`, answers each send from the given function. */
function createSender(send: (from: string) => AwsOutcome): AwsClient {
  const unexpected = (): never => {
    throw new Error('Unexpected call');
  };
  return {
    createAccessKey: unexpected,
    createUser: unexpected,
    deleteAccessKey: unexpected,
    getAccessKeyLastUsed: unexpected,
    getAccountId: unexpected,
    getUser: unexpected,
    getUserPolicy: unexpected,
    listAccessKeyIds: unexpected,
    listAccessKeys: unexpected,
    putUserPolicy: unexpected,
    sendProofEmail: ({ from }) => send(from),
    tagUser: unexpected,
  };
}

// endregion | Helpers
