import type { ConsumerCliResult, ConsumerProgram, RunConsumerCli } from '../runConsumerCli.ts';

/**
 * Creates an in-memory `gh` and `vercel` behind one `RunConsumerCli`. `gh secret set` stores its stdin as the
 * repository's secret, `vercel env ls --json` prints a project's entries in the shape that `vercel` prints them, and
 * `vercel env add` replaces the one entry for Production and Preview, advancing its `updatedAt`, as `--force` does.
 * It records every call, and it throws on a command that it does not know, which is a defect of the caller.
 */
export function createFakeConsumerClis({
  failures = {},
  missing = [],
  vercelEntries = {},
}: FakeConsumerClisOptions = {}): FakeConsumerClis {
  const calls: FakeConsumerCliCall[] = [];
  const githubSecrets = new Map<string, string>();
  const projects = new Map(
    Object.entries(vercelEntries).map(([key, entries]) => [key, entries.map((entry) => ({ ...entry }))]),
  );
  let clock = 1_000;

  /** Answers one call by the subcommand that its first two arguments name. */
  function answer(program: ConsumerProgram, args: readonly string[], stdin: string | undefined): ConsumerCliResult {
    if (missing.includes(program)) return { kind: 'missing' };
    const command = `${program} ${args.slice(0, 2).join(' ')}`;
    const forced = failures[command];
    if (forced !== undefined) return { kind: 'ran', status: forced.status, stderr: forced.stderr, stdout: '' };

    if (command === 'gh secret set') {
      githubSecrets.set(`${readFlag(args, '--repo')}/${args[2]}`, stdin ?? '');
      return succeed('');
    }

    const project = `${readFlag(args, '--scope')}/${readFlag(args, '--project')}`;
    const entries = projects.get(project) ?? [];
    if (command === 'vercel env ls') return succeed(JSON.stringify({ envs: entries }));
    if (command === 'vercel env add') {
      clock += 1;
      const key = args[2];
      const kept = entries.filter((entry) => !(entry.key === key && isProductionAndPreview(entry)));
      const existing = entries.find((entry) => entry.key === key && isProductionAndPreview(entry));
      projects.set(project, [
        ...kept,
        {
          createdAt: existing?.createdAt ?? clock,
          key: key ?? '',
          target: ['production', 'preview'],
          updatedAt: clock,
        },
      ]);
      return succeed('');
    }

    throw new Error(`The fake consumer CLIs do not know the command: ${program} ${args.join(' ')}`);
  }

  return {
    calls,
    githubSecrets,
    projects,
    runCli: (program, args, stdin) => {
      calls.push(stdin === undefined ? { args, program } : { args, program, stdin });

      return answer(program, args, stdin);
    },
  };
}

/** An entry of a Vercel variable, as `vercel env ls --json` prints it under `envs`. */
export interface FakeVercelEntry {
  readonly createdAt: number;
  readonly gitBranch?: string;
  readonly key: string;
  readonly target: readonly string[];
  readonly updatedAt: number;
}

/** The in-memory `gh` and `vercel`, with what they hold and recorded. */
export interface FakeConsumerClis {
  readonly calls: readonly FakeConsumerCliCall[];
  /** Each Actions secret's value, keyed as `<owner>/<repo>/<NAME>`. */
  readonly githubSecrets: ReadonlyMap<string, string>;
  /** Each project's entries, keyed as `<team>/<project>`. */
  readonly projects: ReadonlyMap<string, readonly FakeVercelEntry[]>;
  readonly runCli: RunConsumerCli;
}

/** One recorded call. */
export interface FakeConsumerCliCall {
  readonly args: readonly string[];
  readonly program: ConsumerProgram;
  readonly stdin?: string;
}

/** What a test sets up in the fakes. */
export interface FakeConsumerClisOptions {
  /** A forced exit per command, keyed as `gh secret set` or `vercel env add`. */
  readonly failures?: Readonly<Record<string, { readonly status: number; readonly stderr: string }>>;
  /** The programs that are not on `PATH`. */
  readonly missing?: readonly ConsumerProgram[];
  /** Each project's entries, keyed as `<team>/<project>`. */
  readonly vercelEntries?: Readonly<Record<string, readonly FakeVercelEntry[]>>;
}

// region | Helpers

/** Returns whether an entry is for Production and Preview alone, on every Git branch. */
function isProductionAndPreview({ gitBranch, target }: FakeVercelEntry): boolean {
  return gitBranch === undefined && target.length === 2 && target.includes('production') && target.includes('preview');
}

/** Returns the value of a flag, or an empty string when the call does not pass it. */
function readFlag(args: readonly string[], flag: string): string {
  const index = args.indexOf(flag);

  return index === -1 ? '' : (args[index + 1] ?? '');
}

/** Renders a run that exited 0 with its stdout. */
function succeed(stdout: string): ConsumerCliResult {
  return { kind: 'ran', status: 0, stderr: '', stdout };
}

// endregion | Helpers
