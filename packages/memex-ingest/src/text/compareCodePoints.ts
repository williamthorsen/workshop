/** Orders strings by code point rather than by locale, so that an order is the same on every machine. */
export function compareCodePoints(a: string, b: string): number {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}
