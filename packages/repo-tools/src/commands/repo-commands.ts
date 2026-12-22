import fs from 'node:fs';

import { createCli, type Writer } from '@williamthorsen/toolbelt.cli/candidate';
import { describeError } from '@williamthorsen/toolbelt.errors';

import { allowDirenv, isDirenvInstalled } from '../direnv/direnv.ts';
import {
  listTrackedFiles,
  listWorktrees,
  readCloneRoot,
  readCurrentBranch,
  readOriginUrl,
  repairWorktrees,
} from '../git/git-clone.ts';
import { STACK_DETECTORS } from '../stacks/stack-detectors.ts';
import { PORTABLE_REPORT_COMMAND, PORTABLE_SEARCH_COMMAND, PORTABLE_SHOW_COMMAND } from './portable-commands.ts';
import { runAdd } from './runAdd.ts';
import { runApplyMoves } from './runApplyMoves.ts';
import { CLONE_STATES, runList } from './runList.ts';
import { runMove } from './runMove.ts';
import { runPortableCompile } from './runPortableCompile.ts';
import { runScan } from './runScan.ts';
import { runUnregistered } from './runUnregistered.ts';
import { runView } from './runView.ts';
import { buildVerbRun, type CloneAdapters, PROG, type RepoContext, type VerbRun } from './verb-run.ts';

export const GIT_ADAPTERS: CloneAdapters = {
  allowDirenv,
  isDirectory: (dir) => fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory() ?? false,
  isDirenvInstalled,
  listDirectory: (dir) => {
    try {
      return fs.readdirSync(dir);
    } catch (error) {
      return describeError(error);
    }
  },
  listTrackedFiles,
  listWorktrees,
  makeDirectory: (dir) => describeFsFailure(() => fs.mkdirSync(dir, { recursive: true })),
  pathExists: (target) => fs.lstatSync(target, { throwIfNoEntry: false }) !== undefined,
  readCurrentBranch,
  readDeviceId: (target) => fs.statSync(target, { throwIfNoEntry: false })?.dev,
  readFile: (file) => fs.readFileSync(file, 'utf8'),
  readOriginUrl,
  readCloneRoot,
  removeDirectory: (dir) => describeFsFailure(() => fs.rmdirSync(dir)),
  removeFile: (file) => describeFsFailure(() => fs.unlinkSync(file)),
  renamePath: (from, to) => describeFsFailure(() => fs.renameSync(from, to)),
  resolvePath: (target) => (fs.existsSync(target) ? fs.realpathSync(target) : target),
  repairWorktrees,
};

const { defineCommand, defineGroup } = createCli<RepoContext>();

const STACK_NAMES = Object.keys(STACK_DETECTORS);

const VISIBILITIES = ['public', 'private'] as const;

const FILE_FLAG = {
  type: 'string',
  description: 'Base registry to read (default: ~/.config/repos.yaml)',
  valueHint: 'path',
} as const;

const LOCAL_FILE_FLAG = {
  type: 'string',
  description: 'Machine-local registry merged over the base (default: ~/.config/repos.local.yaml)',
  valueHint: 'path',
} as const;

const WRITE_FLAG = {
  type: 'boolean',
  description: 'Write the change to the registry; without it, nothing is written',
} as const;

const add = defineCommand({
  summary: 'Print the entry that registers a clone, and append it under --write',
  description:
    'Prints the entry that registers the clone at <path>, deriving name from its origin remote, stack from its tracked files, and, for an origin on github.com, repo from the remote and visibility and runner from GitHub through gh. When GitHub cannot be read, the entry omits visibility and runner. For an origin hosted elsewhere, the entry omits repo, visibility, and runner, and GitHub is not queried.',
  operands: [{ name: 'path', description: 'A directory in the clone to register' }],
  flags: {
    file: FILE_FLAG,
    local: {
      type: 'boolean',
      description:
        'Register the clone in the local registry rather than the base, creating the file when it is missing',
    },
    localFile: LOCAL_FILE_FLAG,
    write: WRITE_FLAG,
  },
  run: ({ context, flags, operands, stderr, stdout }) =>
    runVerb(context, flags, stdout, stderr, (run) =>
      runAdd(run, operands.path, { isLocal: flags.local, isWrite: flags.write }),
    ),
});

const DRY_RUN_FLAG = {
  type: 'boolean',
  short: 'n',
  description: 'Report the moves, their follow-ups, and the remaining references, and change nothing',
} as const;

const SEARCH_FLAG = {
  type: 'string',
  multiple: true,
  description: 'Also report the references under this directory, in its text files and its symlink targets',
  valueHint: 'path',
} as const;

