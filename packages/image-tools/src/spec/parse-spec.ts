import path from 'node:path';

import { describeError } from '@williamthorsen/toolbelt.errors';
import { isRecord } from '@williamthorsen/toolbelt.objects';
import { parse } from 'yaml';

import type { PromptSource } from '../jobs/build-jobs.ts';
import { parseSeed, parseSize, type Size } from '../jobs/parse-flag-values.ts';
import { MODEL_IDS } from '../models/models.ts';

/** A render recipe that a spec file declares, with its paths made absolute against the spec's directory. */
export interface RenderSpec {
  /** The exact image-tools release that the spec is written for. */
  readonly imageToolsVersion: string;
  /** The `--model` id, or `undefined` for the default model. */
  readonly modelId: string | undefined;
  readonly outputDir: string | undefined;
  readonly references: readonly string[] | undefined;
  readonly seeds: readonly number[] | undefined;
  readonly size: Size | undefined;
  readonly source: PromptSource;
}

/** The outcome of parsing a spec: the recipe, or every problem found in it, each naming its field. */
export type SpecResult = { ok: true; spec: RenderSpec } | { ok: false; problems: readonly string[] };

/** Parses and validates the YAML `text` of the spec at the absolute `specPath`. */
export function parseSpec(text: string, specPath: string): SpecResult {
  let document: unknown;
  try {
    document = parse(text);
  } catch (error) {
    return { ok: false, problems: [`${specPath}: ${describeError(error)}`] };
  }
  if (!isRecord(document)) {
    return { ok: false, problems: [`${specPath}: a spec must be a mapping of field names to values`] };
  }

  const problems: string[] = [];
  const report: Report = (field, problem) => {
    problems.push(`${specPath}: ${field}: ${problem}`);
  };
  const baseDir = path.dirname(specPath);

  for (const key of Object.keys(document)) {
    if (!KNOWN_KEYS.includes(key)) {
      report(key, `unknown field; a spec takes ${new Intl.ListFormat('en').format(KNOWN_KEYS)}`);
    }
  }

  const {
    image_tools_version: version,
    model,
    output_dir: outputDirValue,
    references: referenceValues,
    seeds: seedValues,
    size: sizeValue,
  } = document;
  const imageToolsVersion = readVersion(version, report);
  const modelId = readModelId(model, report);
  const source = readSource(document, report);
  const seeds = readList(seedValues, 'seeds', report, readSeed);
  const size = readSize(sizeValue, report);
  const references = readList(referenceValues, 'references', report, (item, field) =>
    readPath(item, field, baseDir, report),
  );
  const outputDir = outputDirValue === undefined ? undefined : readPath(outputDirValue, 'output_dir', baseDir, report);

  if (problems.length > 0 || imageToolsVersion === undefined || source === undefined) return { ok: false, problems };
  return { ok: true, spec: { imageToolsVersion, modelId, outputDir, references, seeds, size, source } };
}

// region | Helpers

/** The fields that a spec takes, in the order in which a problem lists them. */
const KNOWN_KEYS = [
  'image_tools_version',
  'model',
  'subject',
  'styles',
  'prompt',
  'negative_prompt',
  'seeds',
  'size',
  'references',
  'output_dir',
];

/** Records one problem with a field. */
type Report = (field: string, problem: string) => void;

/** Validates an optional list field whose items `readItem` validates, refusing an empty list. */
function readList<T>(
  value: unknown,
  field: string,
  report: Report,
  readItem: (item: unknown, field: string, report: Report) => T | undefined,
): readonly T[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) {
    report(field, 'must be a list');
    return undefined;
  }
  if (value.length === 0) {
    report(field, 'is an empty list; omit the field to take the default');
    return undefined;
  }
  const items: T[] = [];
  for (const [index, item] of value.entries()) {
    const read = readItem(item, `${field}[${index}]`, report);
    if (read !== undefined) items.push(read);
  }
  return items;
}

