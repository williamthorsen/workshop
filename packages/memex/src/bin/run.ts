import { createCli, runCli, type Writer } from '@williamthorsen/toolbelt.cli/candidate';

import { checkStores } from './checkStores.ts';
import { fixStore } from './fixStore.ts';
import { getRecord } from './getRecord.ts';
import { initStore } from './initStore.ts';
import { listTasks } from './listTasks.ts';
import { newRecord, type NewRecordSource } from './newRecord.ts';
import { findRecords, listRecords, listReferrers } from './queryRecords.ts';
import { renderCheck, type RenderedOutput } from './renderCheck.ts';
import { renderFix } from './renderFix.ts';
import { renderGet } from './renderGet.ts';
import { renderInit } from './renderInit.ts';
import { renderNew } from './renderNew.ts';
import { renderRecords } from './renderRecords.ts';
import { renderTasks } from './renderTasks.ts';

const { defineCommand, defineGroup } = createCli<RunEffects>();

const CHECK_DESCRIPTION = `Validate the stores at the given directories against the memex format, together, so that a reference from one
to another resolves. Without a directory, check the store that contains the working directory: the nearest
directory, from there upward, that contains store.yaml.

Each finding prints on stdout as its file, relative to the working directory, its severity, its code, and its
message; a summary that names the checked stores prints on stderr. A warning, such as two records of one store
that share a slug, is printed but does not fail the run. A store's own checks, which are code that the store
supplies, do not run.`;

const CHECK_EPILOG = `Examples:
  memex store check
  memex store check ./records-store ./knowledge-store
  memex store check --staged          # in a pre-commit hook
  memex store check --tree HEAD~1
  memex store check --json | jq '.findings[] | select(.severity == "error")'`;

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

const INIT_DESCRIPTION = `Create a store in the given directory, by default the working directory, by writing its store.yaml, and
print the file's path, relative to the working directory. The directory must exist and must not contain store.yaml.

--title and --scope are required. The id defaults to the directory's name, the visibility to private, the
spec-version to the one that this package supports, and the record types to the five core types: entity, event,
document, assertion, and task. --types replaces them with a comma-separated list.

The manifest is validated as memex store check would validate it and written only when no finding is an error;
otherwise each finding prints on stderr and nothing is written. memex store init writes nothing else: It does not
run git init, create folders, or register the store with a tool that finds stores.`;

const INIT_EPILOG = `Examples:
  memex store init --title 'Family records' --scope "The family's parties, events, and documents."
  memex store init ./notes --id notes --title Notes --scope 'What I know.' --types assertion,document
  memex store init --title Shared --scope 'Shared records.' --visibility shared --json | jq .manifest`;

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

const FIX_DESCRIPTION = `Repair the references of the records at or under the given path, by default every record of the store that
contains the working directory. Each repair is written in place, and every other byte of the file stays as it was:

  - A frontmatter reference given as a bare slug is resolved to <slug>--<ulid>, as memex record create resolves it.
  - A reference or a body link whose slug differs from its target's filename, or that is a bare ULID of a record
    with a slug, is rewritten with the target's slug.
  - A body link without a label gets its target's title as one. An embed is left without one, and so is a link
    whose target's title contains a bracket or a line break, which is reported as label-not-written.

Each repair prints on stdout as its file, its field or line, and the value before and after; a summary prints on
stderr. A target in another store is left as it is, because only the store that contains the path is opened. A value
that cannot be rewritten in place, such as one reached through a YAML alias, is reported as edit-not-in-place. A
record is not written when the repair would add an error to it, or when its file changed after memex store fix read
it, which is reported as conflict. --dry-run reports the same repairs and writes nothing. The run fails when a bare
slug does not resolve to one record or a record is not written.`;

const FIX_EPILOG = `Examples:
  memex store fix
  memex store fix --dry-run
  memex store fix records/accounts/example-co
  memex store fix --json | jq '.repairs | length'`;

const TASK_LIST_DESCRIPTION = `List the open tasks of the store that contains the working directory: the tasks whose status is open,
whatever their progress, ordered by when they are due. A task is overdue once its due-at has passed: a timestamp at
that moment, and a date, a month, or a year once its whole span in UTC has passed, so 2026-03 is overdue from
2026-04-01. Tasks are ordered by the start of their due-at, then by its end, then by path; a task without a due-at,
or with one that cannot be read, comes last and is never overdue.

Each task prints on a line of its own: its due-at as stored, overdue or nothing, its file relative to the working
directory, and its title, separated by tabs. --json prints {"tasks": [...]}, each with its id, path, store id,
fields, and overdue. An empty result prints nothing, or {"tasks": []} under --json, and succeeds.`;

const TASK_LIST_EPILOG = `Examples:
  memex task list
  memex task list --json | jq -r '.tasks[] | select(.overdue) | .path'`;

