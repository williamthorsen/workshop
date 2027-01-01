import { describeError } from '@williamthorsen/toolbelt.errors';
import { isRecord } from '@williamthorsen/toolbelt.objects';

import { parseAnswers } from './parse-answers.ts';
import { toWireRequest } from './to-wire-request.ts';
import type { DecisionRequest, DecisionResult } from './types.ts';

/** How long `ask` waits for the server by default; three questions about a long state can take tens of seconds. */
export const DEFAULT_TIMEOUT_MS = 120_000;

/**
 * Creates a client of a decision-model server. `endpoint` is the full URL of the server's `/v1/systemone` route, such
 * as `http://127.0.0.1:8765/v1/systemone`, which `thor-decide status` prints.
 */
export function createDecisionClient(options: DecisionClientOptions): DecisionClient {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  return { ask: (request) => ask(options.endpoint, timeoutMs, request) };
}

/** The settings of a decision client. */
export interface DecisionClientOptions {
  readonly endpoint: string;
  readonly timeoutMs?: number;
}

/** A client that asks a decision-model server questions about a state. */
export interface DecisionClient {
  /**
   * Asks the request's questions and resolves to their answers, or to a failure: `unreachable` when the connection
   * fails or times out, `refused` when the server answers with an error status, and `malformed` when the body does
   * not contain an answer of the expected type for each question. It never rejects.
   */
  readonly ask: (request: DecisionRequest) => Promise<DecisionResult>;
}

// region | Helpers

/** Posts one request and classifies its outcome. */
async function ask(endpoint: string, timeoutMs: number, request: DecisionRequest): Promise<DecisionResult> {
  let response: Response;
  let text: string;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(toWireRequest(request)),
      signal: AbortSignal.timeout(timeoutMs),
    });
    text = await response.text();
  } catch (error) {
    return { ok: false, kind: 'unreachable', message: describeFetchError(error, endpoint, timeoutMs) };
  }

  const body = parseJson(text);
  if (!response.ok) {
    return { ok: false, kind: 'refused', message: readErrorMessage(body) ?? `HTTP ${response.status}` };
  }
  if (body === undefined) return { ok: false, kind: 'malformed', message: 'the body is not JSON' };

  const parsed = parseAnswers(body, request);
  return parsed.ok ? { ok: true, answers: parsed.answers } : { ok: false, kind: 'malformed', message: parsed.message };
}

/** Describes why a request did not reach the server or did not finish. */
function describeFetchError(error: unknown, endpoint: string, timeoutMs: number): string {
  if (error instanceof Error && error.name === 'TimeoutError') {
    return `${endpoint} did not answer within ${timeoutMs} ms`;
  }
  const cause = error instanceof Error && error.cause !== undefined ? error.cause : error;
  return `${endpoint} is unreachable: ${describeError(cause)}`;
}

/** Parses a body as JSON, returning `undefined` when it is not. */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Returns the `error.message` of a server's error body, when it has one. */
function readErrorMessage(body: unknown): string | undefined {
  if (!isRecord(body) || !isRecord(body['error'])) return undefined;
  return typeof body['error']['message'] === 'string' ? body['error']['message'] : undefined;
}

// endregion | Helpers
