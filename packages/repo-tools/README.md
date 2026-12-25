<!-- readme-type: cli -->

# @williamthorsen/repo-tools

A CLI that lists, scans, registers, and moves the repositories indexed by a machine-local registry, `~/.config/repos.yaml` with an optional [local tier](#local-tier) merged over it, so that scripts and agents can target the repos on a machine as a set; that reports the GitHub repos that the registry lacks; and that compiles, searches, and reports on an index of their portable code and published packages.

<!-- section:release-notes --><!-- /section:release-notes -->

## Installation

```bash
pnpm add -g @williamthorsen/repo-tools
```

Node 24.8 or later is required.

## Usage

List the repos that deploy from a `live` worktree:

```bash
thor-repo list --tag live
```

`list` prints a table of the selected repos, with each path as written and `-` for a missing value, and prints nothing when it selects none:

```
NAME          PATH                      VISIBILITY  RUNNER  STACK      TAGS
codeassembly  ~/repos/oss/codeassembly  public      -       nmr,react  live
```

`list` narrows by tag (`--tag`), by stack (`--stack`), by GitHub visibility (`--visibility public|private`), and by CI runner label (`--runner`), and `--json` emits whole entries under a `repos` key with each path as written, for a script or an agent to read:

```bash
thor-repo list --stack nmr --json
```

`list` selects only the repos whose clone is present on this machine. `--clone absent` lists the registered repos that this machine has not cloned, and `--clone all` lists every entry:

```bash
thor-repo list --clone absent
```

`view` prints one entry, merged across the tiers, as a line per field that it declares, with `path` and `formerPaths` expanded, and `--json` prints its fields as written:

```bash
thor-repo view workshop
thor-repo view workshop --json
```

`scan` reports each repo whose declared stack differs from the one that its tracked files signal, as `+name` for a missing name and `-name` for a stale one, and whose `visibility` or `runner` differs from GitHub, as `visibility=<value>`, `runner=<label>`, or `-runner`. It reads GitHub through `gh`, for every entry with a `repo`, whether or not its clone is on this machine. An entry whose clone is absent, or whose tracked files git cannot list, keeps its stack, and one whose GitHub read fails keeps its visibility and runner; `scan` reports each case, with git's or GitHub's reason, on stderr. It also warns about a public repo whose `runner` is set, since a self-hosted runner must not run a fork's pull request. `--write` rewrites the changed entries:

```bash
thor-repo scan --write --file path/to/branch-worktree/repos.yaml
```

`unregistered` reports the GitHub repos that the registry lacks. It lists, through `gh`, every repo of each owner that an entry's `repo` names, and prints the `owner/name` of each unarchived one, forks included, that no entry's `repo` names and the registry's [`exempt`](#registry-format) map does not name, comparing regardless of case. It covers only the repos that `gh` can see, so a private repo of an owner whose repos `gh` cannot read is missing from the report. It reports on stderr each stale entry, one whose `repo` is not listed for its owner, as after a rename; each stale exemption, one whose repo is archived, is not listed for its owner, is registered, or belongs to an owner that no entry names; and each owner that `gh` cannot list, whose entries and exemptions it does not judge. It exits 0 when it finds nothing and 1 when it prints a repo or reports any of these problems. `--json` prints the result on stdout in place of the repos, and [`unregistered-result.ts`](https://github.com/williamthorsen/workshop/blob/main/packages/repo-tools/src/unregistered/unregistered-result.ts) defines its fields:

```bash
thor-repo unregistered --json --file path/to/repos.yaml
```

`add` prints the entry that registers a clone, deriving `name` from its `origin` remote, `stack` from its tracked files, and, for an origin on `github.com`, `repo` from the remote and `visibility` and `runner` from GitHub, which it omits when GitHub cannot be read. For an origin hosted elsewhere, `add` omits `repo`, `visibility`, and `runner` and does not query GitHub. `--write` appends the entry:

```bash
thor-repo add ~/repos/example --write
```

`--local` registers the clone in the [local tier](#local-tier) instead, creating its file when it is missing:

```bash
thor-repo add ~/repos/scratch --local --write
```

`move` moves a registered clone to a new path, with each linked worktree beside it, whose name keeps its suffix under the new name (`app.live` becomes `kit.live`), and repairs every worktree's link. For each moved worktree, including one inside the clone, it then runs `direnv allow` when the worktree has an `.envrc` at its root, and gives its Claude Code session directory, under `$CLAUDE_CONFIG_DIR/projects` or else `~/.claude/projects`, the name that matches the new path; when neither `CLAUDE_CONFIG_DIR` nor `HOME` is set, it skips the renames and warns. It removes a former parent directory that the move leaves empty, ignoring a `.DS_Store`. It warns about a failure in these follow-ups, or a session directory whose new name is taken, without changing the exit status. It sets the entry's `path` and appends the former path to `formerPaths`, then prints each remaining reference to the old paths in the tracked files of the registered clones on this machine. `--search <path>`, which repeats, adds the text files and the symlink targets under a directory to that report, and `--dry-run` reports the moves, the follow-ups, and the references without changing anything:

```bash
thor-repo move app ~/repos/tools/kit --dry-run --search ~/.config
```

Each line that `move` prints starts with a status, as for `apply-moves` below: `CHANGE` for a move, a follow-up, or the registry write, `INFO` for one planned under `--dry-run`, `BLOCK` for a refusal, `FAIL` for a failed move or registry write, and `WARN` for a problem. `--json` prints the run's result on stdout in place of the status lines, and still prints the `BLOCK`, `FAIL`, and `WARN` lines on stderr. The result contains the moves, `registry`, the registry write, `settlement`, the follow-ups, and `references` and `problems`, from the reference search, and [`move-result.ts`](https://github.com/williamthorsen/workshop/blob/main/packages/repo-tools/src/commands/move-result.ts) defines its fields:

```bash
thor-repo move app ~/repos/tools/kit --dry-run --json
```

`apply-moves` runs on each other machine that shares the registry. It moves each clone that it finds at one of its entry's `formerPaths` while the entry's `path` is absent, in the same way, follow-ups included, and does not write the registry. Each line that it prints starts with a status: `CHANGE` for a move or a follow-up, `INFO` for one planned under `--dry-run`, `BLOCK` for an entry that it skips, `FAIL` for a move that failed, `WARN` for a problem, and `PASS` when every registered clone on this machine is already at its registered path. A terminal shows the statuses as emoji; `THOR_REPO_OUTPUT_STYLE` set to `plain`, `rich`, or `auto` overrides that detection. It exits 1 when it skipped an entry or a move failed.

```bash
thor-repo apply-moves
```

`--json` prints the run's result on stdout in place of the status lines, and still prints the `BLOCK`, `FAIL`, and `WARN` lines on stderr. The result contains `entries`, the outcome of each entry with something to report, `settlement`, the follow-ups, `references` and `problems`, from the reference search, and `isDryRun`; [`apply-moves-result.ts`](https://github.com/williamthorsen/workshop/blob/main/packages/repo-tools/src/commands/apply-moves-result.ts) defines its fields:

```bash
thor-repo apply-moves --dry-run --json
```

`portable compile` compiles the index of the portable code and the published packages of the registered repos. It reads, through `gh`, the default branch of every entry with a `repo`, and records a candidate for each top-level entry of every `src/portable/` directory and a package for each workspace package that can be published. It reports each repo whose entries would change and writes the index only under `--write`. A repo whose head is the commit that the index records is not read again, and a repo that cannot be read keeps its entries and makes the command exit 1. [`index-schema.ts`](https://github.com/williamthorsen/workshop/blob/main/packages/repo-tools/src/portable-index/index-schema.ts) defines the index's records, and [`compile-result.ts`](https://github.com/williamthorsen/workshop/blob/main/packages/repo-tools/src/portable-index/compile-result.ts) the result that `--json` prints:

```bash
thor-repo portable compile portable-index.json --write
```

`portable search` finds the packages and portable code that already do what a query describes. It ranks the index's entries by the query words that their names, export names, descriptions, and export descriptions contain, and shows each result's runtime and where it is: `name@version` for a package, which is what to install, and `repository:path@commit` for a candidate, which is what to read. Each result names the query words that it matched, and a result that matches fewer than half of them is marked weak. `--runtime` keeps the entries of one runtime and the universal ones, `--kind` keeps packages or candidates, and `--limit` caps the results. [`search-result.ts`](https://github.com/williamthorsen/workshop/blob/main/packages/repo-tools/src/portable-index/search-result.ts) defines the result that `--json` prints:

```bash
thor-repo portable search convert an unknown thrown value to an Error --runtime node
```

`portable show` prints one record. When several entries share a name, it lists them by `repository:path`, which it also accepts as the name:

```bash
thor-repo portable show owner/app:src/portable/toError.ts
```

`portable report` lists, grouped by repository, the code that is worth extracting or fixing: candidates that share a value export name with a candidate of another package or repository, candidates that share one with a published package other than their own, value exports without a doc description, and candidates that import code outside `portable/`. `--duplicates`, `--missing-descriptions`, and `--outside-imports` each select their lists, and without any of them it prints all four. [`report-result.ts`](https://github.com/williamthorsen/workshop/blob/main/packages/repo-tools/src/portable-index/report-result.ts) defines the result that `--json` prints:

```bash
thor-repo portable report --duplicates
```

These three read the index that [Index location](#index-location) describes rather than the registry. Every other verb reads `~/.config/repos.yaml` unless `--file` names another registry, and merges the [local tier](#local-tier) over it. `thor-repo --help` and `thor-repo <verb> --help` print the full options and the stack names that `--stack` accepts.

## Registry format

```yaml
exempt:
  owner/old-client-app: An old client repo, kept for reference only.
repos:
  - name: example
    path: ~/repos/example
    formerPaths: [~/repos/old/example]
    repo: owner/example
    prefix: Ex
    visibility: private
    runner: imac2
    tags: [live]
    stack: [nmr, react]
```

- `exempt`: optional, asserted by hand, a map of GitHub `owner/name` paths to the reason that each repo stays out of the registry. `unregistered` leaves these repos out of its report, and reports an exemption that has gone stale. Each reason is a non-blank string, and no two keys are equal regardless of case.

Each entry of `repos` has these fields:

- `name`: the repo's name on its remote.
- `path`: the clone's location, written with a leading `~`; `view` expands it, and `list` and the `--json` output of both leave it as written.
- `formerPaths`: optional, the paths from which `move` moved the clone, oldest first. `apply-moves` reads them to find a clone that another machine has not moved yet.
- `repo`: the GitHub path, in the `owner/name` form that `gh --repo` takes; absent for a repo hosted elsewhere.
- `prefix`: optional, asserted by hand, a short identifier by which a tool shows the repo. It is non-empty and contains neither whitespace nor a period, and no two entries declare prefixes that are equal regardless of case; every verb refuses a registry that breaks either rule.
- `visibility`: `public` or `private`, the repo's visibility on GitHub, absent when the entry has no `repo`. `scan` writes it.
- `runner`: optional, the label that the repo's `CI_RUNS_ON` Actions variable selects: a bare label as written, or a JSON string decoded. `scan` writes it, removes it when the variable is unset, and keeps it, with a report, when the variable holds a list or an object.
- `tags`: optional, asserted by hand. `live` marks a repo that deploys from a `live` worktree.
- `stack`: optional, the built-in stack names that `scan` derives from the clone's tracked files. Edit it through `scan --write` rather than by hand.

## Local tier

A machine that shares the registry with others keeps its own entries, and its own values for shared entries, in `~/.config/repos.local.yaml`, or in the file that `--local-file` names. Every verb that reads the registry merges it over the base by `name`: a local entry with a new name is added after the base entries, and one with a base name replaces each key that it declares, lists included, leaving the others as the base writes them. Here `alpha` keeps its `repo` and `tags` from the base and takes its `path` from the local tier:

```yaml
# ~/.config/repos.yaml
repos:
  - name: alpha
    path: ~/repos/alpha
    repo: owner/alpha
    tags: [live]

# ~/.config/repos.local.yaml
repos:
  - name: alpha
    path: /Volumes/work/alpha
  - name: scratch
    path: ~/repos/scratch
```

The local tier can also declare `exempt`: Each local exemption is added, and one whose repo equals a base exemption's regardless of case replaces it.

Each local entry has a `name`, which matches at most one base entry. Both files are optional: a missing default file is empty, and a file that `--file` or `--local-file` names must exist, except the one that `add --write` writes to.

`scan --write` writes each field to the local tier when the local entry declares it, and to the tier that defines the entry otherwise, and it removes a field, such as an unset `runner` or an empty `stack`, from every tier that declares it. `move` writes `path` and `formerPaths` to the local tier when the local entry declares either of them, starting a local `formerPaths` from the merged list, and to the tier that defines the entry otherwise. `add --write` registers in the base, and in the local tier under `--local`.

## Library

The package exports the registry loader, which returns the merged entries with each path as written:

```ts
import { loadRegistry } from '@williamthorsen/repo-tools';

const names = loadRegistry().map((entry) => entry.name);
```

`loadRegistry` takes `file`, `localFile`, and `home` options in place of the defaults, and throws when a tier cannot be read. `localFile: false` reads no local tier. `loadRegistryContents` takes the same options and returns the entries together with the registry's exemptions.

The package also exports the comparison behind `unregistered`, so that a consumer that bundles its code can produce the result that `unregistered --json` prints without the CLI:

```ts
import { compareWithGitHub, createGhOwnerLister, loadRegistryContents } from '@williamthorsen/repo-tools';

const registry = loadRegistryContents({ file: 'path/to/repos.yaml', localFile: false });
const result = compareWithGitHub(registry, createGhOwnerLister(process.env));
console.log(result.unregistered);
```

`createGhOwnerLister` lists an owner's repos through `gh` under the environment that it receives. A consumer can pass any function of the `GitHubOwnerLister` type in its place. [`unregistered-result.ts`](https://github.com/williamthorsen/workshop/blob/main/packages/repo-tools/src/unregistered/unregistered-result.ts) defines the result's fields.

## Index location

`portable report`, `portable search`, and `portable show` read the index from `--index`, else from `THOR_REPO_PORTABLE_INDEX`, else from the `portableIndex` key of `~/.config/thor-repo/config.yaml`, or of the config file that `--config` names. Each takes a local path or a file on GitHub, written `owner/name:ref:path`; the config file also takes the GitHub form as a mapping:

```yaml
portableIndex:
  repo: owner/name
  ref: index
  path: portable-index.json
```

A file on GitHub is read through `gh` and cached under `$XDG_CACHE_HOME/thor-repo`, or `~/.cache/thor-repo`, and each run revalidates the cached copy by its ETag. When the fetch fails, the commands use the cached copy and warn. A relative local path resolves against the working directory, or, in the config file, against the file's directory; a relative path that contains colons takes a `./` prefix.

## The `live` guard

`--write` and `move` refuse a registry whose resolved file is in a checkout on a branch named `live`, because that checkout deploys verified code rather than work in progress. They also refuse a registry whose checkout's branch git cannot report. The guard checks each tier that the write changes, so a `scan --write` that changes nothing writes nothing and passes. When `~/.config/repos.yaml` is a link into a `live` worktree, pass `--file` naming the registry's copy in a branch worktree, and pass `--local-file` likewise for the local tier.
