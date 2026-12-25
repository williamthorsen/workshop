<!-- readme-type: cli -->

# @williamthorsen/aws-tools

A CLI that runs AWS account chores. Its one command, `thor-aws ses provision-sender`, provisions the IAM user and the SES send policy with which a Vercel app sends mail through Amazon SES.

<!-- section:release-notes --><!-- /section:release-notes -->

## Installation

```bash
pnpm add -g @williamthorsen/aws-tools
```

Node 24.16 or later is required, and the command runs `aws` (v2), logged in.

## Usage

Provision an app's sender:

```bash
thor-aws ses provision-sender --profile admin --user app-ses-sign-in --from sign-in@example.com \
  --region ca-central-1 --project app
```

The command creates the IAM user when it is missing and puts its policy when the policy is missing or differs, so a rerun on a provisioned user changes nothing. It does not touch access keys: Its last line is the `thor-secret issue` command that issues the user's first key into a 1Password item, which [secret-tools](https://github.com/williamthorsen/workshop/tree/main/packages/secret-tools#issuing-a-first-value) then pushes to the app and later rotates. Add `--dry-run` to read the current state and print the steps without changing anything, and `--json` to print the result, with the `issue` call as data, as JSON. `thor-aws ses provision-sender --help` describes every option and step.

### One project per user

Each IAM user serves one Vercel project, which the command records in the user's `vercel-project` tag, so the command refuses a user tagged for another project.

### Permission allow rule

The command creates an IAM user and puts its policy, so an agent's permission gate refuses it unless a rule allows it. Its fixed shape lets one narrow Claude Code rule cover it, without allowing `aws iam` in general:

```json
{ "permissions": { "allow": ["Bash(thor-aws ses provision-sender:*)"] } }
```

## Library

The package exports `createSesRoute`, the `AWS SES` issuer route through which [`thor-secret issue`](https://github.com/williamthorsen/workshop/tree/main/packages/secret-tools#issuing-a-first-value) creates an item's first SES sending key and [`thor-secret rotate` and `revoke`](https://github.com/williamthorsen/workshop/tree/main/packages/secret-tools#rotating-a-secret) rotate it. secret-tools registers it; its README describes the item and settings that the route reads.

```ts
import { createSesRoute } from '@williamthorsen/aws-tools';

const route = createSesRoute({ env: process.env });
```
