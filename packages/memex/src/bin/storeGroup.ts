import { createCli, type Group } from '@williamthorsen/toolbelt.cli/candidate';

import { checkStores } from './checkStores.ts';
import { fixStore } from './fixStore.ts';
import { initStore } from './initStore.ts';
import { renderCheck } from './renderCheck.ts';
import { renderFix } from './renderFix.ts';
import { renderInit } from './renderInit.ts';
import type { RunEffects } from './run.ts';
import { writeOutput } from './writeOutput.ts';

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

/** The `store` command group, which creates, checks, and repairs a store. */
export const storeGroup: Group<RunEffects> = defineGroup({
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
          description: 'A record file or a folder of a store (default: the store that contains the working directory)',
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
});
