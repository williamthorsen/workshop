import type { JsonPathSpec } from '../json-projection/extractJsonPaths.ts';

const NUL = '\u{0}';

/**
 * One file read by a compile, as recorded while the compile ran.
 *
 * `path` is absolute; `rdy compile` relativizes it against the manifest directory on the way out, as it
 * already does for a kit's `path` and `source`. Kept distinct from the manifest's own record so that
 * neither type means two different things about its own `path`.
 *
 * A `module` record's hash is over the file's contents. An `inline` record's is over the projection that was
 * substituted into the bundle, which is why it alone records the specifier that produced it.
 */
export type CompiledInput =
  { hash: string; kind: 'inline'; path: string; paths: JsonPathSpec } | { hash: string; kind: 'module'; path: string };

/**
 * Returns a recorded input's identity, which is its path and its kind together.
 *
 * A JSON file that a kit both imports and projects is two inputs, not one, because the two record different
 * content from it.
 */
export function identifyInput(kind: CompiledInput['kind'], filePath: string): string {
  return `${kind}${NUL}${filePath}`;
}
