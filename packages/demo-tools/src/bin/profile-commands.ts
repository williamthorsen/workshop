import path from 'node:path';

import {
  type Command,
  createCli,
  type PassthroughInput,
  renderHelp,
  UsageError,
} from '@williamthorsen/toolbelt.cli/candidate';

import { findProfileOverride } from '../aidemo/build-aidemo-env.ts';
import { REPO_CONFIG_PATH } from '../config/find-repo-root.ts';
import type { RepoConfig } from '../config/read-repo-config.ts';
import { resolveDemoDir } from '../demos/resolve-demo-dir.ts';
import type { ProfileRequestTarget } from '../profiles/perform-profile-request.ts';
import {
  CLONE_PROFILES_DIR,
  resolveCloneDir,
  resolveCloneRoot,
  resolveSeedDir,
  SEED_PROFILES_DIR,
} from '../profiles/profile-paths.ts';
import { prepareLaunch, readConfig } from './prepare-launch.ts';
import type { CommandContext } from './run.ts';

const EXIT_FAILURE = 1;

const { defineCommand } = createCli<CommandContext>();

export const LOGIN: Command<CommandContext> = defineCommand({
  summary: 'Sign in on the seed profile through aidemo login',
  description: `Run aidemo login from the root of the demo repository, with the environment that ${REPO_CONFIG_PATH} declares, so that the manual login lands on the seed profile, ~/${SEED_PROFILES_DIR}/<archive.label>. The next probe or render of each demo copies the seed again into the demo's own profile.`,
  epilog: `Arguments:
  <args>    Arguments for aidemo login

The arguments reach aidemo unchanged, except -h and --help, which print this
help unless they follow a literal --.

Example:
  thor-demo login --url https://app.example.com/`,
  passthrough: true,
  run: (input) => runLogin(input),
});

export const PROFILE: Command<CommandContext> = defineCommand({
  summary: 'Show or reset the seed profile and the per-demo profiles',
  description: `Show or reset the profiles on which aidemo records. Without a demo, path lists the seed, ~/${SEED_PROFILES_DIR}/<archive.label>, and each demo's clone of it under ~/${CLONE_PROFILES_DIR}/<archive.label>, and reset wipes the seed and removes every clone, which signs every demo out. With a demo, path prints that demo's clone, and reset removes it, so that the demo's next probe or render copies the seed again. When aidemo.env or the environment sets AIDEMO_CHROME_PROFILE, both act on that profile alone.`,
  operands: [
    { name: 'action', description: 'path (default) or reset', optional: true, choices: ['path', 'reset'] },
    { name: 'demo', description: "The demo's name, or its path under demosDir", optional: true },
  ],
  epilog: `Example:
  thor-demo profile
  thor-demo profile reset quickstart`,
  run: ({ context, operands, stderr }) => {
    const config = readConfig(context.effects, stderr, 'thor-demo profile');
    if (config === undefined) return EXIT_FAILURE;

    context.request({
      kind: 'profile',
      profile: { action: operands.action ?? 'path', target: resolveProfileTarget(context, config, operands.demo) },
    });
    return;
  },
});

// region | Helpers

/** Returns the profiles on which `profile` acts: an override, one demo's clone, or the seed and every clone. */
function resolveProfileTarget(
  { effects }: CommandContext,
  config: RepoConfig,
  demoArgument: string | undefined,
): ProfileRequestTarget {
  const override = findProfileOverride(effects.env, config.aidemoEnv);
  if (override !== undefined) return { kind: 'override', profileDir: override };

  if (demoArgument === undefined) {
    return {
      kind: 'repository',
      cloneRoot: resolveCloneRoot(effects.homeDir, config.archiveLabel),
      seedDir: resolveSeedDir(effects.homeDir, config.archiveLabel),
    };
  }

  const demo = resolveDemoDir(config.root, config.demosDir, demoArgument);
  if (!demo.found) {
    const names = demo.demoNames.length === 0 ? '(none)' : demo.demoNames.join(', ');
    throw new UsageError(`unknown demo "${demoArgument}"; the demos in ${config.demosDir} are: ${names}`);
  }

  const name = path.basename(demo.demoDir);
  return { kind: 'demo', cloneDir: resolveCloneDir(effects.homeDir, config.archiveLabel, name), demo: name };
}

/** Runs `login`: Requests the launch of aidemo login, on the seed, with the arguments that follow it. */
function runLogin({ args, context, stderr, stdout }: PassthroughInput<CommandContext>): number | undefined {
  const separatorIndex = args.indexOf('--');
  const ownArgs = separatorIndex === -1 ? args : args.slice(0, separatorIndex);
  if (ownArgs.some((arg) => arg === '--help' || arg === '-h')) {
    stdout.write(`${renderHelp(LOGIN, 'thor-demo login')}\n`);
    return;
  }

  const prefix = 'thor-demo login';
  const config = readConfig(context.effects, stderr, prefix);
  if (config === undefined) return EXIT_FAILURE;

  const forwardedArgs = separatorIndex === -1 ? [] : args.slice(separatorIndex + 1);
  const prepared = prepareLaunch(config, ['login', ...ownArgs, ...forwardedArgs], context.effects, stderr, prefix, {
    signsIn: true,
  });
  if (prepared === undefined) return EXIT_FAILURE;

  context.request({ kind: 'launch', launch: prepared.launch });
  return;
}

// endregion | Helpers
