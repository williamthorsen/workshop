# 1Password

## Vault `thor-secret`

- **Status:** active
- **App:** `packages/secret-tools`
- **Console:** 1Password app or 1password.com → Vaults → `thor-secret`
- **Configuration:** A vault in a Families account, with the description "Secrets that thor-secret manages". It holds the secrets that `thor-secret` stores through its 1Password backend, one API Credential item per secret. It is empty apart from what `thor-secret set` writes.
- **Created:** 2026-12-23 (#1118), through the CLI: `op vault create thor-secret --description 'Secrets that thor-secret manages'`.
- **Recreate:** Run the command under **Created**, signed in to `op` as a person, then create the service account below, because a service account's vault grants cannot be changed after it is created.
- **Remove:** `op vault delete thor-secret`, signed in to `op` as a person. This deletes every secret in the vault.

### History

- 2026-12-23 (#1118): Created the vault. The check of the 1Password backend created scratch items with placeholder values in it and deleted them.

## Service account `thor-secret`

- **Status:** active
- **App:** `packages/secret-tools`
- **Console:** 1password.com → Developer → Service Accounts → `thor-secret`
- **Configuration:** `read_items` and `write_items` on the vault `thor-secret`, and on no other vault. The token does not expire. The grants cannot be changed after creation.
- **Credentials:** The service account's token, in the macOS keychain under the service `thor-secret.1password.service-account-token` with the empty account, which `thor-secret auth set` writes. `OP_SERVICE_ACCOUNT_TOKEN` supplies it in place of the keychain when it is set.
- **Created:** 2026-12-23 (#1118), through the CLI: `op service-account create thor-secret --vault thor-secret:read_items,write_items --raw | thor-secret auth set`.
- **Recreate:** Run the command under **Created**, signed in to `op` as a person. 1Password prints the token once, and the pipe stores it without printing it. Store the same token on each other machine with `thor-secret auth set`.
- **Remove:** 1password.com → Developer → Service Accounts → `thor-secret` → Delete; then `thor-secret auth delete` on each machine that stores the token.

### History

- 2026-12-23 (#1118): Created the service account and stored its token in the keychain of one machine.