const applyMoves = defineCommand({
  summary: 'Move each clone that the registry records as moved to its new path',
  description:
    "Moves, with its worktrees, each clone that is at one of its entry's formerPaths while the entry's path is absent from this machine, as move does, follow-ups included, and does not write the registry. A former path counts only when it is a clone's root and, for an entry with a repo, its origin is that repo. Skips and reports an entry whose path and a former path both exist, whose former paths hold more than one clone, or whose path another entry also names. Then prints each remaining reference to the old paths, as move does. Run it on each machine after a move elsewhere. Each line starts with a status: CHANGE for a move or a follow-up, INFO for one planned under --dry-run, BLOCK for a skipped entry, FAIL for a failed move, WARN for a problem, and PASS when every registered clone on this machine is already at its registered path. --json prints the result as JSON on stdout in place of the status lines, and keeps the BLOCK, FAIL, and WARN lines on stderr. THOR_REPO_OUTPUT_STYLE sets the style of the statuses: plain words, rich emoji, or auto, which detects whether stdout is a terminal.",
  flags: {
    dryRun: DRY_RUN_FLAG,
    file: FILE_FLAG,
    localFile: LOCAL_FILE_FLAG,
    json: { type: 'boolean', description: 'Print the result as JSON on stdout' },
    search: SEARCH_FLAG,
  },
  run: ({ context, flags, stderr, stdout }) =>
    runVerb(context, flags, stdout, stderr, (run) =>
      runApplyMoves(run, { isDryRun: flags.dryRun, isJson: flags.json, searchPaths: flags.search }),
    ),
});

const list = defineCommand({
  summary: 'Print a table of the selected repos',
  description:
    'Prints a header row, then one row per selected repo, with its name, its path as written, its visibility, its runner, its stack, and its tags, and - for a missing value. Prints nothing when no repo is selected. --json prints whole entries instead, for a script or an agent to read.',
  examples: [
    { description: 'List the repos cloned on this machine', command: '{invocation}' },
    { description: 'List the repos that deploy from a live worktree', command: '{invocation} --tag live' },
    {
      description: 'Print the entries of the nmr repos as JSON',
      command: '{invocation} --stack nmr --json',
    },
  ],
  flags: {
    clone: {
      type: 'string',
      description: 'List the repos whose clone is present on this machine, absent from it, or all of them',
      valueHint: 'state',
      choices: CLONE_STATES,
      default: 'present',
    },
    file: FILE_FLAG,
    localFile: LOCAL_FILE_FLAG,
    json: {
      type: 'boolean',
      description: 'Emit whole entries under a "repos" key, with paths as written, instead of the table',
    },
    stack: {
      type: 'string',
      description: `List only the repos whose stack contains this name, one of: ${STACK_NAMES.join(', ')}`,
      valueHint: 'name',
      choices: STACK_NAMES,
    },
    runner: {
      type: 'string',
      description: 'List only the repos whose CI runs on the runner with this label',
      valueHint: 'label',
    },
    tag: {
      type: 'string',
      description: 'List only the repos whose tags contain this tag',
      valueHint: 'tag',
    },
    visibility: {
      type: 'string',
      description: 'List only the repos with this visibility on GitHub',
      valueHint: 'visibility',
      choices: VISIBILITIES,
    },
  },
  run: ({ context, flags, stderr, stdout }) =>
    runVerb(context, flags, stdout, stderr, (run) =>
      runList(run, {
        clone: flags.clone,
        isJson: flags.json,
        runner: flags.runner,
        stack: flags.stack,
        tag: flags.tag,
        visibility: flags.visibility,
      }),
    ),
});

const move = defineCommand({
  summary: 'Move a registered clone with its worktrees, and record the move in the registry',
  description:
    "Moves the clone of the entry named <name> to <path>, with each linked worktree beside it, whose name keeps its suffix under the new name (app.live becomes kit.live), repairs every worktree's link, sets the entry's path, and appends the former path to its formerPaths. A worktree elsewhere stays where it is and is repaired. Then, for each moved worktree, including one inside the clone, runs direnv allow when the worktree has an .envrc and direnv is installed, and renames its Claude Code session directory, under $CLAUDE_CONFIG_DIR/projects or else ~/.claude/projects, to the name of its new path, skipping the renames when neither CLAUDE_CONFIG_DIR nor HOME is set; and removes each former parent directory that the move leaves empty apart from a .DS_Store. Reports a failure of these follow-ups, or a session directory whose new name exists, as a warning without changing the exit status. Refuses, before moving anything, a destination that exists or is on another filesystem, a path that another entry names, and a registry that resolves into a live worktree. Then prints each remaining reference to the old paths in the tracked files of the registered clones on this machine, and under each --search path. Each line starts with a status: CHANGE for a move, a follow-up, or the registry write, INFO for one planned under --dry-run, BLOCK for a refusal, FAIL for a failed move or registry write, and WARN for a problem. --json prints the result as JSON on stdout in place of the status lines, and keeps the BLOCK, FAIL, and WARN lines on stderr. THOR_REPO_OUTPUT_STYLE sets the style of the statuses, as for apply-moves.",
  operands: [
    { name: 'name', description: 'The name of the registry entry to move' },
    { name: 'path', description: 'The new location of the clone' },
  ],
  flags: {
    dryRun: DRY_RUN_FLAG,
    file: FILE_FLAG,
    localFile: LOCAL_FILE_FLAG,
    json: { type: 'boolean', description: 'Print the result as JSON on stdout' },
    search: SEARCH_FLAG,
  },
  run: ({ context, flags, operands, stderr, stdout }) =>
    runVerb(context, flags, stdout, stderr, (run) =>
      runMove(run, operands.name, operands.path, {
        isDryRun: flags.dryRun,
        isJson: flags.json,
        searchPaths: flags.search,
      }),
    ),
});

