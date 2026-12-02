import type { Writer } from '@williamthorsen/toolbelt.cli/candidate';

import { buildAidemoEnv, findProfileOverride, OPENAI_VARIABLES } from '../aidemo/build-aidemo-env.ts';
import { findEnvFileOverrides } from '../aidemo/find-env-file-overrides.ts';
import { resolveAidemo } from '../aidemo/resolve-aidemo.ts';
import { readRepoConfig, type RepoConfig } from '../config/read-repo-config.ts';
import type { ProfileSetup } from '../profiles/apply-profile-setup.ts';
import { resolveCloneDir, resolveSeedDir } from '../profiles/profile-paths.ts';
import type { Launch, RunEffects } from './run.ts';

/** What a launch records on: a demo's clone of the seed, or the seed, marked changed for a sign-in. */
export interface ProfileTarget {
  /** The demo whose clone `probe` and `render` record on. */
  readonly demoName?: string;
  /** Whether the launch signs in on the seed, which makes every clone out of date. */
  readonly signsIn?: boolean;
}

/**
 * Builds the launch of aidemo with `args` in the demo repository, with the installed aidemo's version, reporting an
 * unusable aidemo install to `stderr` and warning about a `.env` that would restore an OpenAI variable. Unless
 * `AIDEMO_CHROME_PROFILE` or aidemo's `--profile` or `--fresh` chooses the profile, the launch records on the clone of
 * `target.demoName`, or else on the seed.
 */
export function prepareLaunch(
  config: RepoConfig,
  args: readonly string[],
  effects: RunEffects,
  stderr: Writer,
  prefix: string,
  target: ProfileTarget = {},
): { aidemoVersion: string; launch: Launch } | undefined {
  const resolution = resolveAidemo(config.root);
  if (!resolution.ok) {
    stderr.write(`${prefix}: ${resolution.message}\n`);
    return undefined;
  }

  const overrides = findEnvFileOverrides(config.root, config.aidemoEnv, OPENAI_VARIABLES);
  if (overrides !== undefined) {
    stderr.write(
      `${prefix}: warning: ${overrides.envFilePath} sets ${overrides.names.join(', ')}, which aidemo loads over the environment that thor-demo passes; declare them in aidemo.env or remove them from the file to keep captions offline\n`,
    );
  }

  const seedDir = resolveSeedDir(effects.homeDir, config.archiveLabel);
  const profile = planProfileSetup(seedDir, args, target, effects.homeDir, config.archiveLabel);
  const env = buildAidemoEnv(effects.env, config.aidemoEnv, profile.kind === 'clone' ? profile.cloneDir : seedDir);
  const launch: Launch = { args, bin: resolution.aidemo.bin, cwd: config.root, env };
  const isOverridden = findProfileOverride(effects.env, config.aidemoEnv) !== undefined;

  return {
    aidemoVersion: resolution.aidemo.version,
    launch: isOverridden ? launch : { ...launch, profile },
  };
}

/** Reads the repository configuration, reporting a failure to `stderr`. */
export function readConfig(effects: RunEffects, stderr: Writer, prefix: string): RepoConfig | undefined {
  const result = readRepoConfig(effects);
  if (result.ok) return result.config;

  stderr.write(`${prefix}: ${result.message}\n`);
  return undefined;
}

// region | Helpers

/** Reports whether aidemo's own options in `args` choose the profile, which `--profile` and `--fresh` do. */
function choosesOwnProfile(args: readonly string[]): boolean {
  return args.some((arg) => arg === '--fresh' || arg === '--profile' || arg.startsWith('--profile='));
}

/**
 * Returns how the entry point prepares the profile when `AIDEMO_CHROME_PROFILE` does not choose it: the demo's clone,
 * or the seed, which a sign-in marks changed. A launch whose own options choose the profile leaves the clone alone.
 */
function planProfileSetup(
  seedDir: string,
  args: readonly string[],
  { demoName, signsIn = false }: ProfileTarget,
  homeDir: string,
  archiveLabel: string,
): ProfileSetup {
  if (choosesOwnProfile(args)) return { kind: 'seed', markChanged: false, seedDir };
  if (demoName !== undefined) {
    return { kind: 'clone', cloneDir: resolveCloneDir(homeDir, archiveLabel, demoName), seedDir };
  }
  return { kind: 'seed', markChanged: signsIn, seedDir };
}

// endregion | Helpers
