import http from 'node:http';

import { describe, expect, it } from 'vitest';

import { createDecisionClient } from '../create-decision-client.ts';
import { serveFakeSystemone } from '../test-utils/serve-fake-systemone.ts';
import type { DecisionRequest } from '../types.ts';

const request: DecisionRequest = {
  state: 'Invoice 2291 from Acme Hosting.',
  questions: { act: { type: 'yes-no', instructions: 'Should the judge read this?' } },
};

describe(createDecisionClient, () => {
  it('posts the wire request and returns the typed answers', async () => {
    await using server = await serveFakeSystemone(() => ({
      status: 200,
      body: { id: 'x', answers: { act: { type: 'noul', noul: 0.04 } } },
    }));

    const result = await createDecisionClient({ endpoint: server.endpoint }).ask(request);

    expect(result).toStrictEqual({ ok: true, answers: { act: { type: 'yes-no', probability: 0.04 } } });
    expect(server.requests).toStrictEqual([
      { state: request.state, questions: { act: { type: 'noul', instructions: 'Should the judge read this?' } } },
    ]);
  });

  it('reports a server that is not running as unreachable', async () => {
    const endpoint = await findClosedEndpoint();

    const result = await createDecisionClient({ endpoint }).ask(request);

    expect(result).toMatchObject({ ok: false, kind: 'unreachable', message: expect.stringContaining(endpoint) });
  });

  it('reports a server that does not answer in time as unreachable', async () => {
    await using server = await serveFakeSystemone(() => new Promise(() => {}));

    const result = await createDecisionClient({ endpoint: server.endpoint, timeoutMs: 50 }).ask(request);

    expect(result).toStrictEqual({
      ok: false,
      kind: 'unreachable',
      message: `${server.endpoint} did not answer within 50 ms`,
    });
  });

  it.each([
    [413, 'state of 20000 characters exceeds the limit of 12000'],
    [422, 'instructions is required'],
  ])('reports a %i as refused, with the server message', async (status, message) => {
    await using server = await serveFakeSystemone(() => ({ status, body: { error: { code: status, message } } }));

    const result = await createDecisionClient({ endpoint: server.endpoint }).ask(request);

    expect(result).toStrictEqual({ ok: false, kind: 'refused', message });
  });

  it('reports an error status without a message by its status', async () => {
    await using server = await serveFakeSystemone(() => ({ status: 500, body: 'Internal Server Error' }));

    const result = await createDecisionClient({ endpoint: server.endpoint }).ask(request);

    expect(result).toStrictEqual({ ok: false, kind: 'refused', message: 'HTTP 500' });
  });

  it('reports a body that is not JSON as malformed', async () => {
    await using server = await serveFakeSystemone(() => ({ status: 200, body: '<html>' }));

    const result = await createDecisionClient({ endpoint: server.endpoint }).ask(request);

    expect(result).toStrictEqual({ ok: false, kind: 'malformed', message: 'the body is not JSON' });
  });

  it('reports an answer of the wrong type as malformed', async () => {
    await using server = await serveFakeSystemone(() => ({
      status: 200,
      body: { answers: { act: { type: 'choice', choice: 'a', probabilities: { a: 1 }, confidence: 1 } } },
    }));

    const result = await createDecisionClient({ endpoint: server.endpoint }).ask(request);

    expect(result).toStrictEqual({
      ok: false,
      kind: 'malformed',
      message: 'the answer to "act" is missing or is not a yes-no answer',
    });
  });
});

// region | Helpers

/** Returns an endpoint on a loopback port that was free a moment ago and has nothing listening on it. */
async function findClosedEndpoint(): Promise<string> {
  const server = http.createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('The probe server has no port.');
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return `http://127.0.0.1:${address.port}/v1/systemone`;
}

// endregion | Helpers
