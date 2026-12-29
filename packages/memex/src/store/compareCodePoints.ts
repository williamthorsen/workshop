/** Compares two strings by their UTF-16 code units, which orders paths the same way under every locale. */
export function compareCodePoints(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}
