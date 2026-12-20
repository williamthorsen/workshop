import {
  SecretPromptError,
  type SecretQuery,
  SecretStoreError,
  UnstorableSecretError,
  type WritableSecretStore,
} from '@williamthorsen/toolbelt.secrets/candidate';
import { describe, expect, it } from 'vitest';

import { type ChildOutcome, type ProducerOutcome, run, type RunEffects } from '../run.ts';

const KEYCHAIN = '/tmp/project.keychain-db';
const SENTINEL = 'SENTINEL-7f3a';
const VERSION = '9.9.9';

describe(run, () => {
  describe('get', () => {
    it('prints the secret stored under the service', async () => {
      const harness = createHarness({ stored: { 'default||token': 's3cret' } });

      await expect(run(['get', 'token'], harness.effects)).resolves.toStrictEqual({
        exitCode: 0,
        stderr: '',
        stdout: 's3cret\n',
      });
    });

    it('reads the account named by --account', async () => {
      const harness = createHarness({ stored: { 'default|me@example.com|token': 'mine' } });

      const result = await run(['get', 'token', '--account', 'me@example.com'], harness.effects);

      expect(result.stdout).toBe('mine\n');
    });

    it('reads the keychain named by --keychain', async () => {
      const harness = createHarness({ stored: { [`${KEYCHAIN}||token`]: 'elsewhere' } });

      const result = await run(['get', 'token', '--keychain', KEYCHAIN], harness.effects);

      expect(result.stdout).toBe('elsewhere\n');
    });

    it('exits 1 printing nothing when no secret is stored', async () => {
      await expect(run(['get', 'token'], createHarness().effects)).resolves.toStrictEqual({
        exitCode: 1,
        stderr: '',
        stdout: '',
      });
    });
  });

  describe('has', () => {
    it('exits 0 printing nothing when a secret is stored', async () => {
      const harness = createHarness({ stored: { 'default||token': 's3cret' } });

      await expect(run(['has', 'token'], harness.effects)).resolves.toStrictEqual({
        exitCode: 0,
        stderr: '',
        stdout: '',
      });
    });

    it('exits 1 when none is', async () => {
      expect((await run(['has', 'token'], createHarness().effects)).exitCode).toBe(1);
    });
  });

  describe('delete', () => {
    it('removes the secret', async () => {
      const harness = createHarness({ stored: { 'default||token': 's3cret' } });

      expect((await run(['delete', 'token'], harness.effects)).exitCode).toBe(0);
      expect(harness.secrets.has('default||token')).toBe(false);
    });

    it('exits 1 when none was there to remove', async () => {
      expect((await run(['delete', 'token'], createHarness().effects)).exitCode).toBe(1);
    });
  });

  describe('set', () => {
    it('stores what arrives on stdin', async () => {
      const harness = createHarness({ stdin: 's3cret' });

      await expect(run(['set', 'token'], harness.effects)).resolves.toStrictEqual({
        exitCode: 0,
        stderr: '',
        stdout: '',
      });
      expect(harness.secrets.get('default||token')).toBe('s3cret');
    });

    it('drops the newline that a shell adds to a piped secret', async () => {
      const harness = createHarness({ stdin: 's3cret\n' });

      await run(['set', 'token', '--account', 'me@example.com'], harness.effects);

      expect(harness.secrets.get('default|me@example.com|token')).toBe('s3cret');
    });

    it('stores a secret that contains a line break, which the keychain stores faithfully', async () => {
      const harness = createHarness({ stdin: 'first\nsecond' });

      expect((await run(['set', 'token'], harness.effects)).exitCode).toBe(0);
      expect(harness.secrets.get('default||token')).toBe('first\nsecond');
    });

    it('prompts at a terminal and stores what was typed', async () => {
      const harness = createHarness({ promptAnswer: 'typed', tty: true });

      expect((await run(['set', 'token'], harness.effects)).exitCode).toBe(0);
      expect(harness.secrets.get('default||token')).toBe('typed');
    });

    it('reports a prompt abandoned by the typist', async () => {
      const harness = createHarness({ promptFailure: 'The two entries differ. Nothing was stored.', tty: true });

      const result = await run(['set', 'token'], harness.effects);

      expect(result.exitCode).toBe(2);
      expect(result.stderr).toMatch(/The two entries differ/);
      expect(harness.secrets.size).toBe(0);
    });

    it('reports an unreachable keychain before a secret is typed into this process', async () => {
      const harness = createHarness({ failure: 'A keychain store needs macOS. This platform is linux.', tty: true });

      const result = await run(['set', 'token'], harness.effects);

      expect(result.exitCode).toBe(3);
      expect(result.stderr).toBe('thor-secret: A keychain store needs macOS. This platform is linux.\n');
      expect(harness.state.prompted).toBe(false);
    });

    it('writes to the keychain named by --keychain', async () => {
      const harness = createHarness({ stdin: 's3cret' });

      expect((await run(['set', 'token', '--keychain', KEYCHAIN], harness.effects)).exitCode).toBe(0);
      expect(harness.secrets.get(`${KEYCHAIN}||token`)).toBe('s3cret');
    });

    it('exits 2 on a secret that the keychain cannot store, rather than 3', async () => {
      const harness = createHarness({ stdin: '' });

      const result = await run(['set', 'token'], harness.effects);

      expect(result.exitCode).toBe(2);
      expect(result.stderr).toMatch(/empty/);
      expect(harness.secrets.size).toBe(0);
    });
  });

  describe('run subcommand', () => {
    it('sets every variable in the child environment and exits with the child status', async () => {
      const harness = createHarness({
        child: { exitCode: 7 },
        producers: { 'make-url': { exitCode: 0, stdout: 'postgres://x\n' } },
        stored: { 'default||token': 's3cret', 'default|me|other': 'mine' },
      });

      const result = await run(
        ['run', '--env', 'A=token', '--env', 'B=other:me', '--env-from', 'C=make-url', '--', 'cmd', '--flag', 'x'],
        harness.effects,
      );

      expect(result).toStrictEqual({ exitCode: 7, stderr: '', stdout: '' });
      expect(harness.state.childCalls).toStrictEqual([
        { args: ['--flag', 'x'], command: 'cmd', variables: { A: 's3cret', B: 'mine', C: 'postgres://x' } },
      ]);
    });

    it('reads every --env from the keychain named by --keychain', async () => {
      const harness = createHarness({ stored: { [`${KEYCHAIN}||token`]: 'elsewhere' } });

      await run(['run', '--keychain', KEYCHAIN, '--env', 'A=token', '--', 'cmd'], harness.effects);

      expect(harness.state.childCalls[0]?.variables).toStrictEqual({ A: 'elsewhere' });
    });

    it('keeps a value that ends in a newline once one trailing newline is dropped', async () => {
      const harness = createHarness({ producers: { p: { exitCode: 0, stdout: 'line\n\n' } } });

      await run(['run', '--env-from', 'A=p', '--', 'cmd'], harness.effects);

      expect(harness.state.childCalls[0]?.variables).toStrictEqual({ A: 'line\n' });
    });

    it('reads every --env before running any producer', async () => {
      const harness = createHarness({ producers: { p: { exitCode: 0, stdout: SENTINEL } } });

      const result = await run(['run', '--env-from', 'A=p', '--env', 'B=absent', '--', 'cmd'], harness.effects);

      expect(result.exitCode).toBe(125);
      expect(harness.state.producerCalls).toStrictEqual([]);
    });

    it.each([
      { child: { signal: 'SIGTERM' } as const, exitCode: 143, stderr: '' },
      {
        child: { spawnError: 'not-found' } as const,
        exitCode: 127,
        stderr: 'thor-secret: run: cmd: command not found\n',
      },
      {
        child: { spawnError: 'not-executable' } as const,
        exitCode: 126,
        stderr: 'thor-secret: run: cmd: cannot be executed\n',
      },
    ])('exits $exitCode when the child outcome is $child', async ({ child, exitCode, stderr }) => {
      const harness = createHarness({ child, stored: { 'default||token': SENTINEL } });

      const result = await run(['run', '--env', 'A=token', '--', 'cmd'], harness.effects);

      expect(result).toStrictEqual({ exitCode, stderr, stdout: '' });
    });

    describe('failures before the command starts', () => {
      it.each([
        {
          args: ['--env', 'A=absent'],
          message: 'A: No secret is stored under service "absent".',
          name: 'a missing item',
        },
        {
          args: ['--env', 'A=absent:me'],
          message: 'A: No secret is stored under service "absent" and account "me".',
          name: 'a missing item under an account',
        },
        { args: ['--env-from', 'A=fails'], message: 'A: The producer exited 3.', name: 'a failing producer' },
        {
          args: ['--env-from', 'A=killed'],
          message: 'A: The producer was killed by SIGKILL.',
          name: 'a killed producer',
        },
        { args: ['--env-from', 'A=empty'], message: 'A: The producer printed nothing.', name: 'an empty producer' },
        {
          args: ['--env-from', 'A=unstartable'],
          message: 'A: The producer could not be started.',
          name: 'a producer that cannot start',
        },
        {
          args: ['--env-from', 'A=nul'],
          message: 'A: The value contains a NUL byte, which an environment cannot hold.',
          name: 'a value with a NUL byte',
        },
      ])('stops on $name without starting the command or printing the value', async ({ args, message }) => {
        const harness = createHarness({
          producers: {
            empty: { exitCode: 0, stdout: '\n' },
            fails: { exitCode: 3, stdout: SENTINEL },
            killed: { signal: 'SIGKILL', stdout: SENTINEL },
            nul: { exitCode: 0, stdout: `${SENTINEL}\0` },
            unstartable: new Error(`spawn failed: ${SENTINEL}`),
          },
          stored: { 'default||token': SENTINEL },
        });

        const result = await run(['run', '--env', 'Z=token', ...args, '--', 'cmd'], harness.effects);

        expect(result).toStrictEqual({ exitCode: 125, stderr: `thor-secret: run: ${message}\n`, stdout: '' });
        expect(harness.state.childCalls).toStrictEqual([]);
      });

      it('stops at the first failure without resolving later specs', async () => {
        const harness = createHarness({
          producers: { fails: { exitCode: 1, stdout: '' }, later: { exitCode: 0, stdout: 'x' } },
        });

        await run(['run', '--env-from', 'A=fails', '--env-from', 'B=later', '--', 'cmd'], harness.effects);

        expect(harness.state.producerCalls).toStrictEqual(['fails']);
      });

      it('reports an unreachable keychain with exit 125 and names the variable', async () => {
        const harness = createHarness({ failure: 'A keychain store needs macOS. This platform is linux.' });

        const result = await run(['run', '--env', 'A=token', '--', 'cmd'], harness.effects);

        expect(result).toStrictEqual({
          exitCode: 125,
          stderr: 'thor-secret: run: A: A keychain store needs macOS. This platform is linux.\n',
          stdout: '',
        });
        expect(harness.state.childCalls).toStrictEqual([]);
      });
    });

    it.each([
      { args: ['run', '--', 'cmd'], message: /At least one --env or --env-from is required\./ },
      { args: ['run', '--env', 'A=token'], message: /Missing argument: <command>/ },
      { args: ['run', '--env', 'token', '--', 'cmd'], message: /--env token: Expected NAME=<service>\[:<account>\]/ },
      { args: ['run', '--env', '1A=token', '--', 'cmd'], message: /--env 1A=token: Expected/ },
      { args: ['run', '--env', 'A=', '--', 'cmd'], message: /--env A: The service name is empty\./ },
      { args: ['run', '--env', 'A=:me', '--', 'cmd'], message: /--env A: The service name is empty\./ },
      { args: ['run', '--env-from', 'A= ', '--', 'cmd'], message: /--env-from A: The command is empty\./ },
      {
        args: ['run', '--env', 'A=token', '--env-from', 'A=p', '--', 'cmd'],
        message: /The variable A is set more than once\./,
      },
    ])('exits 2 on $args before reading any value', async ({ args, message }) => {
      const harness = createHarness({
        producers: { p: { exitCode: 0, stdout: SENTINEL } },
        stored: { 'default||token': SENTINEL },
      });

      const result = await run(args, harness.effects);

      expect(result.exitCode).toBe(2);
      expect(result.stderr).toMatch(message);
      expect(result.stderr).not.toContain(SENTINEL);
      expect(harness.state.producerCalls).toStrictEqual([]);
      expect(harness.state.childCalls).toStrictEqual([]);
    });

    it('prints its help, which lists the exit codes and examples', async () => {
      const result = await run(['run', '--help'], createHarness().effects);

      expect(result.stdout).toMatch(/Usage: thor-secret run \[options\] <command>\.\.\./);
      expect(result.stdout).toContain('125    A secret could not be resolved');
      expect(result.stdout).toContain('thor-secret run --env-from DATABASE_URL=');
    });
  });

  describe('usage', () => {
    it.each([
      { args: [], message: /thor-secret: A command is required\./ },
      { args: ['sniff', 'token'], message: /thor-secret: Unknown command: sniff/ },
      { args: ['--sniff'], message: /thor-secret: Unknown option: --sniff/ },
      { args: ['get'], message: /thor-secret: Missing argument: <service>/ },
      { args: ['get', ''], message: /thor-secret: The service name is empty\./ },
      { args: ['get', 'token', 'extra'], message: /thor-secret: Unexpected positional argument: extra/ },
    ])('exits 2 on $args', async ({ args, message }) => {
      const result = await run(args, createHarness().effects);

      expect(result.exitCode).toBe(2);
      expect(result.stderr).toMatch(message);
    });

    it('points at the subcommand’s own help when one was named', async () => {
      const result = await run(['get'], createHarness().effects);

      expect(result.stderr).toMatch(/Try 'thor-secret get --help'\./);
    });

    it('suggests the closest command for a near miss', async () => {
      const result = await run(['gt', 'token'], createHarness().effects);

      expect(result.stderr).toContain("Did you mean 'get'?");
    });
  });

  describe('help and version', () => {
    it.each([['--help'], ['-h']])('prints the root help under %s', async (flag) => {
      const result = await run([flag], createHarness().effects);

      expect(result.stdout).toMatch(/Usage: thor-secret \[options\] <command>/);
      expect(result.stdout).toContain('Exit codes:');
      expect(result.stdout).toMatch(/run +Run a command with secrets in its environment/);
    });

    it('points from the help of get to run', async () => {
      const result = await run(['get', '--help'], createHarness().effects);

      expect(result.stdout).toContain('thor-secret run');
    });

    it.each([['delete'], ['get'], ['has'], ['set']])('prints the help of %s', async (subcommand) => {
      const result = await run([subcommand, '--help'], createHarness().effects);

      expect(result.stdout).toMatch(new RegExp(String.raw`Usage: thor-secret ${subcommand} \[options\] <service>`));
    });

    it('leaves a failure to resolve the version to the crash handler', async () => {
      const failure = new Error('The manifest declares no version.');
      const effects = {
        ...createHarness().effects,
        resolveVersion: () => {
          throw failure;
        },
      };

      await expect(run(['--version'], effects)).rejects.toBe(failure);
    });

    it.each([['--version'], ['-V']])('prints the installed version under %s', async (flag) => {
      const result = await run([flag], createHarness().effects);

      expect(result.stdout).toBe(`${VERSION}\n`);
    });
  });

  it('exits 3 when the keychain could not be reached, which is not an absent secret', async () => {
    const harness = createHarness({ failure: 'A keychain store needs macOS. This platform is linux.' });

    const result = await run(['get', 'token'], harness.effects);

    expect(result.exitCode).toBe(3);
    expect(result.stderr).toBe('thor-secret: A keychain store needs macOS. This platform is linux.\n');
  });

  describe('unanticipated errors', () => {
    it('propagates an error that opening the store throws, which is not a keychain failure', async () => {
      const bug = new TypeError('store is not a function');
      const effects = {
        ...createHarness().effects,
        createStore: () => {
          throw bug;
        },
      };

      await expect(run(['get', 'token'], effects)).rejects.toBe(bug);
    });

    it('propagates a failure to read stdin', async () => {
      const bug = new Error('stdin closed unexpectedly');
      const effects = { ...createHarness().effects, readStdin: () => Promise.reject(bug) };

      await expect(run(['set', 'token'], effects)).rejects.toBe(bug);
    });
  });
});

