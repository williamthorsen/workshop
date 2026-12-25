<!-- readme-type: cli -->

# @williamthorsen/secret-tools

A CLI that stores and reads secrets in the macOS keychain or a 1Password vault, passes them to a command without printing them, and stores a token that an issuer's web page creates without anyone reading it. A secret is named by a service and an optional account, so one service can hold a secret per account. In a 1Password vault, it also records where each secret's value is copied, copies the value there, reports which copies are behind the current value, and warns ahead of each expiry through a scheduled macOS notification.

<!-- section:release-notes --><!-- /section:release-notes -->

## Installation

```bash
pnpm add -g @williamthorsen/secret-tools
```

Node 24 or later and macOS are required. The keychain is the backend until a config selects [1Password](#1password-backend).

## Usage

Store a secret, then read it into a variable. At a terminal, `set` prompts twice and echoes nothing; piped, it reads stdin and drops one trailing newline:

```bash
thor-secret set atlassian-api-token --account me@example.com
pbpaste | thor-secret set atlassian-api-token

export ATLASSIAN_API_TOKEN=$(thor-secret get atlassian-api-token --account me@example.com)
```

`has` reports through its exit status whether a secret is stored, without reading it, and `delete` removes one. Each subcommand that acts on one secret takes `--account <name>` and `--keychain <path>`, which acts on a keychain other than the default search list.

`get`, `has`, and `delete` exit 1 when no secret is stored, which a script can tell apart from a backend that cannot be reached (3) or a usage error (2):

```bash
if token=$(thor-secret get atlassian-api-token); then
  curl --user "me@example.com:$token" https://example.atlassian.net/rest/api/3/myself
elif [ $? -eq 1 ]; then
  echo 'No token stored. Run `thor-secret set atlassian-api-token`.' >&2
fi
```

`run` sets secrets in a command's environment and runs it, so the values never reach a terminal, a log, or an agent's transcript. `--env` reads a stored secret, and `--env-from` takes the stdout of a command that makes a credential on the spot. When a secret cannot be resolved, `run` names the variable, never the value, and exits 125 without starting the command; otherwise it exits with the command's status:

```bash
thor-secret run \
  --env ATLASSIAN_API_TOKEN=atlassian-api-token:me@example.com \
  --env-from DATABASE_URL='./scripts/make-preview-db-url.sh' \
  -- pnpm test
```

`thor-secret --help` and each subcommand's `--help` list the flags and exit codes, and `thor-secret run --help` states the forms that `--env` and `--env-from` take.

## Capturing a token from a browser

Some issuers, such as Atlassian and GitHub, create a token only in their web UI and show it once. `capture` stores such a token without a person or an agent reading it. An agent, or a person, brings the issuer's form to its last step in a browser that runs with remote debugging, such as a `thor-chrome` profile. `capture` then clicks the element that creates the token, reads the token from the page, stores it, and reloads the page:

```bash
thor-secret capture atlassian-api-token --account me@example.com \
  --endpoint http://127.0.0.1:19400 --page https://id.atlassian.com/ \
  --click-selector '[data-testid="submitLabel"]' --value-selector '[data-testid="apiTokenField"]'
```

The output names the token only by a fingerprint. An agent that prepared the form does not read the page between the click and the line that `capture` prints. `capture` checks that the store can be reached before it clicks, and reloads the page only after the store succeeds, so a token that could not be stored stays on screen to copy by hand. `thor-secret capture --help` lists the options, including the metadata options that `set` takes, and the exit codes.

On the 1password backend, `--label <label>` records the label under which the new token was created, as the item's `token label`. Some issuers, such as Atlassian, identify a token by its label and refuse a duplicate, so a successor takes a new label. When the item already records a label, `capture --label` adds that old label to the item's `pending revocation`, for [`revoke`](#revoking-an-old-value) to revoke in the browser, and a capture without `--label` is refused before the click, so that the recorded label always belongs to the current value.

## Agent guidance

The package ships a `consult-secret-handling-conventions` agent skill, which directs an agent to find a stored secret before asking the developer for one, to pass it to a command through `run`, to rotate it through `rotate` and the browser route above, and to ask the developer before deleting a secret, revoking or issuing a value, adding a consumer, or widening a scope. A repository adopts it by declaring the package in its `.agents/codeassembly.yaml`, then running `codeassembly sync`:

```yaml
packages:
  use: ['@williamthorsen/secret-tools']
```

The [rulebook](./agents/guidance/rulebooks/secret-handling-conventions.md) states every rule and the notes on each issuer's page.

## 1Password backend

The 1Password backend keeps each secret as one API Credential item in a vault, which makes the secret available on every machine that has the service account's token. It runs the [1Password CLI](https://developer.1password.com/docs/cli/) (`op`) as a [service account](https://developer.1password.com/docs/service-accounts/), so it never raises the desktop app's prompt.

Set it up once per 1Password account, signed in to `op` as a person:

```bash
op vault create thor-secret
op service-account create thor-secret --vault thor-secret:read_items,write_items --raw | thor-secret auth set
```

1Password prints the token once, and the pipe stores it in the keychain without printing it. A service account's vault grants cannot be changed after it is created. On another machine, store the same token with `thor-secret auth set`, or set `OP_SERVICE_ACCOUNT_TOKEN`, which takes precedence over the keychain.

Then name the backend and the vault in `~/.config/thor-secret/config.yaml`:

```yaml
backend: 1password
1password:
  vault: thor-secret
```

`thor-secret auth status` reports which source supplies the token and whether the vault is reachable. With the config in place, `set`, `get`, `has`, `delete`, and `run` act on the vault with the same addresses and exit codes. `--backend keychain` or `--backend 1password` overrides the config for one command, and `--config <path>` reads another file.

### Metadata and expiry

On this backend, `set` also records what a secret is and when it expires, in the same item, so that the 1Password apps show it:

```bash
pbpaste | thor-secret set github-token --expires 2027-01-15 --issuer GitHub \
  --renewal-url https://github.com/settings/tokens --scope repo

thor-secret list --expiring 30
thor-secret list --json
```

`--expires` sets the item's own expiry field, `--username` sets its own username field, such as the ID of a key whose secret is the value, and `--issuer`, `--renewal-url`, `--scope`, and `--token-label` set fields of its Metadata section. `--token-label` records the label of a token stored before `capture --label` recorded one, so that a later `capture --label` queues it for revocation. Over an item that records a label, `set` requires `--token-label`, which is the recorded label when the value is unchanged; another label adds the recorded one to the item's `pending revocation`, as `capture --label` does, and a label that is pending leaves it, so that `revoke` never offers the current token. `set` keeps the metadata that it does not name, and changes metadata only together with a value; to change a field alone, edit it in the 1Password app. `list` prints each secret's expiry and the days left, soonest first, and `--expiring <days>` keeps the secrets that expire within that many days, including the expired ones. `list --json` prints the same entries with the issuer, the renewal URL, the scope, and the token label. On the keychain backend, the metadata options and `list` are usage errors.

### Consumers

A consumer is a place to which a secret's value, or its item's username, is copied. `consumer add` records one on the secret's item, and `list` shows each consumer under its secret with its last push and whether it is behind:

```bash
thor-secret consumer add npm-token github:williamthorsen/workshop/NPM_TOKEN
thor-secret consumer add database-url vercel:my-team/web-app/DATABASE_URL
thor-secret list
```

```text
SECRET        EXPIRES  DAYS LEFT
database-url  -        -
  vercel:my-team/web-app/DATABASE_URL       never  behind
npm-token     -        -
  github:williamthorsen/workshop/NPM_TOKEN  never  behind
```

A consumer is addressed in one of two forms:

- `github:<owner>/<repo>/<NAME>`: a repository's Actions secret. Environment and organization secrets are not consumers.
- `vercel:<team>/<project>/<NAME>`: a project's sensitive environment variable, in Production and Preview.

A consumer receives the item's credential, unless its address ends in `#username`, in which case it receives the item's username field. One item then feeds both parts of a key, such as an access key whose ID `set --username` stores beside its secret:

```bash
pbpaste | thor-secret set ses-key --username AKIAEXAMPLE
thor-secret consumer add ses-key vercel:my-team/web-app/SES_ACCESS_KEY_ID#username
thor-secret consumer add ses-key vercel:my-team/web-app/SES_SECRET_ACCESS_KEY
```

The suffix is part of the address, as `list` shows it and `consumer remove` takes it. A push to a `#username` consumer of an item without a username fails for that consumer alone.

`consumer add` refuses any other address, and any other suffix, as a usage error, and keeps a consumer that is already recorded. `consumer remove` takes the address as `list` shows it, so it also removes a consumer that was added or renamed in the 1Password app, and exits 1 when the secret does not have the consumer. Neither action prompts for confirmation. On the keychain backend, `consumer` is a usage error.

A consumer is behind when it was never pushed, or when the value last pushed to it differs from the current value of the field that it receives. `list` compares a fingerprint of the value rather than a time, so a value edited in the 1Password app makes its consumers behind. `list --json` reports each consumer's `address`, `pushedAt`, and `behind`. [`push`](#pushing-to-consumers) copies the value to the consumers and records each push.

### Pushing to consumers

`push` copies to every consumer that a secret's item records, one at a time, the field that [the consumer receives](#consumers), and records each successful push, so that `list` no longer shows that consumer as behind:

```bash
thor-secret push npm-token --dry-run
thor-secret push npm-token
```

```text
pushed github:williamthorsen/workshop/NPM_TOKEN
failed vercel:my-team/web-app/NPM_TOKEN: NPM_TOKEN in web-app has entries for [production] and [preview], which one write for Production and Preview cannot replace; remove them with vercel env rm NPM_TOKEN --environment production --project web-app --scope my-team and vercel env rm NPM_TOKEN --environment preview --project web-app --scope my-team, then run the command again
pushed 1 of 2 consumers of npm-token; 1 failed
```

A GitHub consumer is written with `gh secret set`, and a Vercel consumer with `vercel env add --sensitive --force` for Production and Preview. Before a Vercel write, `push` checks that the variable has at most one entry for those environments, since `--force` replaces only one entry and a value in another would survive; afterwards it lists the entries again to confirm the write. `gh` and `vercel` must be on `PATH` and logged in, and each receives the value on stdin, never in an argument. A Vercel push does not redeploy, so a running deployment keeps the old value until the project is next deployed, while `list` already shows the consumer as current; [`rotate`](#rotating-a-secret) redeploys after its pushes.

A consumer that fails does not stop the others, and its line names the reason without the value. `push` exits 1 when any consumer failed, and 3 when the pushes succeeded but could not be recorded on the item. `--dry-run` runs the reads and the Vercel check and writes nothing, and `--json` prints each consumer's outcome. `push` does not prompt for confirmation. On the keychain backend, `push` is a usage error.

### Rotating a secret

`rotate` replaces a token with a successor that its issuer's API creates, stores it with its expiry, pushes it to every consumer of the credential and the username to each [`#username` consumer](#consumers), and redeploys each Vercel project that consumes it. It leaves the old token valid, adds its ID to the comma-separated IDs that the item records as `pending revocation`, and names the [`revoke`](#revoking-an-old-value) command that revokes it. The secret's `issuer` metadata selects the route; [Vercel](#vercel-tokens) and [AWS SES](#ses-sending-keys) are the issuers with a route.

While a consumer is behind a value that its field holds, `rotate` resumes rather than rotates: It proves the stored value, pushes it to every consumer, current ones included, and redeploys, without creating a successor. A rotation that stopped once the successor was stored therefore finishes on its next run, and a consumer added since the last rotation receives the push that a rotation would give it. The next run rotates once every consumer has the stored value; a consumer that cannot receive it, such as a GitHub repository that no longer exists, keeps each run a resume until [`consumer remove`](#consumers) removes it. A resume reports the token that the item last recorded as pending revocation.

```text
resuming with the stored value of vercel-deploy-token; behind: vercel:my-team/web-app/VERCEL_TOKEN
pushed github:williamthorsen/workshop/VERCEL_TOKEN
pushed vercel:my-team/web-app/VERCEL_TOKEN
redeployed my-team/web-app, serving https://web-app-m4p7.vercel.app
token tok_8Qa1 is ready to revoke once nothing uses it; revoke it with thor-secret revoke vercel-deploy-token --confirm tok_8Qa1
```

A route may prove the successor, such as by sending with it, after `rotate` stores it and before any consumer receives it. A failed proof restores the item's previous value and metadata, then deletes the successor, so the item, the consumers, and the issuer are left as they were, as they are after a failed proof in a resume; when the restore itself fails, the successor is kept, since the item holds it, and the report names it. Vercel's route does not have a proof, and the AWS SES route has one.

```bash
thor-secret rotate vercel-deploy-token --with vercel-admin-token --dry-run
thor-secret rotate vercel-deploy-token --with vercel-admin-token
```

```text
created token tok_2bX9 with vercel-admin-token, expiring 2027-01-22
stored vercel-deploy-token
pushed github:williamthorsen/workshop/VERCEL_TOKEN
pushed vercel:my-team/web-app/VERCEL_TOKEN
redeployed my-team/web-app, serving https://web-app-k3j2.vercel.app
token tok_8Qa1 is ready to revoke once nothing uses it; revoke it with thor-secret revoke vercel-deploy-token --confirm tok_8Qa1
```

For an issuer without a route, `rotate` names the page that the item's `renewal url` records, at which to create the successor under a new label and store it with [`capture --label`](#capturing-a-token-from-a-browser). `--dry-run` runs every read and check, never the proof, and sends Vercel only reads; `--json` prints the result, with `resumed` for a run that resumed and `proof` as `proved`, `failed`, or `null` for a rotation that did not reach a proof. `thor-secret rotate --help` lists the exit codes.

#### Vercel tokens

Vercel creates a token only for a request authenticated by a token with the Full Account scope, so a team or project token is rotated with the stored Full Account token that `--with` names; the item records it as `rotated with`, and a later `rotate` uses it without the option. A Full Account token rotates itself. The successor takes the old token's name, scope, and lifetime, counted from the rotation; `rotate` finds the old token in the account's list by the prefix and suffix that Vercel shows of its value, and refuses rather than widen a scope that it cannot copy. A token that cannot be stored is deleted, so a failed rotation leaves the old value in force, and the report names the step at which it stopped; when 1Password fails after the store, rerunning `rotate` resumes with the stored token.

#### SES sending keys

An item whose `issuer` is `AWS SES` holds an IAM user's access key for sending mail through Amazon SES: its secret as the value and its ID as the username, which a [`#username` consumer](#consumers) receives. The route reaches AWS through `aws` (v2), which must be on `PATH` and logged in, under the settings that the item records as fields of a section labelled `Settings`, each field labelled by its name:

| Setting    | Value                                                                |
| ---------- | -------------------------------------------------------------------- |
| `profile`  | The `aws` profile with which every step runs                         |
| `region`   | The region of the SES identity                                       |
| `user`     | The IAM user that holds the key                                      |
| `from`     | The From address from which the key may send                         |
| `identity` | Optional: the SES identity of `from` (default: the domain of `from`) |

`thor-aws ses provision-sender` provisions the user and its policy, and [`issue`](#issuing-a-first-value) creates the item, with its first key and its settings. A rotation creates a key on the user and records the stored one as pending revocation, so the previous key keeps working until `revoke --confirm` deletes it. IAM allows a user two keys, so `rotate` refuses while the user holds a pending key, naming the `revoke` command that deletes it, and refuses a key that the item neither stores nor records as pending. `--with` does not apply, since the profile authenticates every step. The proof sends from `from` to SES's mailbox simulator, retried for up to a minute while the key propagates, and requires a send from another address on the identity to be refused.

### Issuing a first value

`issue` creates the item of a secret that is not stored: Its issuer's route creates the first value, and `issue` stores it with the issuer, the username, and each `--setting` in the item's `Settings` section, then proves it. A failed proof deletes the item and the value. Every value that the issuer already holds for the same user is recorded as pending revocation. `issue` pushes nothing; its closing lines name the commands that add the consumers, push the value through `rotate`, which resumes with it, and revoke each value that it replaces. [AWS SES](#ses-sending-keys) is the issuer whose route issues a first value.

For an SES sender whose app already sends with a key that the vault does not hold, the flow replaces that key:

```bash
thor-secret issue ses-key --issuer "AWS SES" --setting profile=admin --setting user=app-ses \
  --setting region=ca-central-1 --setting from=sign-in@example.com
thor-secret consumer add ses-key vercel:my-team/web-app/SES_SECRET_ACCESS_KEY
thor-secret consumer add ses-key vercel:my-team/web-app/SES_ACCESS_KEY_ID#username
thor-secret rotate ses-key
thor-secret revoke ses-key --confirm AKIAOLDKEY
```

`issue` refuses a secret that is already stored, an issuer whose route cannot issue a first value, and an SES user that does not exist or holds two keys, before it creates anything. `--dry-run` runs every read and check, and `--json` prints the result. `thor-secret issue --help` lists the settings and the exit codes.

### Revoking an old value

`revoke` lists the tokens that a secret's item records as `pending revocation`, with what the issuer reports of each, and changes nothing. With `--confirm <id>`, it revokes that one token at its issuer and removes it from the item. An agent passes `--confirm` only after the developer confirms the revocation.

```bash
thor-secret revoke vercel-deploy-token
thor-secret revoke vercel-deploy-token --confirm tok_8Qa1
```

```text
token tok_8Qa1  vercel-deploy-token  created 2026-11-23  expires 2026-12-23  last used 2026-12-20  revoked
revoked token tok_8Qa1; removed it from the tokens pending revocation on vercel-deploy-token
```

`--confirm` takes an ID that the item records as pending revocation, never a token's value. It refuses while a consumer is behind the current value, since that consumer may still use the old token, and refuses a token that matches the current value. Vercel's token is deleted through its API, authenticated as `rotate` authenticates the creation; a token that Vercel no longer lists is removed from the item without a request. An SES key is deleted through `aws` under the item's settings, and the listing shows each key's creation date and last use, which tells whether a deployment still sends with it; a key that IAM no longer lists is removed from the item without a request. `--json` prints the result, and `thor-secret revoke --help` lists the options and the exit codes.

For an issuer without a revocation API, such as Atlassian, each pending entry is the label that `capture --label` recorded, and the listing makes no request. `--confirm <label>` with `--endpoint` and the page's selectors revokes the token in a browser that runs with remote debugging, as `capture` uses one:

```bash
thor-secret revoke atlassian-api-token --confirm 'atlassian-api-token 2026-06-24' \
  --endpoint http://127.0.0.1:19400 --page https://id.atlassian.com/ \
  --revoke-selector '[data-testid="deleteApiToken-atlassian-api-token 2026-06-24"]' \
  --dialog-selector '[role="dialog"]' --confirm-selector '[data-testid="confirmation-modal-confirm-button"]'
```

`revoke` clicks the one control that `--revoke-selector` matches, and confirms only a dialog whose text contains the label, through the one element inside it that `--confirm-selector` matches. It then reloads the page, and removes the label from the item only when the control is gone. The page's text never reaches any output, and the same refusals apply as for Vercel: The label must be pending, and every consumer must be current. When the issuer no longer lists a token whose label is still pending, such as one that a run revoked before it could update the item, `--confirm <label> --already-revoked` removes the label without opening a page; an agent passes it only after the developer confirms that the token is gone.

### Expiry check

A scheduled check posts a macOS notification ahead of each secret's expiry, so that the warnings do not depend on each issuer's email:

```bash
thor-secret expiry-check install
thor-secret expiry-check run --dry-run
thor-secret expiry-check status
```

`install` places a launchd agent that runs `expiry-check run` daily at 09:00, and also at load: on install and at each login. launchd runs a time that the Mac slept through at the next wake. The agent runs the `thor-secret` on `PATH` when that program runs the installation that ran `install`, so an upgrade keeps it working; run `install` again after the Node that ran it is removed. Each Mac on which the check is installed posts its own notification.

`run` posts one notification that names each secret due a warning: on the days when its days left equal the lead time, 7, or 1, and on every day from its expiry on. A secret stored with fewer days left than the lead time is first named at the next of those days. The lead time is 14 days unless the config sets another:

```yaml
expiry-check:
  lead-days: 30
```

When the check fails, for example because 1Password rejects the service account's token, `run` posts a notification that names the failure, and the agent's log in `~/Library/Logs/thor-secret` holds the error. A check that cannot start cannot post anything, so `run` records each completed check on the Mac, and `list` and `status` warn when the agent is installed and the check has not completed for more than two days. `status` also reports whether each program that the agent runs still exists. `thor-secret expiry-check --help` describes each subcommand.

macOS attributes these notifications to Script Editor. If the first one does not appear, allow notifications for Script Editor in System Settings.

### How a secret is stored

The item's title is the address, `<service>` or `<service>:<account>`, so a service name cannot contain a colon on this backend. `set` on an existing item replaces its credential and keeps its other fields, sections, and tags. Two items with the same title are reported as a failure (exit 3) and not guessed between. A secret's value reaches `op` on stdin and never in an argument, and nothing about a secret is written to a file.

Each consumer is a text field of the item's Consumers section, labelled with its address. The field's value records the last successful push as `<time> sha256:<fingerprint>`, such as `2026-12-23T12:00:00Z sha256:0123456789abcdef`: the time in UTC at second precision, and the first 16 hex characters of the SHA-256 of the value pushed. An empty value means that the consumer was never pushed, and a value of any other form reads as never pushed. The fingerprint is stored only on the item, which already holds the value, and `list` never prints it.

### What a check against a real account found

Checked on 2026-12-23 with `op` 2.44.0 against a 1Password Families account:

- The service account read, created, edited, and deleted items in its vault, so the backend does not need a Business plan.
- A shell without a terminal did not get a biometric prompt, with the desktop app's CLI integration turned on.
- `op item get` prints a concealed field's value in its JSON whether or not `--reveal` is passed, so `list` discards each credential as it reads the item, and never prints or stores one.
- `op item edit` accepted a new Consumers section and its fields in the item's JSON, and kept every other field. `op` prints a field whose value is empty without a `value` key, which `list` reads as never pushed.
- `op service-account ratelimit` reported these [limits](https://developer.1password.com/docs/service-accounts/rate-limits/) for the account: 1,000 reads and 100 writes an hour for the token, and 1,000 requests a day for the whole account. Each read and each write counts as one request against the daily limit.

| Command                                              | Reads    | Writes | Requests against the daily limit |
| ---------------------------------------------------- | -------- | ------ | -------------------------------- |
| `has`, or any command on a secret that is not stored | 1        | 0      | 1                                |
| `get`                                                | 3        | 0      | 3                                |
| `run`, for each `--env`                              | 3        | 0      | 3                                |
| `set`, for a new secret                              | 2        | 1      | 3                                |
| `set`, for an existing secret                        | 6        | 1      | 7                                |
| `delete`                                             | 4        | 1      | 5                                |
| `consumer add` or `consumer remove`, when it edits   | 6        | 1      | 7                                |
| `consumer add` or `consumer remove`, otherwise       | 3        | 0      | 3                                |
| `push`, when it pushes to a consumer                 | 8        | 1      | 9                                |
| `push`, otherwise, or under `--dry-run`              | 3        | 0      | 3                                |
| `rotate`                                             | 17       | 2      | 19                               |
| `rotate --dry-run`                                   | 3        | 0      | 3                                |
| `revoke`                                             | 3        | 0      | 3                                |
| `revoke --confirm`                                   | 9        | 1      | 10                               |
| `auth status`, when the config names a vault         | 1        | 0      | 1                                |
| `expiry-check run`, for a vault of _n_ secrets       | 1 + 2_n_ | 0      | 1 + 2_n_                         |
| `list`, for a vault of _n_ secrets                   | 1 + 2_n_ | 0      | 1 + 2_n_                         |

The daily limit therefore allows about 330 reads of a secret across every machine and session that uses the account, and a `list` of a vault of 50 secrets uses 101 of the 1,000 requests. The expiry check costs as much as a `list` on each run, once a day and at each login, on every Mac on which it is installed. The metadata options do not add a request to `set`. Each `rotate` and `revoke` row adds 3 reads for a creating secret other than the one rotated or revoked. The `consumer`, `push`, `rotate`, and `revoke` rows are derived from the `op` commands that each command runs, counted as those of `set` on an existing secret and of `get` are, with a rotation counted as a `get`, a `set` on an existing secret, and a `push`, and a confirmed revocation as a `get` and a `consumer remove` that edits; they have not been measured. A command that meets an exhausted limit exits 3 with `op`'s message; the backend does not cache secrets.
