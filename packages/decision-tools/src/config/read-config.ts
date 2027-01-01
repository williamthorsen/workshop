import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { describeError } from '@williamthorsen/toolbelt.errors';
import { isRecord } from '@williamthorsen/toolbelt.objects';
import { parse } from 'yaml';

import { CATALOGUE, DEFAULT_MODEL } from '../catalogue/catalogue.ts';

/** The runner's settings on this machine, with every default applied. */
export interface RunnerConfig {
  readonly model: string;
  readonly port: number;
  readonly memoryCeilingGib: number;
  readonly cacheLimitGib: number;
  readonly maxStateChars: number;
}

/** The settings that apply when the config file does not set them. */
export const DEFAULT_CONFIG: RunnerConfig = {
  model: DEFAULT_MODEL,
  port: 8765,
  memoryCeilingGib: 24,
  cacheLimitGib: 2,
  maxStateChars: 12_000,
};

/** Returns the path of the config file, honouring `XDG_CONFIG_HOME`. */
export function resolveConfigPath(env: Readonly<Record<string, string | undefined>>, homeDir: string): string {
  const configHome = env['XDG_CONFIG_HOME'];
  const base = configHome !== undefined && path.isAbsolute(configHome) ? configHome : path.join(homeDir, '.config');
  return path.join(base, 'decision-tools', 'config.yaml');
}

/**
 * Reads the config file at `configPath`. A missing or empty file sets nothing; an unknown key, an unknown model, or
 * a value out of range is reported with the key that it concerns.
 */
export function readConfig(configPath: string): { ok: true; config: RunnerConfig } | { ok: false; message: string } {
  if (!existsSync(configPath)) return { ok: true, config: DEFAULT_CONFIG };

  function fail(problem: string): { ok: false; message: string } {
    return { ok: false, message: `${configPath}: ${problem}` };
  }

  let parsed: unknown;
  try {
    parsed = parse(readFileSync(configPath, 'utf8'));
  } catch (error) {
    return fail(`cannot be read as YAML (${describeError(error)})`);
  }

  const document = parsed ?? {};
  if (!isRecord(document)) return fail('must be a mapping');

  const unknownKey = Object.keys(document).find((key) => !KEYS.includes(key));
  if (unknownKey !== undefined) return fail(`unknown key "${unknownKey}"; the keys are ${KEYS.join(', ')}`);

  const model = document['model'] ?? DEFAULT_CONFIG.model;
  if (typeof model !== 'string' || !Object.hasOwn(CATALOGUE, model)) {
    return fail(`model must be one of ${Object.keys(CATALOGUE).join(', ')}`);
  }

  const port = document['port'] ?? DEFAULT_CONFIG.port;
  if (typeof port !== 'number' || !Number.isSafeInteger(port) || port < 1024 || port > 65_535) {
    return fail('port must be an integer from 1024 to 65535');
  }

  const sizes = readSizes(document);
  if (!sizes.ok) return fail(sizes.problem);

  return { ok: true, config: { model, port, ...sizes.sizes } };
}

// region | Helpers

const KEYS: readonly string[] = ['model', 'port', 'memory-ceiling-gib', 'cache-limit-gib', 'max-state-chars'];

/** Returns true for a finite number above zero. */
function isPositive(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

/** Reads the memory and state-length limits, applying their defaults. */
function readSizes(
  document: Record<PropertyKey, unknown>,
):
  | { ok: true; sizes: Pick<RunnerConfig, 'memoryCeilingGib' | 'cacheLimitGib' | 'maxStateChars'> }
  | { ok: false; problem: string } {
  const memoryCeilingGib = document['memory-ceiling-gib'] ?? DEFAULT_CONFIG.memoryCeilingGib;
  if (!isPositive(memoryCeilingGib)) return { ok: false, problem: 'memory-ceiling-gib must be a positive number' };
  const cacheLimitGib = document['cache-limit-gib'] ?? DEFAULT_CONFIG.cacheLimitGib;
  if (!isPositive(cacheLimitGib)) return { ok: false, problem: 'cache-limit-gib must be a positive number' };
  if (cacheLimitGib >= memoryCeilingGib) {
    return { ok: false, problem: 'cache-limit-gib must be below memory-ceiling-gib' };
  }
  const maxStateChars = document['max-state-chars'] ?? DEFAULT_CONFIG.maxStateChars;
  if (!isPositive(maxStateChars) || !Number.isSafeInteger(maxStateChars)) {
    return { ok: false, problem: 'max-state-chars must be a positive integer' };
  }
  return { ok: true, sizes: { memoryCeilingGib, cacheLimitGib, maxStateChars } };
}

// endregion | Helpers