// region | Helpers
interface Harness {
  effects: RunEffects;
  secrets: Map<string, string>;
  /** What the effects recorded, which is how a test sees that the command never prompted or never ran. */
  state: { childCalls: ChildCall[]; producerCalls: string[]; prompted: boolean };
}

interface ChildCall {
  args: readonly string[];
  command: string;
  variables: Readonly<Record<string, string>>;
}

interface HarnessOptions {
  child?: ChildOutcome;
  failure?: string;
  /** Each producer's outcome by command; an error makes the producer reject with it. */
  producers?: Record<string, Error | ProducerOutcome>;
  promptAnswer?: string;
  promptFailure?: string;
  stdin?: string;
  stored?: Record<string, string>;
  tty?: boolean;
}

/** Renders the key under which one item is stored, which a wrong keychain or account fails to match. */
function buildKey({ account = '', service }: SecretQuery, keychain: string | undefined): string {
  return `${keychain ?? 'default'}|${account}|${service}`;
}

/**
 * Builds effects over a map of secrets keyed by keychain, account, and service, so that a test reads back which key a
 * command touched.
 */
function createHarness(options: HarnessOptions = {}): Harness {
  const {
    child = { exitCode: 0 },
    failure,
    producers = {},
    promptAnswer = '',
    promptFailure,
    stdin = '',
    stored = {},
    tty = false,
  } = options;
  const secrets = new Map(Object.entries(stored));
  const state: Harness['state'] = { childCalls: [], producerCalls: [], prompted: false };

  return {
    effects: {
      createStore: (keychain): WritableSecretStore => {
        if (failure !== undefined) throw new SecretStoreError(failure);

        return {
          deleteSecret: (query) => secrets.delete(buildKey(query, keychain)),
          findSecret: (query) => secrets.get(buildKey(query, keychain)),
          hasSecret: (query) => secrets.has(buildKey(query, keychain)),
          setSecret: (query, secret) => {
            if (secret === '') throw new UnstorableSecretError('The secret is empty.');

            secrets.set(buildKey(query, keychain), secret);
          },
        };
      },
      isStdinTty: () => tty,
      promptSecret: () => {
        state.prompted = true;

        return promptFailure === undefined
          ? Promise.resolve(promptAnswer)
          : Promise.reject(new SecretPromptError(promptFailure));
      },
      readStdin: () => Promise.resolve(stdin),
      resolveVersion: () => VERSION,
      runChild: (command, args, variables) => {
        state.childCalls.push({ args, command, variables });

        return Promise.resolve(child);
      },
      runProducer: (command) => {
        state.producerCalls.push(command);
        const outcome = producers[command];
        if (outcome === undefined) throw new Error(`The harness does not define the producer ${command}.`);

        return outcome instanceof Error ? Promise.reject(outcome) : Promise.resolve(outcome);
      },
    },
    secrets,
    state,
  };
}
// endregion | Helpers
