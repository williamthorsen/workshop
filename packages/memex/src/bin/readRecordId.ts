import { UsageError } from '@williamthorsen/toolbelt.cli/candidate';

import { parseReference } from '../references/parseReference.ts';

/**
 * Returns the ULID of a record operand, given as a ULID or as a stem, `<slug>--<ulid>`, whose slug it ignores. Throws
 * a `UsageError` for a bare slug or for text that is neither form.
 */
export function readRecordId(operand: string): string {
  const parsed = parseReference(operand);
  if (parsed?.form === 'stem') return parsed.ulid;
  throw new UsageError(`${operand} does not name a record; pass its ULID or its filename stem, <slug>--<ulid>`);
}
