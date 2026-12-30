import Anthropic from '@anthropic-ai/sdk';
import type { MemexRecord } from '@williamthorsen/memex';
import { isRecord } from '@williamthorsen/toolbelt.objects';
import { describe, expect, it } from 'vitest';

import type { Group, JudgeRequest, WritableKind } from '../../model/types.ts';
import { buildItem } from '../../test-utils/buildItem.ts';
import { ACTION_ENVELOPE_SCHEMA } from '../action-envelope.ts';
import { createClaudeJudge } from '../createClaudeJudge.ts';
import { JudgeOutputError } from '../JudgeOutputError.ts';

const TASK_KIND: WritableKind = {
  recordType: 'task',
  kind: 'payment',
  actions: ['create', 'update'],
  guidance: 'Record a bill that must be paid.',
  schema: { type: 'object', properties: { title: { type: 'string' } } },
};

const GROUP: Group = { source: 'mail', id: 't1', items: [buildItem(), buildItem({ id: 'm2', text: 'Paid' })] };

const TASK: MemexRecord = {
  id: '01JH0000000000000000000001',
  fields: { 'record-type': 'task', kind: 'payment', title: 'Pay the invoice', status: 'open' },
  body: '',
  path: 'records/task/pay--01JH0000000000000000000001.md',
  storeId: 'home',
  version: 'v1',
};

describe(createClaudeJudge, () => {
  it('sends one cached, structured, fallback-enabled request with the model and a medium effort', async () => {
    const api = createStubApi([replyWith({ actions: [] })]);

    await createClaudeJudge({ model: 'claude-opus-5-5', client: api.client }).judge(request());

    expect(api.requests).toHaveLength(1);
    const [sent] = api.requests;
    expect(sent?.url).toMatch(/\/v1\/messages$/);
    expect(sent?.headers.get('anthropic-beta')).toBe('server-side-fallback-2026-07-01');
    expect(sent?.body).toMatchObject({
      model: 'claude-opus-5-5',
      max_tokens: 16_000,
      fallbacks: 'default',
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: ACTION_ENVELOPE_SCHEMA } },
      system: [{ type: 'text', cache_control: { type: 'ephemeral' } }],
    });
    expect(JSON.stringify(sent?.body.messages)).toContain('Pay the invoice');
  });

  it('sends the same system prompt for two groups that share their kinds', async () => {
    const api = createStubApi([replyWith({ actions: [] }), replyWith({ actions: [] })]);
    const judge = createClaudeJudge({ model: 'claude-opus-5-5', client: api.client });

    await judge.judge(request());
    await judge.judge(request({ group: { source: 'mail', id: 't2', items: [buildItem({ id: 'm9', group: 't2' })] } }));

    const [first, second] = api.requests.map((sent) => JSON.stringify(sent.body.system));
    expect(first).toBe(second);
    expect(api.requests[0]?.body.messages).not.toStrictEqual(api.requests[1]?.body.messages);
  });

  it('maps a valid reply to actions, keeping an evidence-of value and dropping the nulls', async () => {
    const fields = { 'record-type': 'task', kind: 'payment', title: 'Pay', 'closed-by': [{ 'evidence-of': 'm2' }] };
    const api = createStubApi([
      replyWith({
        actions: [
          {
            action: 'create',
            items: ['m1'],
            id: null,
            summary: null,
            fields: JSON.stringify(fields),
            body: 'Due Friday',
          },
          { action: 'update', items: ['m2'], id: TASK.id, summary: null, fields: '{"status":"done"}', body: null },
          { action: 'propose', items: ['m1'], id: null, summary: 'Ann is a supplier', fields: null, body: null },
        ],
      }),
    ]);

    const actions = await createClaudeJudge({ model: 'claude-opus-5-5', client: api.client }).judge(request());

    expect(actions).toStrictEqual([
      { action: 'create', items: ['m1'], fields, body: 'Due Friday' },
      { action: 'update', items: ['m2'], id: TASK.id, fields: { status: 'done' } },
      { action: 'propose', items: ['m1'], summary: 'Ann is a supplier' },
    ]);
  });

  it.each<[string, Record<string, unknown>, RegExp]>([
    ['a refusal', { stop_reason: 'refusal', stop_details: { type: 'refusal', category: 'cyber' } }, /declined.*cyber/],
    ['a reply cut at its token limit', { stop_reason: 'max_tokens' }, /limit of 16000 tokens/],
    ['a reply without text', { content: [] }, /does not contain any text/],
    ['text that is not JSON', { content: [{ type: 'text', text: 'Sure! {"actions"' }] }, /not JSON/],
    ['JSON that is not a list of actions', textReply('{"actions":[{"action":"delete"}]}'), /not a list of actions/],
    ['a create without fields', textReply(envelope({ action: 'create' })), /\/actions\/0: a create needs fields/],
    ['an update without an id', textReply(envelope({ action: 'update' })), /an update needs the id/],
    ['a proposal without a summary', textReply(envelope({ action: 'propose' })), /a proposal needs a summary/],
    ['fields that are not JSON', textReply(envelope({ action: 'create', fields: '{' })), /\/fields: is not JSON/],
    ['fields that are not an object', textReply(envelope({ action: 'create', fields: '[]' })), /not a JSON object/],
  ])('throws a JudgeOutputError for %s', async (_label, overrides, message) => {
    const api = createStubApi([{ ...replyWith({ actions: [] }), ...overrides }]);
    const judging = createClaudeJudge({ model: 'claude-opus-5-5', client: api.client }).judge(request());

    await expect(judging).rejects.toThrow(JudgeOutputError);
    await expect(judging).rejects.toThrow(message);
  });

  it('lets an API error through as the SDK error', async () => {
    const api = createStubApi([], 401);

    await expect(createClaudeJudge({ model: 'claude-opus-5-5', client: api.client }).judge(request())).rejects.toThrow(
      Anthropic.AuthenticationError,
    );
  });
});

