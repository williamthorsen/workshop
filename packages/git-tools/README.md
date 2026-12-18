<!-- readme-type: cli -->

# @williamthorsen/git-tools

Two git CLIs: `thor-git`, which derives values from git branch names, such as a stable number per branch and the ID of the ticket that a branch encodes, and `git-repo-url`, which prints the browsable URL of a remote or of one of its commits or branches.

<!-- section:release-notes --><!-- /section:release-notes -->

## Installation

```bash
pnpm add -g @williamthorsen/git-tools
```

Node 24 or later is required.

## Usage

Derive a port for the checked-out branch, within a range. The number is the ticket that the branch encodes, rotated into the bounds, or a hash of the name when it encodes none:

```bash
thor-git branch-number --min 9000 --max 9999
```

Print the ticket that a branch encodes, as its ID or, with `--json`, as the whole ref. A branch that encodes no ticket exits 1:

```bash
thor-git ticket-ref MAC-42/feat/foo --json
# {"id":"MAC-42","key":"MAC","number":42}
```

Each subcommand reads the checked-out branch when no branch is given. `thor-git --help` lists the flags and exit codes.

Print the browsable URL of `origin`, or of another remote. Git runs `git-repo-url` as `git repo-url`, and the command converts SSH and scp-like URLs to `https` after applying `insteadOf` rewrites:

```bash
git repo-url
# https://github.com/williamthorsen/workshop
git repo-url --remote upstream
```

`--commit` prints the URL of a commit instead, from any reference that git resolves to one, such as a branch, a tag, a SHA, or `HEAD~2`. It supports remotes on `github.com` and `bitbucket.org`, and combines with `--remote`:

```bash
git repo-url --commit HEAD~2
# https://github.com/williamthorsen/workshop/commit/<full sha>
```

`--branch` prints the URL of a branch on the remote, which need not exist locally. It supports the same hosts, combines with `--remote`, and percent-encodes a character that a URL cannot hold as written, keeping each `/` of the name:

```bash
git repo-url --branch feature/foo
# https://github.com/williamthorsen/workshop/tree/feature/foo
```

A remote whose URL is a local path exits 1, and so do a remote on another host with `--commit` or `--branch`, and a reference that does not resolve to a commit with `--commit`. `git-repo-url --help` lists the exit codes.
