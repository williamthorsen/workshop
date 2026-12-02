import { existsSync } from 'node:fs';

import { listClones } from './list-clones.ts';
import { removeClone, type ResetOutcome, resetProfileDir, resetSeedAndClones } from './reset-profiles.ts';

/** A `profile` command for the entry point to perform: what to do, and the profiles that it acts on. */
export interface ProfileRequest {
  readonly action: 'path' | 'reset';
  readonly target: ProfileRequestTarget;
}

/** The profiles that a `profile` command acts on: one demo's clone, the seed and every clone, or an override. */
export type ProfileRequestTarget =
  | { readonly kind: 'demo'; readonly cloneDir: string; readonly demo: string }
  | { readonly kind: 'override'; readonly profileDir: string }
  | { readonly kind: 'repository'; readonly cloneRoot: string; readonly seedDir: string };

/** What a performed `profile` command prints on stdout, or why it refused. */
export type ProfileRequestOutcome =
  { readonly ok: true; readonly output: string } | { readonly ok: false; readonly message: string };

/** Prints or resets the profiles of `request`, naming in each line which profile it is. */
export function performProfileRequest({ action, target }: ProfileRequest): ProfileRequestOutcome {
  return action === 'path' ? { ok: true, output: describeProfiles(target) } : resetProfiles(target);
}

// region | Helpers

/** Lists the profiles of `target`, one per line, each with whether it exists. */
function describeProfiles(target: ProfileRequestTarget): string {
  switch (target.kind) {
    case 'demo':
      return `clone ${target.demo}: ${target.cloneDir}${existsSync(target.cloneDir) ? '' : ' (not created yet)'}\n`;
    case 'override':
      return `profile: ${target.profileDir} (from AIDEMO_CHROME_PROFILE, exists: ${formatExists(target.profileDir)})\n`;
    case 'repository': {
      const clones = listClones(target.cloneRoot);
      const cloneLines =
        clones.length === 0
          ? [`clones: none yet under ${target.cloneRoot}`]
          : clones.map((clone) => `clone ${clone.demo}: ${clone.dir}`);
      return `${[`seed: ${target.seedDir} (exists: ${formatExists(target.seedDir)})`, ...cloneLines].join('\n')}\n`;
    }
  }
}

/** Returns `yes` when `dir` exists, and `no` otherwise. */
function formatExists(dir: string): string {
  return existsSync(dir) ? 'yes' : 'no';
}

/** Resets the profiles of `target` and describes what it removed. */
function resetProfiles(target: ProfileRequestTarget): ProfileRequestOutcome {
  let outcome: ResetOutcome;
  let output: string;
  switch (target.kind) {
    case 'demo':
      outcome = removeClone(target.cloneDir);
      output = `removed the clone ${target.cloneDir}; the next probe or render of ${target.demo} copies the seed again\n`;
      break;
    case 'override':
      outcome = resetProfileDir(target.profileDir);
      output = `wiped ${target.profileDir} (from AIDEMO_CHROME_PROFILE)\n`;
      break;
    case 'repository':
      outcome = resetSeedAndClones(target);
      output = `wiped the seed ${target.seedDir} and removed every clone under ${target.cloneRoot}; sign in again with thor-demo login\n`;
      break;
  }
  return outcome.ok ? { ok: true, output } : outcome;
}

// endregion | Helpers
