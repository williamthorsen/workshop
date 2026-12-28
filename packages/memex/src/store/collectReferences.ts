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
  /** The value read as a reference, or `undefined` when it is neither a stem nor a bare slug. */
  readonly parsed?: ParsedReference;
  readonly target: ReferenceTarget;
  /** The body link, for a reference in the body. */
  readonly link?: BodyLink;
}

/** Returns the references that a record states, given its fields, its body, and its store's schemas. */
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
    for (const raw of readStringsAt(fields, site.path)) {
      const parsed = parseReference(raw);
      occurrences.push({ field, raw, target: site.target, ...(parsed !== undefined && { parsed }) });
    }
  }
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

function readStringsAt(root: unknown, path: readonly string[]): string[] {
  let values: unknown[] = [root];
  for (const segment of path) {
    values = values.flatMap((value): unknown[] => {
      if (segment === '*') return Array.isArray(value) ? value : [];
      if (typeof value !== 'object' || value === null || Array.isArray(value)) return [];
      const entry = Object.entries(value).find(([key]) => key === segment);
      return entry === undefined ? [] : [entry[1]];
    });
  }
  return values.filter((value) => typeof value === 'string');
}

// endregion | Helpers