const portableCompile = defineCommand({
  summary: 'Compile the index of the portable code and the published packages of the registered repos',
  description:
    'Reads, through gh, the default branch of every registry entry with a repo, as one GraphQL request for the heads and a tarball for each repo whose head differs from the commit that <index> records, and derives a candidate record for each top-level entry of every src/portable/ directory and a package record for each publishable workspace package. Reports each repo whose entries would change, as +added -removed ~changed, and writes <index> under --write, leaving it untouched when nothing changed. A repo that cannot be read keeps its entries and commit, and makes the command exit 1. Warns about an import of a development dependency or of an undeclared package. A missing <index> compiles every repo. --json prints the result as JSON on stdout in place of the status lines.',
  operands: [{ name: 'index', description: 'The index file to compare with and, under --write, to write' }],
  examples: [
    { description: 'Report what a compile would change', command: '{invocation} portable-index.json' },
    { description: 'Write the index', command: '{invocation} portable-index.json --write' },
  ],
  flags: {
    file: FILE_FLAG,
    localFile: LOCAL_FILE_FLAG,
    json: { type: 'boolean', description: 'Print the result as JSON on stdout' },
    write: { type: 'boolean', description: 'Write the index; without it, nothing is written' },
  },
  run: ({ context, flags, operands, stderr, stdout }) =>
    runVerb(context, flags, stdout, stderr, (run) =>
      runPortableCompile(run, operands.index, { isJson: flags.json, isWrite: flags.write }),
    ),
});

const portable = defineGroup({
  summary: 'Act on the index of portable code across the registered repos',
  commands: {
    compile: portableCompile,
    report: PORTABLE_REPORT_COMMAND,
    search: PORTABLE_SEARCH_COMMAND,
    show: PORTABLE_SHOW_COMMAND,
  },
  examples: [
    { description: 'Write the index', command: '{invocation} compile portable-index.json --write' },
    { description: 'Report duplicated code', command: '{invocation} report --duplicates' },
    { description: 'Search the index', command: '{invocation} search parse a duration' },
    { description: 'Print one record', command: '{invocation} show @williamthorsen/toolbelt.objects' },
  ],
});

const scan = defineCommand({
  summary:
    'Report each repo whose stack, visibility, or runner differs from its tracked files and GitHub, and rewrite it under --write',
  description:
    "Reports, per repo, the stack names that its tracked files signal and its entry lacks (+) and those that its entry declares and its files no longer signal (-), then visibility=<value> and runner=<label> for values that differ from GitHub, and -runner when the repo's CI_RUNS_ON variable is unset. An entry whose clone is absent, or whose tracked files git cannot list, keeps its stack, and one whose GitHub read fails keeps its visibility and runner. Warns about a public repo whose runner is set.",
  flags: { file: FILE_FLAG, localFile: LOCAL_FILE_FLAG, write: WRITE_FLAG },
  run: ({ context, flags, stderr, stdout }) =>
    runVerb(context, flags, stdout, stderr, (run) => runScan(run, flags.write)),
});

const unregistered = defineCommand({
  summary: "Print each GitHub repo of the registry's owners that no entry names and the registry does not exempt",
  description:
    "Lists, through gh, every repo of each owner that an entry's repo names, and prints the owner/name of each unarchived one, forks included, that no entry's repo names and the registry's exempt map does not name, comparing regardless of case. Reports on stderr each entry whose repo is not listed for its owner, as after a rename, and each exemption that is stale: one whose repo is archived, is not listed for its owner, is registered, or belongs to an owner that no entry names. Reports on stderr each owner that gh cannot list. Covers only the repos that gh can see. Exits 0 when it finds nothing, and 1 when it prints a repo, reports a stale entry or a stale exemption, or cannot list an owner. --json prints the result as JSON on stdout in place of the repos, and keeps the reports on stderr.",
  flags: {
    file: FILE_FLAG,
    localFile: LOCAL_FILE_FLAG,
    json: { type: 'boolean', description: 'Print the result as JSON on stdout' },
  },
  run: ({ context, flags, stderr, stdout }) =>
    runVerb(context, flags, stdout, stderr, (run) => runUnregistered(run, flags.json)),
});

