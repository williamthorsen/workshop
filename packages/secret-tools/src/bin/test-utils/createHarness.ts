import type { AgentSpec, AgentState } from '@williamthorsen/launchd-agent';
import {
  SecretPromptError,
  type SecretQuery,
  SecretStoreError,
  UnstorableSecretError,
  type WritableSecretStore,
} from '@williamthorsen/toolbelt.secrets/candidate';

import type { UserConfigResult } from '../../config/readUserConfig.ts';
import type { RunConsumerCli } from '../../consumers/runConsumerCli.ts';
import type { ExpiryNotice } from '../../expiry-check/buildExpiryNotice.ts';
import type { OnePasswordStore, SecretRecord } from '../../onepassword/createOnePasswordStore.ts';
import type { OpOptions, OpResult } from '../../onepassword/runOp.ts';
import type { SecretMetadata } from '../../onepassword/secretMetadata.ts';
import type { DevToolsPage, DevToolsPageOptions } from '../../portable/openDevToolsPage.ts';
import type { ResolvedAgentProgram } from '../expiryCheckCommand.ts';
import type { StoreSelection } from '../resolveStoreSelection.ts';
import type { ChildOutcome, ProducerOutcome, RunEffects } from '../run.ts';

/**
 * Builds effects over a map of secrets keyed by keychain or vault, account, and service, so that a test reads back
 * which key a command touched.
 */
