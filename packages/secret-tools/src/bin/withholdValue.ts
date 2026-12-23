/** Replaces every occurrence of a secret's value in a text with `(withheld)`, leaving the text alone without a value. */
export function withholdValue(text: string, value: string | undefined): string {
  return value === undefined || value === '' ? text : text.replaceAll(value, '(withheld)');
}