const view = defineCommand({
  summary: 'Print the registry entry of one repo',
  description:
    "Prints the entry named <name>, merged across the base and the local registry, as one label: value line per field that it declares, with path and formerPaths expanded. --json prints the entry's fields as written, as one object of the shape that list --json prints under repos. Exits 1 when the registry does not contain an entry named <name>, or contains more than one.",
  operands: [{ name: 'name', description: 'The name of the registry entry to print' }],
  examples: [
    { description: 'Print an entry', command: '{invocation} workshop' },
    { description: 'Print an entry as JSON', command: '{invocation} workshop --json' },
  ],
  flags: {
    file: FILE_FLAG,
    localFile: LOCAL_FILE_FLAG,
    json: { type: 'boolean', description: "Print the entry's fields as written, as JSON" },
  },
  run: ({ context, flags, operands, stderr, stdout }) =>
    runVerb(context, flags, stdout, stderr, (run) => runView(run, operands.name, { isJson: flags.json })),
});

/** The `thor-repo` command tree. */
export const REPO_COMMANDS = defineGroup({
  summary:
    'List, view, scan, register, or move the repos on this machine, as recorded in ~/.config/repos.yaml and in ~/.config/repos.local.yaml merged over it, and report the GitHub repos that they lack',
  commands: { add, 'apply-moves': applyMoves, list, move, portable, scan, unregistered, view },
  epilog: `Stack names: ${STACK_NAMES.join(', ')}

The registry's optional exempt map names, by owner/name, each GitHub repo that stays out of the registry on purpose, with its reason, which unregistered leaves out of its report. A local exempt map is merged over the base's by repo, regardless of case.

scan and add read visibility and runner through gh. runner is the label that a repo's CI_RUNS_ON Actions variable selects: a bare label, or a JSON string.

The local registry, ~/.config/repos.local.yaml or the file that --local-file names, is merged over the base by name: a local entry with a new name is added, and one with a base name replaces each key that it declares. Both files are optional unless a flag names them. scan --write and move write each field to the local registry when the local entry declares it, and to the registry that defines the entry otherwise, and scan --write removes a field from every registry that declares it; add --write registers in the base, or in the local registry under --local.

--write and move refuse a registry whose resolved file is in a checkout on a branch named live, or one whose branch git cannot report, checking each file that the write changes. When ~/.config/repos.yaml links into a live worktree, pass --file naming the copy in a branch worktree, and --local-file likewise for the local registry.

Examples:
  ${PROG} list --tag live
  ${PROG} list --stack nmr --json
  ${PROG} list --clone absent
  ${PROG} list --visibility public --runner imac2
  ${PROG} view workshop
  ${PROG} view workshop --json
  ${PROG} scan --write --file path/to/branch-worktree/repos.yaml
  ${PROG} unregistered --json --file path/to/repos.yaml
  ${PROG} add ~/repos/example --write
  ${PROG} add ~/repos/example --local --write
  ${PROG} move example ~/repos/tools/example --dry-run --search ~/.config
  ${PROG} move example ~/repos/tools/example --json
  ${PROG} apply-moves
  ${PROG} apply-moves --dry-run --json
  ${PROG} portable compile portable-index.json --write
  ${PROG} portable report --duplicates
  ${PROG} portable search parse a duration --runtime node
  ${PROG} portable show @williamthorsen/toolbelt.objects`,
});

// region | Helpers

/** Runs a filesystem operation, returning the message of the error that it throws, or `undefined`. */
function describeFsFailure(operation: () => unknown): string | undefined {
  try {
    operation();
    return undefined;
  } catch (error) {
    return describeError(error);
  }
}

/** Builds a command's run and passes it to `verb`, or reports why it cannot be built and returns the failure status. */
function runVerb(
  context: RepoContext,
  files: { file: string | undefined; localFile: string | undefined },
  stdout: Writer,
  stderr: Writer,
  verb: (run: VerbRun) => number | Promise<number>,
): number | Promise<number> {
  const run = buildVerbRun(context, files, stdout, stderr);
  if (typeof run === 'string') {
    stderr.write(`${PROG}: ${run}\n`);
    return 1;
  }
  return verb(run);
}

// endregion | Helpers