export function createHarness(options: HarnessOptions = {}): Harness {
  const {
    agentProgram = HARNESS_AGENT_PROGRAM,
    agentState = { loaded: false },
    child = { exitCode: 0 },
    existingFiles = [],
    installedProgram,
    lastCompleted,
    notifyFailure,
    consumers: initialConsumers = {},
    env = {},
    op = { status: 0, stderr: '', stdout: '' },
    page,
    consumerClis = () => {
      throw new Error('The harness does not define the consumer CLIs.');
    },
    config = { ok: true, config: { backend: 'keychain', leadDays: 14, vault: undefined }, path: HARNESS_CONFIG_PATH },
    failure,
    now = HARNESS_NOW,
    producers = {},
    promptAnswer = '',
    promptFailure,
    stdin = '',
    stored = {},
    storedMetadata = {},
    tty = false,
    vaultRecords = [],
  } = options;
  const secrets = new Map(Object.entries(stored));
  const consumers = new Map(Object.entries(initialConsumers).map(([key, addresses]) => [key, [...addresses]]));
  const state: Harness['state'] = {
    checkWrites: [],
    childCalls: [],
    configPaths: [],
    consumerCalls: [],
    devToolsCalls: [],
    installedPrograms: installedProgram === undefined ? [] : [installedProgram],
    installedSpecs: [],
    metadataWrites: [],
    notices: [],
    opCalls: [],
    openedVaults: [],
    producerCalls: [],
    prompted: false,
    uninstalledLabels: [],
  };

  /** Builds a store over the secrets map, keyed as `selection` keys it. */
  function createMapStore(selection: StoreSelection): WritableSecretStore {
    return {
      deleteSecret: (query) => secrets.delete(buildKey(query, selection)),
      findSecret: (query) => secrets.get(buildKey(query, selection)),
      hasSecret: (query) => secrets.has(buildKey(query, selection)),
      setSecret: (query, secret) => {
        if (secret === '') throw new UnstorableSecretError('The secret is empty.');

        secrets.set(buildKey(query, selection), secret);
      },
    };
  }

  /** Locates the plist of an agent in the harness's home directory. */
  function findHarnessPlistPath(label: string): string {
    return `${HARNESS_HOME}/Library/LaunchAgents/${label}.plist`;
  }

  return {
    effects: {
      agent: {
        findPlistPath: findHarnessPlistPath,
        install: (spec) => {
          state.installedSpecs.push(spec);
          const current = state.installedPrograms.at(-1);
          const changed = current?.join('\0') !== spec.programArguments.join('\0');
          state.installedPrograms.push(spec.programArguments);

          return Promise.resolve({ changed, plistPath: findHarnessPlistPath(spec.label) });
        },
        readProgram: () => Promise.resolve(state.installedPrograms.at(-1)),
        readState: () => Promise.resolve(agentState),
        uninstall: (label) => {
          state.uninstalledLabels.push(label);
          state.installedPrograms.length = 0;

          return Promise.resolve({ wasLoaded: agentState.loaded });
        },
      },
      checkRecord: {
        read: () => state.checkWrites.at(-1) ?? lastCompleted,
        write: (time) => {
          state.checkWrites.push(time);
        },
      },
      createStore: (selection): WritableSecretStore => {
        if (failure !== undefined) throw new SecretStoreError(failure);

        return createMapStore(selection);
      },
      env,
      fetch: () => Promise.reject(new Error('The harness does not reach an API; pass a fake fetch to test one.')),
      fileExists: (filePath) =>
        existingFiles.includes(filePath) ||
        (state.installedPrograms.length > 0 && filePath.startsWith(`${HARNESS_HOME}/Library/LaunchAgents/`)),
      homeDir: HARNESS_HOME,
      isStdinTty: () => tty,
      now: () => now,
      openDevToolsPage: (options) => {
        state.devToolsCalls.push(options);
        if (page === undefined) throw new Error('The harness does not define a page.');

        return page instanceof Error ? Promise.reject(page) : Promise.resolve(page);
      },
      openOnePasswordStore: (vault): OnePasswordStore => {
        state.openedVaults.push(vault);
        if (failure !== undefined) throw new SecretStoreError(failure);
        const selection: StoreSelection = { backend: '1password', vault };
        const store = createMapStore(selection);

        return {
          ...store,
          addConsumer: (query, address) => {
            state.consumerCalls.push({ action: 'add', address, query });
            const key = buildKey(query, selection);
            if (!secrets.has(key)) return 'missing';

            const recorded = consumers.get(key) ?? [];
            if (recorded.includes(address)) return 'present';

            consumers.set(key, [...recorded, address]);
            return 'added';
          },
          listSecrets: () => [...vaultRecords],
          pushToConsumers: () => {
            throw new Error('The harness does not push; open a store over a fake op to test a push.');
          },
          readMetadata: (query) => {
            const key = buildKey(query, selection);

            return secrets.has(key) ? (storedMetadata[key] ?? {}) : 'missing';
          },
          readSecret: (query) => {
            const key = buildKey(query, selection);
            const value = secrets.get(key);
            if (value === undefined) return 'missing';

            return { addresses: [], consumers: [], metadata: storedMetadata[key] ?? {}, value };
          },
          removeConsumer: (query, address) => {
            state.consumerCalls.push({ action: 'remove', address, query });
            const key = buildKey(query, selection);
            if (!secrets.has(key)) return 'missing';

            const recorded = consumers.get(key) ?? [];
            if (!recorded.includes(address)) return 'absent';

            consumers.set(
              key,
              recorded.filter((consumer) => consumer !== address),
            );
            return 'removed';
          },
          removePendingRevocation: () => {
            throw new Error('The harness does not revoke; open a store over a fake op to test a revocation.');
          },
          restoreSecret: () => {
            throw new Error('The harness does not restore; open a store over a fake op to test a restore.');
          },
          setSecret: (query, secret, metadata = {}) => {
            store.setSecret(query, secret);
            state.metadataWrites.push({ metadata, query });
          },
        };
      },
      postNotification: (notice) => {
        if (notifyFailure !== undefined) return Promise.reject(new Error(notifyFailure));

        state.notices.push(notice);
        return Promise.resolve();
      },
      promptSecret: () => {
        state.prompted = true;

        return promptFailure === undefined
          ? Promise.resolve(promptAnswer)
          : Promise.reject(new SecretPromptError(promptFailure));
      },
      readStdin: () => Promise.resolve(stdin),
      readUserConfig: (configPath) => {
        state.configPaths.push(configPath);

        return config;
      },
      resolveAgentProgram: () => Promise.resolve(agentProgram),
      resolveVersion: () => HARNESS_VERSION,
      runChild: (command, args, variables) => {
        state.childCalls.push({ args, command, variables });

        return Promise.resolve(child);
      },
      runConsumerCli: consumerClis,
      runOp: (args, options) => {
        state.opCalls.push({ args, options });
        if (op instanceof Error) throw op;

        return op;
      },
      runProducer: (command) => {
        state.producerCalls.push(command);
        const outcome = producers[command];
        if (outcome === undefined) throw new Error(`The harness does not define the producer ${command}.`);

        return outcome instanceof Error ? Promise.reject(outcome) : Promise.resolve(outcome);
      },
      sleep: () => Promise.resolve(),
      vercelApiUrl: 'https://api.vercel.example',
    },
    consumers,
    secrets,
    state,
  };
}

