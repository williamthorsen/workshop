import type { DecisionClient } from '@williamthorsen/decision-tools';
import { createCli, runCli, type Writer } from '@williamthorsen/toolbelt.cli/candidate';
import type { WritableSecretStore } from '@williamthorsen/toolbelt.secrets/candidate';

import type { Judge } from '../model/types.ts';
import type { ListenForRedirectOptions, RedirectListener } from '../oauth/listenForRedirect.ts';
import type { IngestEffects } from '../run/runIngest.ts';
import { authGroup } from './authGroup.ts';
import { runCommand } from './runCommand.ts';
import { stateGroup } from './stateGroup.ts';
import { triageGroup } from './triageGroup.ts';

const { defineGroup } = createCli<RunEffects>();

const ROOT = defineGroup({
  summary: 'Turn new items from external sources into records of a memex store.',
  epilog: `Exit codes:
  0  Every source was read, auth gmail stored a credential, triage question printed the question, or help or
     version was printed
  1  A source could not be read, including a Gmail source without a usable credential, the state's lock is
     held, a feed file cannot be read, the ingest config, the state, or a feed is invalid, the store is not
     in a git work tree, ingest/state.json has uncommitted changes, a commit failed, or the model's API
     refused a judge call, such as for a missing credential, the examples file is invalid or cannot be
     written, or the verdicts file is invalid or lacks a judged group; for auth gmail, the client file is
     invalid, Google did not grant access to the account, or the keychain could not be reached
  2  Usage error, such as a directory without store.yaml above it, a feed or client path that does not exist,
     run without --feed in a store that does not configure a Gmail source, a feed that names a configured
     Gmail source, a --source that no source has, --examples in a store whose config does not declare triage,
     --verdicts without --examples and --dry-run or with a path that does not exist, or auth gmail without a
     client file or a stored client`,
  commands: {
    auth: authGroup,
    run: runCommand,
    state: stateGroup,
    triage: triageGroup,
  },
});

/**
 * Runs the `memex-ingest` command line, writing to the given writers and resolving to the exit code rather than
 * exiting, so that the whole surface is exercisable without a process. An empty argv prints the help. A usage error
 * is reported through the writers with exit 2; any other error propagates to the caller.
 */
export async function run(args: readonly string[], effects: RunEffects, streams: RunStreams): Promise<number> {
  return runCli(args.length === 0 ? ['--help'] : args, ROOT, {
    name: 'memex-ingest',
    context: effects,
    version: () => effects.resolveVersion(),
    stdout: streams.stdout,
    stderr: streams.stderr,
  });
}

/** The subset of `fetch` that the CLI calls, for a GET or a form POST; the global `fetch` satisfies it. */
export type HttpFetch = (
  url: string,
  init: { readonly method?: 'POST'; readonly headers: Record<string, string>; readonly body?: string },
) => Promise<Response>;

/** The effects deferred to the entry point, which keeps the runner free of process I/O. */
export interface RunEffects extends IngestEffects {
  readonly cwd: () => string;
  /** Creates the judge that decides what each group of new items means, for the model that the config names. */
  readonly createJudge: (model: string) => Judge;
  /** Creates the client of the decision-model server that the config's `triage.endpoint` names. */
  readonly createDecisionClient: (endpoint: string) => DecisionClient;
  /**
   * Opens the keychain in which `auth gmail` stores credentials and from which `run` reads them; throws
   * `SecretStoreError` off macOS.
   */
  readonly createStore: () => WritableSecretStore;
  /** Reaches Google's token endpoint and the Gmail API, for `auth gmail` and for the Gmail sources of `run`. */
  readonly fetch: HttpFetch;
  /** Starts the loopback listener that receives the redirect of Google's consent. */
  readonly listenForRedirect: (options: ListenForRedirectOptions) => Promise<RedirectListener>;
  /** Opens a URL in the browser, ignoring a failure to open it. */
  readonly openUrl: (url: string) => void;
  /** Reads a text file; called for `memex-ingest run --feed <path>` and `auth gmail --client <path>`. */
  readonly readFile: (file: string) => Promise<string>;
  /** Reads stdin to its end; called only for `memex-ingest run --feed -`. */
  readonly readStdin: () => Promise<string>;
  readonly resolveVersion: () => string;
  /** Replaces a text file's content whole; called for `memex-ingest run --examples <path>`. */
  readonly writeFile: (file: string, text: string) => Promise<void>;
}

/** The writers that receive the command's output. */
export interface RunStreams {
  readonly stderr: Writer;
  readonly stdout: Writer;
}
