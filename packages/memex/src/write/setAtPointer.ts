/** Sets the value at a JSON Pointer inside a plain-data object, which must already contain the pointer's parents. */
export function setAtPointer(root: Record<string, unknown>, pointer: string, value: unknown): void {
  const segments = pointer
    .split('/')
    .slice(1)
    .map((segment) => segment.replaceAll('~1', '/').replaceAll('~0', '~'));
  const last = segments.pop();
  if (last === undefined) throw new Error('Cannot set the root of a record.');
  let parent: unknown = root;
  for (const segment of segments) parent = readChild(parent, segment);
  if (Array.isArray(parent)) {
    parent[Number(last)] = value;
  } else if (typeof parent === 'object' && parent !== null) {
    Reflect.set(parent, last, value);
  } else {
    throw new Error(`The pointer ${pointer} does not name a value of the record.`);
  }
}

// region | Helpers

function readChild(parent: unknown, segment: string): unknown {
  if (Array.isArray(parent)) return parent[Number(segment)];
  if (typeof parent === 'object' && parent !== null) return Reflect.get(parent, segment);
  return undefined;
}

// endregion | Helpers
