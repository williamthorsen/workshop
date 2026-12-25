<!-- readme-type: cli -->

# @williamthorsen/nodejs-tools

A CLI that inspects Node.js runtimes and toolchains and deletes `node_modules` directories: It finds asdf shims stranded by a nodejs version switch, checks the pnpm that runs against a project's `packageManager` pin, and deletes every `node_modules` directory under a path, optionally keeping the ones that a protect-list or recent activity names. The package also exports a function that resolves the node binary that asdf selects for a checkout.

<!-- section:release-notes --><!-- /section:release-notes -->

## Installation

```bash
pnpm add -g @williamthorsen/nodejs-tools
```

Node 24.8 or later is required.

`thor-node` replaces `tb-node` from `@williamthorsen/toolbelt.nodejs`.

## Usage

Check for stranded shims after switching nodejs versions under asdf. Each is printed with the commands that provide or remove it:

```bash
thor-node asdf-shims
```

Check that the pnpm that runs here matches the nearest `packageManager` pin. A mismatch is printed with the commands that install the pin through whatever provides pnpm now:

```bash
thor-node pnpm
```

Delete every `node_modules` under the current directory, and with `--with-lockfile` its lockfile too, without asking:

```bash
thor-node rm-modules
thor-node rm-modules --with-lockfile
```

Sweep a tree of projects, keeping the ones that a protect-list names and the ones active within the last 30 days. `--dry-run` reports what would be deleted:

```bash
thor-node rm-modules ~/repos --protect-list ~/.config/thor-node/protected-node-modules.txt --active-days 30 --dry-run
```

A `node_modules` that contains files tracked by git, such as a committed test fixture, is always kept. `thor-node rm-modules --help` describes the protect-list format.

Each check exits 1 when it finds something to fix and 3 when it does not apply, so a script can act on the status:

```bash
thor-node asdf-shims >/dev/null
if [ $? -eq 1 ]; then
  echo 'Stranded shims: run `thor-node asdf-shims` for the remedies.' >&2
fi
```

Each subcommand also prints its result as one JSON document under `--json`, with the same exit codes:

```bash
thor-node pnpm --json | jq --raw-output .outcome
```

`thor-node --help` and each subcommand's `--help` list the flags, the protect-list format, the exit codes, and the fields of the JSON document.

## Library

`resolveNodePath` returns the real path of the node binary that asdf selects for a checkout. A launchd agent can run that path directly, whereas an asdf shim needs an initialized shell:

```ts
import { resolveNodePath } from '@williamthorsen/nodejs-tools';

const programArguments = [resolveNodePath(checkoutDir), 'dist/server.js'];
```

When asdf is unavailable or does not name a node, the function returns the real path of the running node.