const ROOT = defineGroup({
  summary: 'Create, check, read, write, and repair stores of linked records.',
  epilog: `Exit codes:
  0  No finding is an error, or help or version was printed
  1  A finding is an error, a record was not written, a record that a command names is not in the store, a store
     cannot be read, or memex hit an internal error
  2  Usage error, such as a directory that does not contain store.yaml, or one that already contains it for
     memex store init`,
  deprecatedNames: {
    check: ['store', 'check'],
    find: ['record', 'find'],
    fix: ['store', 'fix'],
    get: ['record', 'view'],
    init: ['store', 'init'],
    list: ['record', 'list'],
    new: ['record', 'create'],
    referrers: ['record', 'referrers'],
  },
  commands: {
    record: defineGroup({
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
    }),
    store: defineGroup({
      summary: 'Create, check, and repair a store',
      commands: {
        check: defineCommand({
          summary: 'Validate stores against the memex format',
          description: CHECK_DESCRIPTION,
          epilog: CHECK_EPILOG,
          flags: {
            json: { type: 'boolean', description: 'Print the findings and their counts as JSON' },
            staged: { type: 'boolean', description: 'Check the files in the git index rather than the working tree' },
            tree: {
              type: 'string',
              description: 'Check the files of this commit rather than the working tree',
              valueHint: 'rev',
            },
          },
          operands: [
            {
              name: 'path',
              description: "A store's directory (default: the store that contains the working directory)",
              optional: true,
              variadic: true,
            },
          ],
          run: async ({ context, flags, operands, stderr, stdout }) => {
            const result = await checkStores({
              paths: operands.path,
              cwd: context.cwd(),
              staged: flags.staged,
              tree: flags.tree,
            });
            return writeOutput(renderCheck(result, { json: flags.json }), { stderr, stdout });
          },
        }),
        fix: defineCommand({
          summary: "Repair records' references and links",
          description: FIX_DESCRIPTION,
          epilog: FIX_EPILOG,
          flags: {
            dryRun: { type: 'boolean', short: 'n', description: 'Report the repairs without writing them' },
            json: { type: 'boolean', description: 'Print the repairs and the findings as JSON' },
          },
          operands: [
            {
              name: 'path',
              description:
                'A record file or a folder of a store (default: the store that contains the working directory)',
              optional: true,
            },
          ],
          run: async ({ context, flags, operands, stderr, stdout }) => {
            const result = await fixStore({ cwd: context.cwd(), path: operands.path, dryRun: flags.dryRun });
            return writeOutput(renderFix(result, { json: flags.json }), { stderr, stdout });
          },
        }),
        init: defineCommand({
          summary: 'Create a store by writing its store.yaml',
          description: INIT_DESCRIPTION,
          epilog: INIT_EPILOG,
          flags: {
            id: { type: 'string', description: "The store's id (default: the directory's name)" },
            json: { type: 'boolean', description: 'Print the path and the manifest, or the findings, as JSON' },
            scope: { type: 'string', description: 'What belongs in the store, in one sentence (required)' },
            title: { type: 'string', description: "The store's human-readable name (required)" },
            types: {
              type: 'string',
              description: 'The record types, comma-separated (default: entity,event,document,assertion,task)',
              valueHint: 'list',
            },
            visibility: {
              type: 'string',
              description: 'private, shared, or public (default: private)',
              valueHint: 'visibility',
            },
          },
          operands: [
            {
              name: 'path',
              description: "The store's directory (default: the working directory)",
              optional: true,
            },
          ],
          run: ({ context, flags, operands, stderr, stdout }) => {
            const result = initStore({
              cwd: context.cwd(),
              path: operands.path,
              id: flags.id,
              title: flags.title,
              scope: flags.scope,
              visibility: flags.visibility,
              types: flags.types,
            });
            return writeOutput(renderInit(result, { json: flags.json }), { stderr, stdout });
          },
        }),
      },
    }),
    task: defineGroup({
      summary: 'Work with the tasks of a store',
      commands: {
        list: defineCommand({
          summary: 'List the open tasks by due date, marking the overdue ones',
          description: TASK_LIST_DESCRIPTION,
          epilog: TASK_LIST_EPILOG,
          flags: {
            json: { type: 'boolean', description: 'Print the tasks as JSON' },
          },
          run: async ({ context, flags, stderr, stdout }) => {
            const result = await listTasks({ cwd: context.cwd(), at: context.now() });
            return writeOutput(renderTasks(result, { json: flags.json }), { stderr, stdout });
          },
        }),
      },
    }),
  },
});

/**
 * Runs the `memex` command line, writing to the given writers and resolving to the exit code rather than exiting, so
 * that the whole surface is exercisable without a process. An empty argv prints the help. A usage error is reported
 * through the writers with exit 2; any other error propagates to the caller.
 */
export async function run(args: readonly string[], effects: RunEffects, streams: RunStreams): Promise<number> {
  return runCli(args.length === 0 ? ['--help'] : args, ROOT, {
    name: 'memex',
    context: effects,
    version: () => effects.resolveVersion(),
    stdout: streams.stdout,
    stderr: streams.stderr,
  });
}

/** The effects deferred to the entry point, which keeps the runner free of process I/O. */
export interface RunEffects {
  readonly cwd: () => string;
  /** Returns the current moment, against which `memex task list` decides which tasks are overdue. */
  readonly now: () => Date;
  /** Reads stdin to its end; called only for `memex record create --from -`. */
  readonly readStdin: () => Promise<string>;
  readonly resolveVersion: () => string;
}

/** The writers that receive the command's output. */
export interface RunStreams {
  readonly stderr: Writer;
  readonly stdout: Writer;
}

// region | Helpers

/** Returns the input that `--from` names: a file, stdin read to its end when given `-`, or none. */
async function readFromFlag(from: string | undefined, effects: RunEffects): Promise<NewRecordSource | undefined> {
  if (from === undefined) return undefined;
  if (from === '-') return { kind: 'stdin', text: await effects.readStdin() };
  return { kind: 'file', path: from };
}

/** Writes a command's rendered output to its streams and returns its exit code. */
function writeOutput(output: RenderedOutput, streams: RunStreams): number {
  if (output.stderr !== '') streams.stderr.write(output.stderr);
  if (output.stdout !== '') streams.stdout.write(output.stdout);
  return output.exitCode;
}

// endregion | Helpers
