import { isRepoName } from './assertRepoName.ts';
import { deriveRepoName } from './deriveRepoName.ts';

/**
 * Reads the repo names from a custom field's value: A string splits on whitespace and commas, a select option
 * yields its `value`, and an array yields what each of its elements yields. Each candidate reads as the name that
 * `deriveRepoName` derives from it, so a repo URL yields its last path segment and a bare name yields itself. A
 * candidate that does not derive a repo name, a repeated name, and a value of any other shape yield nothing.
 *
 * @internal
 */
export function readRepoFieldValue(value: unknown): string[] {
  const names = readNames(value).flatMap((candidate) => deriveRepoName(candidate) ?? []);

  return [...new Set(names.filter((name) => isRepoName(name)))];
}

// region | Helpers

/** Reads the candidate names from a value, without validating them. */
function readNames(value: unknown): string[] {
  if (typeof value === 'string') return value.split(/[\s,]+/);
  if (Array.isArray(value)) return value.flatMap((element: unknown) => readNames(element));
  if (typeof value === 'object' && value !== null && 'value' in value && typeof value.value === 'string') {
    return [value.value];
  }

  return [];
}

// endregion | Helpers
