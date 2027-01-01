<!-- readme-type: monorepo-root -->

# Workshop

Open-source utilities by [William Thorsen](https://github.com/williamthorsen).

## Packages

| Package                                       | Description                                                                     |
| --------------------------------------------- | ------------------------------------------------------------------------------- |
| [`atlassian-tools`](packages/atlassian-tools) | Work with Jira Cloud from the command line                                      |
| [`aws-tools`](packages/aws-tools)             | Run AWS account chores, under construction                                      |
| [`chrome-tools`](packages/chrome-tools)       | Launch and manage Chrome debug sessions                                         |
| [`decision-tools`](packages/decision-tools)   | Ask a local decision model questions, under construction                        |
| [`demo-tools`](packages/demo-tools)           | Render and archive aidemo demos                                                 |
| [`git-tools`](packages/git-tools)             | Utilities for working with git                                                  |
| [`image-tools`](packages/image-tools)         | Generate images in named styles                                                 |
| [`launchd-agent`](packages/launchd-agent)     | Install, replace, restart, inspect, and remove per-user launchd agents on macOS |
| [`memex`](packages/memex)                     | Read, write, and validate stores of linked records, under construction          |
| [`memex-ingest`](packages/memex-ingest)       | Turn new items from an external source into memex records, under construction   |
| [`nodejs-tools`](packages/nodejs-tools)       | Inspect Node.js toolchains, delete node_modules, and resolve asdf's node binary |
| [`npm-tools`](packages/npm-tools)             | Run npm package and registry chores                                             |
| [`overlay`](packages/overlay)                 | Idempotent overlay of a canonical scaffolding file set, backed by chezmoi       |
| [`readyup`](packages/readyup)                 | Pre-deployment verification checks with TypeScript kits                         |
| [`repo-tools`](packages/repo-tools)           | Act on the repositories indexed by a machine-local repo registry                |
| [`secret-tools`](packages/secret-tools)       | Manage secrets in the macOS keychain or a 1Password vault                       |
| [`systemd-service`](packages/systemd-service) | Install, restart, inspect, and remove systemd services on Linux                 |
| [`tank-redis`](packages/tank-redis)           | Store a tank balance in a Redis-compatible store                                |

## Development

Prerequisites: The tool versions pinned in `.tool-versions`, and [pnpm](https://pnpm.io/), installed [standalone](https://pnpm.io/installation); the `packageManager` field pins the version that pnpm then activates. [nmr](https://www.npmjs.com/package/@williamthorsen/nmr) is the script runner.

```shell
pnpm install
nmr check
```

## License

ISC
