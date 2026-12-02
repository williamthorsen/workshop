import { mkdirSync } from 'node:fs';

import { describeError } from '@williamthorsen/toolbelt.errors';

import { prepareDemoProfile } from './prepare-demo-profile.ts';
import { markSeedChanged } from './seed-mark.ts';

/** How the entry point prepares the recording profile before it starts aidemo. */
export type ProfileSetup =
  | { readonly kind: 'clone'; readonly cloneDir: string; readonly seedDir: string }
  | { readonly kind: 'seed'; readonly markChanged: boolean; readonly seedDir: string };

/** The outcome of a setup: ready, with a line to report when it copied the seed, or refused with the reason. */
export type ProfileSetupOutcome =
  { readonly ok: true; readonly notice?: string } | { readonly ok: false; readonly message: string };

/**
 * Prepares the profile that `setup` describes: a demo's current clone of the seed, or the seed itself, which is marked
 * changed when a sign-in is about to change it.
 */
export function applyProfileSetup(setup: ProfileSetup): ProfileSetupOutcome {
  if (setup.kind === 'clone') {
    const preparation = prepareDemoProfile(setup);
    if (!preparation.ok) return preparation;

    return preparation.outcome === 'cloned'
      ? { ok: true, notice: `copied the seed profile ${setup.seedDir} into ${setup.cloneDir}` }
      : { ok: true };
  }

  try {
    if (setup.markChanged) markSeedChanged(setup.seedDir);
    else mkdirSync(setup.seedDir, { recursive: true });
  } catch (error) {
    return { ok: false, message: `cannot create ${setup.seedDir}: ${describeError(error)}` };
  }
  return { ok: true };
}
