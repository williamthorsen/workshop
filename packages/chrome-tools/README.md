<!-- readme-type: cli -->

# @williamthorsen/chrome-tools

A CLI that launches Chrome with remote debugging on a profile and port derived from the working directory's repository and branch, so that each worktree gets its own browser, which DevTools clients such as Playwright can attach to.

<!-- section:release-notes --><!-- /section:release-notes -->

## Installation

```bash
pnpm add -g @williamthorsen/chrome-tools
```

Node 24 or later and macOS are required.

## Usage

Launch the working directory's browser on the page under development. On branch `321` of repository `widget`, the profile is `widget-321` and the port is 20321, and the first launch creates the profile:

```bash
thor-chrome http://localhost:4798
```

Start the browser headless, for an agent that needs a page but not a window:

```bash
thor-chrome --headless http://localhost:4798
```

No launch brings the browser to the front, and neither does any client of the debugging port: `thor-chrome` serves the port through a proxy that opens new tabs in the background and answers activation requests without passing them on. `thor-chrome --help` lists the requests that it changes.

Background tabs and occluded windows keep running at full speed, so that an agent never needs to raise the window. `thor-chrome --allow-background-throttling` restores Chrome's throttling, and `thor-chrome --help` names the flags that it leaves out.

Ask for the endpoint to attach a client to, as one JSON document, whether or not the browser is running:

```bash
thor-chrome status --json
```

Share one browser among several worktrees by naming its profile. A named profile takes its port from its name, apart from every branch's port, and keeps the port of its last launch, so every worktree reaches it at the same endpoint; `--port` moves it:

```bash
thor-chrome --profile shared --create --port 9333
```

Quit the browsers that have shown no activity for two hours, then delete the profiles whose branch no longer exists:

```bash
thor-chrome quit --idle 2h
thor-chrome delete --stale --force
```

Profiles live under `$XDG_DATA_HOME/thor-chrome/profiles`, which defaults to `~/.local/share/thor-chrome/profiles`. `thor-chrome --help` documents every command, option, environment variable, and JSON field and error code.
