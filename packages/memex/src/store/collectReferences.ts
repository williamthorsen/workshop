import type { RecordLink } from '../model/types.ts';
import { type BodyLink, parseBodyLinks } from '../references/parseBodyLinks.ts';
import { type ParsedReference, parseReference } from '../references/parseReference.ts';
import type { ReferenceTarget, StoreSchemas } from './StoreSchemas.ts';

/** A reference that a record states, in a frontmatter field that the schema annotates or in a body link. */
export interface ReferenceOccurrence {
  /** The top-level frontmatter field; absent for a body link. */
  readonly field?: string;
  /** The value as written. */
  readonly raw: string;
  /** The value's JSON Pointer in the frontmatter, as a schema validator reports it; absent for a body link. */
  readonly pointer?: string;
  /** The value read as a reference, or `undefined` when it is neither a stem nor a bare slug. */
  readonly parsed?: ParsedReference;
  readonly target: ReferenceTarget;
  /** The body link, for a reference in the body. */
  readonly link?: BodyLink;
}

/**
 * Returns the references that a record states, given its fields, its body, and its store's schemas. The body of a
 * record whose type or kind the store declares verbatim does not state any.
 */
export function collectReferences(
  fields: Readonly<Record<string, unknown>>,
  body: string,
  schemas: StoreSchemas,
): ReferenceOccurrence[] {
  const recordType = typeof fields['record-type'] === 'string' ? fields['record-type'] : undefined;
  const kind = typeof fields['kind'] === 'string' ? fields['kind'] : undefined;
  const occurrences: ReferenceOccurrence[] = [];
  for (const site of schemas.referenceSitesFor(recordType, kind)) {
    const field = site.path[0];
    if (field === undefined) continue;
    for (const { value: raw, pointer } of readStringsAt(fields, site.path)) {
      const parsed = parseReference(raw);
      occurrences.push({ field, raw, pointer, target: site.target, ...(parsed !== undefined && { parsed }) });
    }
  }
  if (schemas.isVerbatim(recordType, kind)) return occurrences;
  for (const link of parseBodyLinks(body)) {
    occurrences.push({
      raw: link.target,
      target: {},
      link,
      ...(link.reference !== undefined && { parsed: link.reference }),
    });
  }
  return occurrences;
}

/** Converts the occurrences that name a target by its ULID into the record's links. */
export function toRecordLinks(occurrences: readonly ReferenceOccurrence[]): RecordLink[] {
  const links: RecordLink[] = [];
  for (const occurrence of occurrences) {
    if (occurrence.parsed?.form !== 'stem') continue;
    const label = occurrence.link?.label;
    links.push({
      ...(occurrence.field !== undefined && { field: occurrence.field }),
      targetId: occurrence.parsed.ulid,
      ...(label !== undefined && { label }),
    });
  }
  return links;
}

// region | Helpers

function readStringsAt(root: unknown, path: readonly string[]): Array<{ value: string; pointer: string }> {
  let located: Array<{ value: unknown; pointer: string }> = [{ value: root, pointer: '' }];
  for (const segment of path) {
    located = located.flatMap(({ value, pointer }) => {
      if (segment === '*') {
        return Array.isArray(value)
          ? value.map((item: unknown, index) => ({ value: item, pointer: `${pointer}/${index}` }))
          : [];
      }
      if (typeof value !== 'object' || value === null || Array.isArray(value)) return [];
      const entries: Array<[string, unknown]> = Object.entries(value);
      const escaped = segment.replaceAll('~', '~0').replaceAll('/', '~1');
      return entries
        .filter(([key]) => key === segment)
        .map(([, item]) => ({ value: item, pointer: `${pointer}/${escaped}` }));
    });
  }
  return located.filter((item): item is { value: string; pointer: string } => typeof item.value === 'string');
}

// endregion | Helpers
