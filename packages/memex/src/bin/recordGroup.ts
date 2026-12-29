import { createCli, type Group } from '@williamthorsen/toolbelt.cli/candidate';

import { getRecord } from './getRecord.ts';
import { newRecord, type NewRecordSource } from './newRecord.ts';
import { findRecords, listRecords, listReferrers } from './queryRecords.ts';
import { renderGet } from './renderGet.ts';
import { renderNew } from './renderNew.ts';
import { renderRecords } from './renderRecords.ts';
import type { RunEffects } from './run.ts';
import { writeOutput } from './writeOutput.ts';

const { defineCommand, defineGroup } = createCli<RunEffects>();

const NEW_DESCRIPTION = `Create a record of the given type in the store that contains the working directory, and print the
new file's path, relative to the working directory. The id and created-at are minted unless the input supplies
them, and the filename's slug is derived from the title unless --slug names one.

--from reads the record's frontmatter and body from a Markdown file with frontmatter, or from stdin when given -.
--title and --kind override the same fields of that input. The record is validated as memex store check would
validate it and written only when no finding is an error; otherwise each finding prints on stderr and nothing is
written. A warning, such as a reference to a record in another store, prints on stderr and does not fail the run.`;

const NEW_EPILOG = `Examples:
  memex record create entity --kind person --title 'Jane Doe'
  memex record create document --from draft.md --dir projects/alpha
  memex record create assertion --from - <<'EOF'
  ---
  title: Water boils at 100 °C at sea level
  ---
  Measured at 101.325 kPa.
  EOF
  memex record create assertion --title 'A fact' --json | jq -r .path`;

const GET_DESCRIPTION = `Print a record of the store that contains the working directory: its file exactly as stored. The record is
named by its ULID or by its filename stem, <slug>--<ulid>, as a reference names it; the slug of a stem is ignored.

--json prints the record as one JSON document: its id, its fields, its body, its path relative to the working
directory, the id of its store, and its version, a hash of the file's content. An id that the store does not contain
prints a message on stderr, and nothing on stdout, and fails the run.`;

const GET_EPILOG = `Examples:
  memex record view 01JF8Z6Q4M9W1T3Y5B7C2D0E8G
  memex record view jane-doe--01JF8Z6Q4M9W1T3Y5B7C2D0E8G
  memex record view 01JF8Z6Q4M9W1T3Y5B7C2D0E8G --json | jq .fields`;

const LISTING_OUTPUT = `Each record prints on a line of its own, ordered by path: its file, relative to the working directory, then a
tab, then its title. --json prints {"records": [...]}, each with its id, path, store id, and fields, without its
body, which memex record view prints. An empty result prints nothing and succeeds.`;

const LIST_DESCRIPTION = `List the records of the store that contains the working directory, narrowed by record type, by kind, and by
tag. A record matches when it has every tag that --tag names.

${LISTING_OUTPUT}`;

const LIST_EPILOG = `Examples:
  memex record list
  memex record list --record-type entity --kind person
  memex record list --tag tax --tag 2026
  memex record list --record-type event --json | jq -r '.records[].id'`;

const REFERRERS_DESCRIPTION = `List the records of the store that contains the working directory that reference the given one, in a
frontmatter field or in a body link. The record is named by its ULID or by its filename stem, <slug>--<ulid>. An id
that the store does not contain fails the run, so that a mistyped id does not read as a record without referrers.

${LISTING_OUTPUT}`;

const REFERRERS_EPILOG = `Examples:
  memex record referrers 01JF8Z6Q4M9W1T3Y5B7C2D0E8G
  memex record referrers jane-doe--01JF8Z6Q4M9W1T3Y5B7C2D0E8G --json`;

const FIND_DESCRIPTION = `Find records of the store that contains the working directory by a key that another system gives them: the
entities with an identifier, given --scheme and --value; the entities with a contact, given --contact and --value;
or the records with an external ref, given --system and --ref, and narrowed to the ref's kind by --ref-kind. Pass
exactly one lookup. A value matches exactly, so normalize it first, such as by lowercasing an email address.

${LISTING_OUTPUT}`;

const FIND_EPILOG = `Examples:
  memex record find --scheme email-domain --value example.com
  memex record find --contact email --value jane@example.com
  memex record find --system registry --ref AR-2026-004417
  memex record find --system gmail --ref 18c2f0a --ref-kind thread
  memex record find --system jira --ref MAC-42 --json`;

