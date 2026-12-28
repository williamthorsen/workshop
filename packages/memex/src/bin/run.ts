import { createCli, runCli, type Writer } from '@williamthorsen/toolbelt.cli/candidate';

import { checkStores } from './checkStores.ts';
import { newRecord, type NewRecordSource } from './newRecord.ts';
import { renderCheck } from './renderCheck.ts';
import { renderNew } from './renderNew.ts';

const { defineCommand, defineGroup } = createCli<RunEffects>();

const CHECK_DESCRIPTION = `Validate the stores at the given directories against the memex format, together, so that a reference from one
to another resolves. Without a directory, check the store that contains the working directory: the nearest
directory, from there upward, that contains store.yaml.

Each finding prints on stdout as its file, relative to the working directory, its severity, its code, and its
message; a summary that names the checked stores prints on stderr. A warning, such as two records of one store
that share a slug, is printed but does not fail the run. A store's own checks, which are code that the store
supplies, do not run.`;

const CHECK_EPILOG = `Examples:
  memex check
  memex check ./records-store ./knowledge-store
  memex check --staged          # in a pre-commit hook
  memex check --tree HEAD~1
  memex check --json | jq '.findings[] | select(.severity == "error")'`;

const NEW_DESCRIPTION = `Create a record of the given type in the store that contains the working directory, and print the
new file's path, relative to the working directory. The id and created-at are minted unless the input supplies
them, and the filename's slug is derived from the title unless --slug names one.

--from reads the record's frontmatter and body from a Markdown file with frontmatter, or from stdin when given -.
--title and --kind override the same fields of that input. The record is validated as memex check would validate it
and written only when no finding is an error; otherwise each finding prints on stderr and nothing is written. A
warning, such as a reference to a record in another store, prints on stderr and does not fail the run.`;

const NEW_EPILOG = `Examples:
  memex new entity --kind person --title 'Jane Doe'
  memex new document --from draft.md --dir projects/alpha
  memex new assertion --from - <<'EOF'
  ---
  title: Water boils at 100 °C at sea level
  ---
  Measured at 101.325 kPa.
  EOF
  memex new assertion --title 'A fact' --json | jq -r .path`;

const ROOT = defineGroup({
  summary: 'Check and write stores of linked records.',
  epilog: `Exit codes:
  0  No finding is an error, or help or version was printed
  1  A finding is an error, a record was not written, a store cannot be read, or memex hit an internal error
  2  Usage error, such as a directory that does not contain store.yaml`,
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
        const output = renderCheck(result, { json: flags.json });
        if (output.stderr !== '') stderr.write(output.stderr);
        if (output.stdout !== '') stdout.write(output.stdout);
        return output.exitCode;
      },
    }),
    new: defineCommand({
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
        const output = renderNew(result, { json: flags.json });
        if (output.stderr !== '') stderr.write(output.stderr);
        if (output.stdout !== '') stdout.write(output.stdout);
        return output.exitCode;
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
  /** Reads stdin to its end; called only for `memex new --from -`. */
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

// endregion | Helpers
