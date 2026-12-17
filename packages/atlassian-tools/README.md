<!-- readme-type: cli -->

# @williamthorsen/atlassian-tools

A CLI that reconciles a Jira Cloud project against a declarative spec, lists the project's work items, records the repos to which they belong, and manages the API token with which it authenticates.

<!-- section:release-notes --><!-- /section:release-notes -->

## Installation

```bash
pnpm add -g @williamthorsen/atlassian-tools
```

Node 24 or later is required. Storing the token in the keychain requires macOS.

## Usage

Store the API token once, then list a project's open work items, each with its parent, open blockers, and age:

```bash
export JIRA_EMAIL=me@example.com
thor-jira auth set
thor-jira issue list --site acme.atlassian.net --project PROJ
```

`auth set` stores the token in the macOS keychain under the service `toolbelt.atlassian.jira`, so a token stored through `tb-jira` is read without being stored again. A command also takes the token from `JIRA_API_TOKEN`, `--token-stdin`, or `--token-command`.

Reconcile a project's statuses, workflow transitions, and board features against the `jira-project-spec.json` found by ascending from the working directory. Preview the plan with `--dry-run`, then apply it:

```bash
thor-jira configure-project --dry-run
thor-jira configure-project
```

The run is idempotent, and it exits 5 when it wrote but the project still does not match the spec.

Record the repos in which a work item's work is done, and `issue list` shows them in its REPOS column:

```bash
thor-jira repo set PROJ-123 workshop toolbelt
thor-jira repo show PROJ-123
```

The record lives in a ledger on this machine, `~/.config/thor-jira/work-item-repos.json`, outside any repo; nothing is written to Jira. For a work item that the ledger lacks, `issue list` takes the repos from the custom field that the spec's `repoFieldId` names, which may hold repo names or repo URLs (https or SSH, with or without `.git`), each read as its last path segment, then from the worktrees of the registered repos (`thor-repo list`) whose branch encodes the work item's key, and records what it finds in the ledger; when the ledger cannot be written, it still prints the listing and says on stderr why the repos were not recorded. `repo show` prints the ledger alone. `repo set PROJ-123` without repos records the working directory's repo, under the name that `issue list` resolves for it, and `repo rename workshop-old workshop` merges two names recorded for one repo into one in every record.

`issue list --repo workshop` lists only the work items whose repos include `workshop`, and `--repo all` lists every work item; `issue list --help` states how `--repo` searches the ledger, the field, and the worktrees. Without `--repo`, `issue list` defaults to the working directory's repo, and says so on stderr: the name under which `thor-repo list` registers the clone, a linked worktree included, else the last path segment of its `origin` remote; outside a repo, or in an unregistered one without `origin`, it lists every work item.

`thor-jira --help` and each command's `--help` list the flags, the order in which each value is resolved, and the exit codes.