/** The `record` command group, which creates, reads, and finds the records of a store. */
export const recordGroup: Group<RunEffects> = defineGroup({
  summary: 'Create, read, and find the records of a store',
  commands: {
    create: defineCommand({
      summary: 'Create a record and print its path',
      description: NEW_DESCRIPTION,
      epilog: NEW_EPILOG,
      flags: {
        dir: { type: 'string', description: "The record's folder under records/", valueHint: 'path' },
        from: {
          type: 'string',
          description: 'Read the frontmatter and body from this file, or from stdin when given -',
          valueHint: 'file',
        },
        json: { type: 'boolean', description: 'Print the path and id, or the findings, as JSON' },
        kind: { type: 'string', description: "The record's kind, overriding the input's" },
        slug: { type: 'string', description: "The filename's slug (default: derived from the title)" },
        title: { type: 'string', description: "The record's title, overriding the input's" },
      },
      operands: [{ name: 'record-type', description: 'A record type that the store declares' }],
      run: async ({ context, flags, operands, stderr, stdout }) => {
        const result = await newRecord({
          recordType: operands['record-type'],
          cwd: context.cwd(),
          from: await readFromFlag(flags.from, context),
          title: flags.title,
          kind: flags.kind,
          dir: flags.dir,
          slug: flags.slug,
        });
        return writeOutput(renderNew(result, { json: flags.json }), { stderr, stdout });
      },
    }),
    find: defineCommand({
      summary: 'Find records by an identifier, a contact, or an external ref',
      description: FIND_DESCRIPTION,
      epilog: FIND_EPILOG,
      flags: {
        contact: { type: 'string', description: "The contact's kind, such as email, with --value" },
        json: { type: 'boolean', description: 'Print the records as JSON' },
        ref: { type: 'string', description: "The external ref's ref, with --system" },
        refKind: { type: 'string', description: "The external ref's kind, with --system and --ref" },
        scheme: { type: 'string', description: "The identifier's scheme, with --value" },
        system: { type: 'string', description: "The external ref's system, with --ref" },
        value: {
          type: 'string',
          description: "The identifier's or the contact's value, with --scheme or --contact",
        },
      },
      run: async ({ context, flags, stderr, stdout }) => {
        const { scheme, contact, value, system, ref, refKind } = flags;
        const result = await findRecords({ cwd: context.cwd(), scheme, contact, value, system, ref, refKind });
        return writeOutput(renderRecords('record find', result, { json: flags.json }), { stderr, stdout });
      },
    }),
    list: defineCommand({
      summary: 'List records',
      description: LIST_DESCRIPTION,
      epilog: LIST_EPILOG,
      flags: {
        json: { type: 'boolean', description: 'Print the records as JSON' },
        kind: { type: 'string', description: 'Only records of this kind' },
        recordType: { type: 'string', description: 'Only records of this type', valueHint: 'type' },
        tag: { type: 'string', description: 'Only records with this tag', multiple: true },
      },
      run: async ({ context, flags, stderr, stdout }) => {
        const query = {
          ...(flags.recordType !== undefined && { recordType: flags.recordType }),
          ...(flags.kind !== undefined && { kind: flags.kind }),
          ...(flags.tag.length > 0 && { tags: flags.tag }),
        };
        const result = await listRecords({ cwd: context.cwd(), query });
        return writeOutput(renderRecords('record list', result, { json: flags.json }), { stderr, stdout });
      },
    }),
    referrers: defineCommand({
      summary: 'List the records that reference a record',
      description: REFERRERS_DESCRIPTION,
      epilog: REFERRERS_EPILOG,
      flags: {
        json: { type: 'boolean', description: 'Print the records as JSON' },
      },
      operands: [{ name: 'id', description: "The record's ULID, or its filename stem <slug>--<ulid>" }],
      run: async ({ context, flags, operands, stderr, stdout }) => {
        const result = await listReferrers({ cwd: context.cwd(), id: operands.id });
        return writeOutput(renderRecords('record referrers', result, { json: flags.json }), { stderr, stdout });
      },
    }),
    view: defineCommand({
      summary: 'Print a record',
      description: GET_DESCRIPTION,
      epilog: GET_EPILOG,
      flags: {
        json: { type: 'boolean', description: 'Print the record as JSON' },
      },
      operands: [{ name: 'id', description: "The record's ULID, or its filename stem <slug>--<ulid>" }],
      run: async ({ context, flags, operands, stderr, stdout }) => {
        const result = await getRecord({ cwd: context.cwd(), id: operands.id });
        return writeOutput(renderGet(result, { json: flags.json }), { stderr, stdout });
      },
    }),
  },
});

// region | Helpers

/** Returns the input that `--from` names: a file, stdin read to its end when given `-`, or none. */
async function readFromFlag(from: string | undefined, effects: RunEffects): Promise<NewRecordSource | undefined> {
  if (from === undefined) return undefined;
  if (from === '-') return { kind: 'stdin', text: await effects.readStdin() };
  return { kind: 'file', path: from };
}

// endregion | Helpers
