/** Drops the newline that a shell adds to piped text, leaving text written without a terminator untouched. */
export function stripOneTrailingNewline(input: string): string {
  return input.replace(/\r?\n$/, '');
}