/** Validates the optional `model` field against the registry's ids. */
function readModelId(value: unknown, report: Report): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value === 'string' && MODEL_IDS.includes(value)) return value;
  report(
    'model',
    `accepts ${new Intl.ListFormat('en', { type: 'disjunction' }).format(MODEL_IDS)}, not ${typeof value === 'string' ? value : JSON.stringify(value)}`,
  );
  return undefined;
}

/** Validates a path field and resolves it against `baseDir`, the spec's directory. */
function readPath(value: unknown, field: string, baseDir: string, report: Report): string | undefined {
  if (typeof value === 'string' && value.trim() !== '') return path.resolve(baseDir, value);
  report(field, 'must be a non-empty path');
  return undefined;
}

/** Validates one seed, which YAML reads as a number. */
function readSeed(value: unknown, field: string, report: Report): number | undefined {
  try {
    if (typeof value !== 'number' && typeof value !== 'string')
      throw new TypeError(`a seed is an integer, not a ${typeof value}`);
    return parseSeed(String(value));
  } catch (error) {
    report(field, describeError(error));
    return undefined;
  }
}

/** Validates the optional `size` field, written as `WIDTHxHEIGHT`. */
function readSize(value: unknown, report: Report): Size | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') {
    report('size', 'must be a string written as WIDTHxHEIGHT, such as 1024x768');
    return undefined;
  }
  try {
    return parseSize(value);
  } catch (error) {
    report('size', describeError(error));
    return undefined;
  }
}

/** Validates the fields that name the prompt source: `subject` with `styles`, or `prompt` with `negative_prompt`. */
function readSource(document: Record<string, unknown>, report: Report): PromptSource | undefined {
  const { negative_prompt: negativePrompt, prompt, styles, subject } = document;
  if (subject !== undefined && prompt !== undefined) {
    report('subject', 'cannot be combined with prompt; give a subject with styles, or a literal prompt');
    return undefined;
  }

  if (prompt !== undefined) {
    if (styles !== undefined)
      report('styles', 'applies only with subject; a literal prompt is rendered without a style');
    const isPromptValid = readString(prompt, 'prompt', report);
    const isNegativeValid = negativePrompt === undefined || readString(negativePrompt, 'negative_prompt', report);
    if (!isPromptValid || !isNegativeValid || typeof prompt !== 'string') return undefined;
    return { kind: 'prompt', negativePrompt: typeof negativePrompt === 'string' ? negativePrompt : undefined, prompt };
  }

  if (subject === undefined) {
    report('subject', 'is required unless the spec gives a literal prompt');
    return undefined;
  }
  if (negativePrompt !== undefined) {
    report('negative_prompt', 'applies only with prompt; with subject, each style supplies its own');
  }
  const isSubjectValid = readString(subject, 'subject', report);
  let styleNames: readonly string[] | undefined;
  if (styles === undefined) report('styles', 'is required with subject; name one or more styles, or all');
  else styleNames = readList(styles, 'styles', report, readStyleName);
  if (!isSubjectValid || styleNames === undefined || typeof subject !== 'string') return undefined;
  return { kind: 'subject', styleNames, subject };
}

/** Reports whether a text field is a string, recording a problem when it is not. */
function readString(value: unknown, field: string, report: Report): boolean {
  if (typeof value === 'string') return true;
  report(field, 'must be a string');
  return false;
}

/** Validates one item of `styles`, whose name `buildJobs` checks against the catalogue. */
function readStyleName(value: unknown, field: string, report: Report): string | undefined {
  if (typeof value === 'string') return value;
  report(field, 'must be a style name');
  return undefined;
}

/** Validates the required `image_tools_version` field. */
function readVersion(value: unknown, report: Report): string | undefined {
  if (value === undefined) {
    report('image_tools_version', 'is required; name the image-tools version that the spec is written for');
    return undefined;
  }
  if (typeof value === 'string' && value.trim() !== '') return value.trim();
  report(
    'image_tools_version',
    'must be a version string, such as "0.3.0"; quote a version that YAML reads as a number',
  );
  return undefined;
}

// endregion | Helpers
