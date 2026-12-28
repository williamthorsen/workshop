import path from 'node:path';

import type { Finding } from '../model/types.ts';
import { formatReference } from '../references/parseReference.ts';
import type { ReferenceOccurrence } from '../store/collectReferences.ts';
import type { ReferenceTarget } from '../store/StoreSchemas.ts';
import { setAtPointer } from './setAtPointer.ts';

/** A record that a bare slug may name: its path, its ULID, and its slug. */
export interface SlugCandidate {
  readonly file: string;
  readonly ulid: string;
  readonly slug: string;
}

/** Returns the records of the referring store that have the slug and the type and kind that a field requires. */
export type FindSlugCandidates = (slug: string, target: ReferenceTarget) => Promise<SlugCandidate[]>;

/**
 * Rewrites each bare slug among a record's frontmatter references as `<slug>--<ulid>`. It searches outward from the
 * referring record's folder and takes the match in the nearest folder that contains one anywhere beneath it. When
 * that folder contains several, or no folder contains any, it leaves the value and reports `unresolved-slug`.
 */
export async function rewriteBareSlugs(
  fields: Record<string, unknown>,
  occurrences: readonly ReferenceOccurrence[],
  referringFile: string,
  findCandidates: FindSlugCandidates,
): Promise<Finding[]> {
  const findings: Finding[] = [];
  for (const occurrence of occurrences) {
    if (occurrence.parsed?.form !== 'bare-slug' || occurrence.pointer === undefined) continue;
    const candidates = await findCandidates(occurrence.parsed.slug, occurrence.target);
    const choice = chooseNearest(candidates, path.posix.dirname(referringFile));
    if (choice.length === 1 && choice[0] !== undefined) {
      setAtPointer(fields, occurrence.pointer, formatReference(choice[0].ulid, choice[0].slug));
      continue;
    }
    const listing = choice.length === 0 ? 'No record matches.' : `Candidates: ${choice.map((c) => c.file).join(', ')}.`;
    findings.push({
      code: 'unresolved-slug',
      severity: 'error',
      path: referringFile,
      ...(occurrence.field !== undefined && { field: occurrence.field }),
      message: `The bare slug ${occurrence.parsed.slug} does not resolve to one record. ${listing}`,
    });
  }
  return findings;
}

// region | Helpers

function chooseNearest(candidates: readonly SlugCandidate[], startFolder: string): SlugCandidate[] {
  let folder = startFolder;
  for (;;) {
    const prefix = `${folder}/`;
    const matches = candidates.filter((candidate) => candidate.file.startsWith(prefix));
    if (matches.length > 0 || folder === 'records' || folder === '.' || folder === '') return matches;
    folder = path.posix.dirname(folder);
  }
}

// endregion | Helpers
