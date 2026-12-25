---
slug: secret-handling-conventions
description: 'How an agent obtains, uses, rotates, and revokes a secret through thor-secret without the value reaching its transcript, and which of those actions need the developer first. Consult before asking the developer for a token or another credential, before running a command that needs a secret, and before rotating, revoking, or issuing one.'
delivery: skill
---

# Handling secrets

A secret's value never reaches a terminal, a log, or an agent's transcript. Every rule below serves that invariant or spares the developer a step that `thor-secret` can take. The [`@williamthorsen/secret-tools` README](https://www.npmjs.com/package/@williamthorsen/secret-tools) and each command's `--help` state the flags and exit codes; this rulebook names the command and when to reach for it.

## Requirements

`thor-secret`, from `@williamthorsen/secret-tools`, on the `PATH`. Metadata, consumers, `list`, `push`, `rotate`, `revoke`, and `issue` require its 1Password backend; `thor-secret auth status` reports whether that backend is configured and reachable. The browser route also requires `thor-chrome`, from `@williamthorsen/chrome-tools`.

## Before asking the developer

- **Prefer federated access to a stored secret.** When the consumer supports it, such as OIDC from GitHub Actions to a cloud provider or npm's trusted publishing, propose that rather than a token: A federated credential does not expire and is not stored anywhere.
- **Look before asking.** Run `thor-secret list`, or `thor-secret has <service>` on the keychain backend, and use a stored secret when one fits. Ask the developer only for a secret that is not stored, and then ask them to store it with `thor-secret set`, never to paste it into the conversation.
- **Never route a credential through the developer for a check that CI can run.** When CI already holds the secret, push the branch and read the check's result rather than asking for the secret to run the check locally.

## Using a secret

Pass a secret to a command through `thor-secret run --env <VAR>=<service>[:<account>]`, so that the command receives it in its environment. Never run `thor-secret get` where its output reaches a terminal or a transcript, never echo a variable that holds a secret, and never read a file, a page, or a command's output that shows one.

## Rotating a secret

Run `thor-secret rotate <secret>`. For an issuer with a route, `rotate` creates the successor, stores it, pushes it to every consumer, redeploys each Vercel project that consumes it, and names the `revoke` command for the old value. A run that stopped partway resumes on its next run.

For an issuer without a route, `rotate` names the page that the item's `renewal url` records. Create the successor in a browser, through one named `thor-chrome` profile, `secret-rotation`, that serves every rotation:

1. Launch the profile with `thor-chrome launch --profile secret-rotation --headless`. On its first use, create it with `--create` and without `--headless`, and ask the developer to sign in to the issuer in its window; the sign-in persists across launches.
2. Read the profile's endpoint from `thor-chrome status secret-rotation --json`.
3. Drive the issuer's form, through any client of the DevTools protocol at that endpoint, up to the step before the click that creates the token. Give the token a new label, such as `<address> <date>`, because an issuer may refuse a label that an existing token has.
4. Run `thor-secret capture <secret> --label <label> --endpoint <endpoint> --page <prefix>`, where `<prefix>` is the start of the issuer's page URL, with the selector of the creating control and the selector of the element that shows the value. `capture` makes the click, stores the value, and reloads the page. Do not snapshot, screenshot, or read the page from the moment `capture` starts until it reports.
5. Run `thor-secret rotate <secret>`, which now resumes with the stored value and pushes it.
6. Quit the profile with `thor-chrome quit secret-rotation`.

An issuer's own reauthentication prompt, such as a password, a passkey, or a 2FA code, is the developer's to answer. Stop, name the prompt, and continue once the developer has answered it.

## Revoking an old value

`thor-secret revoke <secret>` lists the values that the item records as pending revocation, with what the issuer reports of each, and changes nothing. Show that listing to the developer, and run `revoke --confirm <id>` only after the developer confirms that value. For an issuer without a revocation API, `--confirm <label>` takes `--endpoint`, `--page`, and the page's selectors, and acts in the `secret-rotation` profile as `capture` does.

## Confirmations

Run these without asking: reading and listing, `has`, `run`, `push` to a recorded consumer, `rotate`, `capture` within a rotation, `revoke` without `--confirm`, and `consumer remove`.

Ask the developer before each of these, naming the secret and what the action changes:

- `delete`, which removes a secret.
- `revoke --confirm`, which revokes a value at its issuer.
- `revoke --already-revoked`, which records that the developer has confirmed a value is gone.
- `consumer add`, which adds a place to which the value is copied.
- A `set` or a `capture` that widens a secret's `--scope`.
- `issue`, which creates a credential at the issuer and queues every value that the issuer already holds for the same user for revocation.

The service account's vault never holds an issuer account's password or 2FA seed: An agent that could read them could approve its own reauthentication prompt.

## Issuer notes

Observations of an issuer's page, dated, for the agent to check against the page rather than follow as steps. A page that differs from its note is the page of record.

### Atlassian

Observed on 2026-12-23 at `https://id.atlassian.com/manage-profile/security/api-tokens`:

- `[data-testid="createApiToken-header"]` opens the dialog `[data-testid="api-token-creation-modal"]`.
- The label field, `input[name="tokenName"]`, is a React-controlled input: Set it through the native `value` setter and dispatch an `input` event.
- The expiry defaults to 7 days and cannot exceed 366.
- A label must differ from every existing token's.
- `[data-testid="submitLabel"]` creates the token, and is the click that `capture` makes. The value then appears in `[data-testid="apiTokenField"]`, a read-only password input.
- `[data-testid="deleteApiToken-<label>"]` opens a dialog that names the label, and `[data-testid="confirmation-modal-confirm-button"]` confirms the revocation.
- A sign-in in a named profile survived a quit and a headless relaunch, and Atlassian did not ask for reauthentication.

### GitHub

GitHub creates a token only in its web UI. Its selectors have not been observed: Read the form when the rotation reaches it, and stop before the creating click as for any issuer.