/** The effects that a test passes to `run`, with what they hold and record. */
export interface Harness {
  /** The consumers of each secret of the 1Password store, keyed as `secrets` is. */
  consumers: Map<string, string[]>;
  effects: RunEffects;
  secrets: Map<string, string>;
  /** What the effects recorded, which is how a test sees that the command never prompted or never ran. */
  state: {
    /** Each time that `run` recorded as the last completed check. */
    checkWrites: Date[];
    childCalls: ChildCall[];
    configPaths: (string | undefined)[];
    /** The options of each `openDevToolsPage`, in order. */
    devToolsCalls: DevToolsPageOptions[];
    /** Every `addConsumer` and `removeConsumer` on the 1Password store, in order. */
    consumerCalls: { action: 'add' | 'remove'; address: string; query: SecretQuery }[];
    /** The program arguments of each plist installed, the last of which is the installed agent's. */
    installedPrograms: (readonly string[])[];
    installedSpecs: AgentSpec[];
    /** The metadata that each `setSecret` on the 1Password store received. */
    metadataWrites: { metadata: SecretMetadata; query: SecretQuery }[];
    notices: ExpiryNotice[];
    opCalls: { args: readonly string[]; options: OpOptions }[];
    openedVaults: string[];
    producerCalls: string[];
    prompted: boolean;
    uninstalledLabels: string[];
  };
}

/** The program that the harness locates for the expiry check's agent. */
export const HARNESS_AGENT_PROGRAM: ResolvedAgentProgram = {
  homebrewBin: '/opt/homebrew/bin',
  nodePath: '/home/me/.asdf/installs/nodejs/24.18.0/bin/node',
  program: { kind: 'shim', path: '/home/me/Library/pnpm/bin/thor-secret' },
};

/** The path that the harness reports as the user config's. */
export const HARNESS_CONFIG_PATH = '/home/me/.config/thor-secret/config.yaml';

/** The home directory that the harness reports. */
export const HARNESS_HOME = '/home/me';

/** The time that the harness reports as now: 2027-01-10 at noon, local time. */
export const HARNESS_NOW = new Date(2027, 0, 10, 12);

/** The version that the harness resolves. */
export const HARNESS_VERSION = '9.9.9';

/** What a test sets up before it runs a command; every omitted option is the uneventful case. */
export interface HarnessOptions {
  /** What `resolveAgentProgram` returns; by default, `HARNESS_AGENT_PROGRAM`. */
  agentProgram?: ResolvedAgentProgram;
  /** What launchd reports for the agent; by default, not loaded. */
  agentState?: AgentState;
  child?: ChildOutcome;
  /** Runs `gh` and `vercel`; by default, a call throws. */
  consumerClis?: RunConsumerCli;
  /** The consumers of each secret of the 1Password store, keyed as `stored` is. */
  consumers?: Record<string, string[]>;
  /** What reading the user config returns; by default, the keychain backend without a vault. */
  config?: UserConfigResult;
  env?: NodeJS.ProcessEnv;
  /** The files that `fileExists` reports, besides the plist of an installed agent. */
  existingFiles?: string[];
  failure?: string;
  /** The program arguments of an agent installed before the command runs. */
  installedProgram?: readonly string[];
  /** When the expiry check last completed before the command runs. */
  lastCompleted?: Date;
  /** What the clock reports; by default, `HARNESS_NOW`. */
  now?: Date;
  /** Makes `postNotification` reject with this message. */
  notifyFailure?: string;
  /** The page that `openDevToolsPage` opens; an error makes it reject with the error. */
  page?: DevToolsPage | Error;
  /** How every run of `op` ends; an error makes the run throw it. */
  op?: Error | OpResult;
  /** Each producer's outcome by command; an error makes the producer reject with it. */
  producers?: Record<string, Error | ProducerOutcome>;
  promptAnswer?: string;
  promptFailure?: string;
  stdin?: string;
  stored?: Record<string, string>;
  /** The metadata that the 1Password store's `readSecret` reports for a stored secret, keyed as `stored` is. */
  storedMetadata?: Record<string, SecretMetadata>;
  tty?: boolean;
  /** What the 1Password store's `listSecrets` returns. */
  vaultRecords?: SecretRecord[];
}

// region | Helpers

/** Renders the key under which one item is stored, which a wrong keychain, vault, or account fails to match. */
function buildKey({ account = '', service }: SecretQuery, selection: StoreSelection): string {
  const container = selection.backend === 'keychain' ? (selection.keychain ?? 'default') : `vault:${selection.vault}`;

  return `${container}|${account}|${service}`;
}

/** One call of the `runChild` effect. */
interface ChildCall {
  args: readonly string[];
  command: string;
  variables: Readonly<Record<string, string>>;
}

// endregion | Helpers
