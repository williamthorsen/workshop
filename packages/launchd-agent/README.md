<!-- readme-type: library -->

# @williamthorsen/launchd-agent

Install, replace, restart, inspect, and remove per-user launchd agents on macOS.

```ts
import { installAgent } from '@williamthorsen/launchd-agent';

await installAgent({
  label: 'dev.example.watcher',
  logDir: '/Users/me/Library/Logs/watcher',
  programArguments: ['/Users/me/.asdf/installs/nodejs/24.18.0/bin/node', '/Users/me/repos/watcher/bin/run.js'],
  trigger: { keepAlive: true },
});
```

<!-- section:release-notes --><!-- /section:release-notes -->

## Why

Reinstalling an agent with `launchctl bootout` and `bootstrap` races: `bootout` can return while launchd is still dropping the service, and a `bootstrap` issued then fails with a generic error. `installAgent` waits until launchd has dropped the previous instance. The plist that it writes also gives the agent a `PATH` that finds Homebrew's tools and those in `/usr/sbin` and `/sbin` by bare name.

## Installation

```bash
pnpm add @williamthorsen/launchd-agent
```

Node 24 or later and macOS are required.

## API

Every function addresses the agent by its label, in the current user's `gui` domain.

- `installAgent(spec)`: Writes `~/Library/LaunchAgents/<label>.plist` and bootstraps it, replacing any agent loaded under the label. Leaves the agent untouched when the plist on disk already matches and launchd holds it, so a call on every configuration sync restarts nothing. Resolves with `{ plistPath, changed }`, where `changed` reports whether it wrote the plist or loaded the agent.
- `readAgentState(label)`: Resolves with `{ loaded: false }`, or `{ loaded: true, pid, lastExitCode }`. `pid` is set while the agent's process runs, and `lastExitCode` once it has exited.
- `readAgentSpec(label)`: Resolves with `undefined` when the agent's plist does not exist, and otherwise with the `AgentSpec` that renders it, whose `environment` includes the `PATH` that the plist sets. Rejects, naming the path, when it cannot read the plist or the plist contains anything that `renderPlist` does not write, such as a binary plist, an unknown key, or two trigger keys.
- `restartAgent(label)`: Kills the agent's process and starts it again, which a keep-alive agent needs to load new code. Rejects when launchctl refuses.
- `uninstallAgent(label)`: Boots the agent out and removes its plist. Resolves with `{ wasLoaded }`, which reports whether launchd held it. Rejects, keeping the plist, when the bootout fails and launchd still holds the agent.
- `renderPlist(spec, { homebrewBin })`: Returns the plist that `installAgent` writes, without touching the machine.
- `findPlistPath(label)`: Returns the path of the plist that `installAgent` writes for the label, whether or not it exists.
- `resolveHomebrewBin()`: Resolves with the Homebrew bin directory that `installAgent` puts on the default `PATH`, from `brew --prefix` or else whichever of `/opt/homebrew/bin` and `/usr/local/bin` exists, or with `undefined` on a machine without Homebrew.

An `AgentSpec` has these fields:

- `label`: The launchd label. It names the plist file, so it must not contain `/`.
- `programArguments`: The command that launchd runs. The program must be an absolute path, because launchd has neither a shell nor a working directory.
- `logDir`: The directory that receives `stdout.log` and `stderr.log`.
- `trigger`: Every agent starts at load. `{ runAtLoad: true }` runs it then only, `{ startIntervalSec }` also runs it on an interval, `{ startCalendarInterval }` also runs it at set times, and `{ keepAlive: true }` also restarts it whenever it exits. launchd skips an interval that passes while the Mac sleeps, but runs a missed calendar time at the next wake, so a daily job takes a calendar trigger: `{ startCalendarInterval: { hour: 3, minute: 0 } }`. A list of times runs the agent at each. Each time takes the fields of `StartCalendarInterval` in `launchd.plist(5)`, named in lowercase and held to its ranges; a field left out matches every value.
- `environment` (optional): More environment variables. The default `PATH` is Homebrew's bin, when Homebrew is found, followed by `/usr/bin:/bin:/usr/sbin:/sbin`; a `PATH` entry here replaces it.
