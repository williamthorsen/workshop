<!-- readme-type: cli -->

# @williamthorsen/aws-tools

A CLI that runs AWS account chores. Its one command, `thor-aws ses provision-sender`, creates or rotates the access key with which a Vercel app sends mail through Amazon SES, and sets the key in the app's Vercel variables.

<!-- section:release-notes --><!-- /section:release-notes -->

## Installation

```bash
pnpm add -g @williamthorsen/aws-tools
```

Node 24.16 or later is required, and the command runs `aws` (v2) and `vercel`, each logged in.

## Usage

Rotate an app's key:

```bash
thor-aws ses provision-sender --profile admin --user app-ses-sign-in --from sign-in@example.com \
  --region ca-central-1 --project app --scope team
```

The same command provisions a new app: It creates the IAM user and its policy when they are missing. Add `--dry-run` to read the current state and print the steps without changing anything, and `--json` to print the result as JSON. `thor-aws ses provision-sender --help` describes every option and step.

The command writes `SES_ACCESS_KEY_ID` and `SES_SECRET_ACCESS_KEY` for Production and Preview, and deletes the previous key only after a production redeploy is ready and serves production. A project under an instant rollback keeps serving the rolled-back deployment, so the command keeps the previous key until a deployment is promoted with `vercel promote`. Each variable must have no Production or Preview entry, or exactly one for both, because one `vercel env add --force` replaces only one entry; the command refuses any other layout and names the `vercel env rm` commands that clear it. A preview deployment built before the rotation keeps the previous key, so it stops sending once that key is deleted; redeploy the preview to give it the new key.

### One project per user

Each IAM user serves one Vercel project, which the command records in the user's `vercel-project` tag. IAM allows two keys per user, and a rotation needs the second slot while the new key replaces the old one, so the command refuses a user tagged for another project or one that already has two keys.

### Permission allow rule

The command creates a credential, sends its secret to Vercel, and deletes another credential, so an agent's permission gate refuses it unless a rule allows it. Its fixed shape lets one narrow Claude Code rule cover it, without allowing `aws iam` or `vercel env` in general:

```json
{ "permissions": { "allow": ["Bash(thor-aws ses provision-sender:*)"] } }
```

## Library

The package exports `createSesRoute`, the `AWS SES` issuer route through which [`thor-secret issue`](https://github.com/williamthorsen/workshop/tree/main/packages/secret-tools#issuing-a-first-value) creates an item's first SES sending key and [`thor-secret rotate` and `revoke`](https://github.com/williamthorsen/workshop/tree/main/packages/secret-tools#rotating-a-secret) rotate it. secret-tools registers it; its README describes the item and settings that the route reads.

```ts
import { createSesRoute } from '@williamthorsen/aws-tools';

const route = createSesRoute({ env: process.env });
```
