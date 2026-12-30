import Anthropic from '@anthropic-ai/sdk';

import type { Judge } from '../model/types.ts';
import { ACTION_ENVELOPE_SCHEMA, parseActionEnvelope } from './action-envelope.ts';
import { buildJudgeSystemPrompt, buildJudgeUserMessage } from './judge-prompt.ts';
import { JudgeOutputError } from './JudgeOutputError.ts';

/** The options of `createClaudeJudge`. */
export interface ClaudeJudgeOptions {
  /** The model that judges each group, such as `claude-opus-5-5`. */
  readonly model: string;
  /** The API client; by default one that resolves its credential from the environment or an `ant` profile. */
  readonly client?: Anthropic;
}

/**
 * Creates a judge that makes one Claude call per group, constrained to a list of actions. Output that is not a valid
 * list of actions, or a reply that stopped on a refusal or at its token limit, throws a `JudgeOutputError`; an API
 * error, such as a missing credential, propagates as the SDK's error.
 */
export function createClaudeJudge(options: ClaudeJudgeOptions): Judge {
  const client = options.client ?? new Anthropic();
  return {
    judge: async ({ group, context, kinds }) => {
      const response = await client.beta.messages.create({
        model: options.model,
        max_tokens: MAX_TOKENS,
        betas: [FALLBACK_BETA],
        fallbacks: 'default',
        system: [{ type: 'text', text: buildJudgeSystemPrompt(kinds), cache_control: { type: 'ephemeral' } }],
        messages: [{ role: 'user', content: buildJudgeUserMessage(group, context) }],
        output_config: { effort: 'medium', format: { type: 'json_schema', schema: ACTION_ENVELOPE_SCHEMA } },
      });
      return parseActionEnvelope(readReplyText(response));
    },
  };
}

// region | Helpers

// Lets a refused request run again on a fallback model within the same call.
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

// One group's actions are short; this stays below the limit at which the SDK requires streaming.
const MAX_TOKENS = 16_000;

/** Returns the text of a finished reply, throwing a `JudgeOutputError` for a reply that did not finish. */
function readReplyText(response: Anthropic.Beta.BetaMessage): string {
  if (response.stop_reason === 'refusal') {
    const details = response.stop_details;
    const category = details?.type === 'refusal' ? details.category : undefined;
    throw new JudgeOutputError(`the model declined to judge the group${category ? ` (${category})` : ''}`);
  }
  if (response.stop_reason === 'max_tokens') {
    throw new JudgeOutputError(`the reply reached the limit of ${MAX_TOKENS} tokens before it ended`);
  }
  const text = response.content
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('');
  if (text === '') throw new JudgeOutputError('the reply does not contain any text');
  return text;
}

// endregion | Helpers
