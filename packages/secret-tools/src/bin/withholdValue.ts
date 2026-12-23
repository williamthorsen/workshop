/** Replaces every occurrence of a secret's value in a text with `(withheld)`; without a value, returns the text. */
export function withholdValue(text: string, value: string | undefined): string {
  return value === undefined || value === '' ? text : text.replaceAll(value, '(withheld)');
}
