/** Lowercases a name and removes its `-` and `_`, so that a unit's name matches its main export's. */
export function normalizeName(name: string): string {
  return name.toLowerCase().replaceAll(/[-_]/g, '');
}
