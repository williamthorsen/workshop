import { describeError } from '@williamthorsen/toolbelt.errors';
import { isRecord } from '@williamthorsen/toolbelt.objects';

/** The fields of a run record that a review reads. */
export interface ReviewedRun {
  readonly createdAt: string;
  readonly dryRun: boolean;
  readonly failure: { readonly message: string; readonly seed: number; readonly style: string | null } | null;
  readonly images: readonly ReviewedImage[];
  readonly imageToolsVersion: string;
  readonly modelId: string;
  readonly subject: string | null;
}

/** The fields of one image record that a review reads. */
export interface ReviewedImage {
  /** The image's file name inside the run directory, never a path. */
  readonly file: string;
  readonly prompt: string;
  readonly seed: number;
  readonly style: string | null;
}

/**
 * The outcome of parsing a run record: the fields that a review reads, or every problem found, each naming its
 * field.
 */
export type RunRecordResult = { ok: true; record: ReviewedRun } | { ok: false; problems: readonly string[] };

/**
 * Parses the JSON `text` of a `run.json` and validates the fields that a review reads. Other fields are ignored, so
 * that a record written by a later release still parses.
 */
export function parseRunRecord(text: string): RunRecordResult {
  let document: unknown;
  try {
    document = JSON.parse(text);
  } catch (error) {
    return { ok: false, problems: [`not valid JSON: ${describeError(error)}`] };
  }
  if (!isRecord(document)) return { ok: false, problems: ['a run record must be a JSON object'] };

  const problems: string[] = [];
  const report: Report = (field, problem) => {
    problems.push(`${field}: ${problem}`);
  };

  const createdAt = readString(document['createdAt'], 'createdAt', report);
  const dryRun = readBoolean(document['dryRun'], 'dryRun', report);
  const failure = readFailure(document['failure'], report);
  const images = readImages(document['images'], report);
  const imageToolsVersion = readString(document['imageToolsVersion'], 'imageToolsVersion', report);
  const modelId = readString(document['modelId'], 'modelId', report);
  const subject = readNullableString(document['subject'], 'subject', report);

  if (
    problems.length > 0 ||
    createdAt === undefined ||
    dryRun === undefined ||
    failure === undefined ||
    images === undefined ||
    imageToolsVersion === undefined ||
    modelId === undefined ||
    subject === undefined
  ) {
    return { ok: false, problems };
  }
  return { ok: true, record: { createdAt, dryRun, failure, images, imageToolsVersion, modelId, subject } };
}

// region | Helpers

/** Records one problem with a field. */
type Report = (field: string, problem: string) => void;

/** Validates a boolean field. */
function readBoolean(value: unknown, field: string, report: Report): boolean | undefined {
  if (typeof value === 'boolean') return value;
  report(field, 'must be true or false');
  return undefined;
}

/** Validates the `failure` field, which is `null` for a run that did not fail. */
function readFailure(value: unknown, report: Report): ReviewedRun['failure'] | undefined {
  if (value === null) return null;
  if (!isRecord(value)) {
    report('failure', 'must be an object or null');
    return undefined;
  }
  const message = readString(value['message'], 'failure.message', report);
  const seed = readSeed(value['seed'], 'failure.seed', report);
  const style = readNullableString(value['style'], 'failure.style', report);
  if (message === undefined || seed === undefined || style === undefined) return undefined;
  return { message, seed, style };
}

/** Validates an image's `file`, which must name a file inside the run directory. */
function readFileName(value: unknown, field: string, report: Report): string | undefined {
  if (typeof value !== 'string' || value === '') {
    report(field, 'must be a non-empty file name');
    return undefined;
  }
  if (value.includes('/') || value.includes('\\') || value === '.' || value === '..') {
    report(field, `must name a file inside the run directory, not ${value}`);
    return undefined;
  }
  return value;
}

/** Validates the `images` list and each of its entries. */
function readImages(value: unknown, report: Report): readonly ReviewedImage[] | undefined {
  if (!Array.isArray(value)) {
    report('images', 'must be a list');
    return undefined;
  }
  const images: ReviewedImage[] = [];
  for (const [index, item] of value.entries()) {
    const field = `images[${index}]`;
    if (!isRecord(item)) {
      report(field, 'must be an object');
      continue;
    }
    const file = readFileName(item['file'], `${field}.file`, report);
    const prompt = readString(item['prompt'], `${field}.prompt`, report);
    const seed = readSeed(item['seed'], `${field}.seed`, report);
    const style = readNullableString(item['style'], `${field}.style`, report);
    if (file !== undefined && prompt !== undefined && seed !== undefined && style !== undefined) {
      images.push({ file, prompt, seed, style });
    }
  }
  return images;
}

/** Validates a field that is a string or `null`, refusing an absent key. */
function readNullableString(value: unknown, field: string, report: Report): string | null | undefined {
  if (value === null || typeof value === 'string') return value;
  report(field, 'must be a string or null');
  return undefined;
}

/** Validates a seed, a non-negative integer. */
function readSeed(value: unknown, field: string, report: Report): number | undefined {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return value;
  report(field, 'must be a non-negative integer');
  return undefined;
}

/** Validates a string field. */
function readString(value: unknown, field: string, report: Report): string | undefined {
  if (typeof value === 'string') return value;
  report(field, 'must be a string');
  return undefined;
}

// endregion | Helpers