// region | Helpers

/** A request that the stub API received. */
interface SentRequest {
  readonly url: string;
  readonly headers: Headers;
  readonly body: Record<string, unknown> & { readonly messages?: unknown; readonly system?: unknown };
}

/**
 * Returns an SDK client whose `fetch` records each request and answers with the next of `replies`, or answers every
 * request with an error of `status`.
 */
function createStubApi(replies: readonly unknown[], status = 200) {
  const requests: SentRequest[] = [];
  const queue = [...replies];
  const stub: typeof fetch = (input, init) => {
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    const url = input instanceof Request ? input.url : input.toString();
    requests.push({ url, headers: new Headers(init?.headers), body: isRecord(body) ? body : {} });
    const payload =
      status === 200
        ? queue.shift()
        : { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } };
    return Promise.resolve(Response.json(payload, { status, headers: { 'content-type': 'application/json' } }));
  };
  const client = new Anthropic({ apiKey: 'test', fetch: stub, maxRetries: 0 });
  return { client, requests };
}

/** Returns an envelope of one action with every key null except those given. */
function envelope(action: Record<string, unknown>): string {
  return JSON.stringify({ actions: [{ items: ['m1'], id: null, summary: null, fields: null, body: null, ...action }] });
}

/** Returns a finished Messages reply whose text is the given value as JSON. */
function replyWith(value: unknown) {
  return {
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    model: 'claude-opus-5-5',
    content: [{ type: 'text', text: JSON.stringify(value) }],
    stop_reason: 'end_turn',
    stop_details: null,
    stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 5 },
  };
}

/** Returns a judge request for the group, with the task as its context and the payment kind as writable. */
function request(overrides: Partial<JudgeRequest> = {}): JudgeRequest {
  return { group: GROUP, context: [TASK], kinds: [TASK_KIND], ...overrides };
}

/** Returns reply overrides whose only text block is `text`. */
function textReply(text: string) {
  return { content: [{ type: 'text', text }] };
}

// endregion | Helpers
