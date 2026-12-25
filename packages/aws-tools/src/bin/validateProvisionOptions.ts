import { UsageError } from '@williamthorsen/toolbelt.cli/candidate';

import { resolveIdentity } from '../ses/resolveIdentity.ts';

/**
 * Returns the options of a `provision-sender` run with `--identity` defaulted to the From address's domain,
 * throwing a `UsageError` for a missing or invalid one.
 */
export function validateProvisionOptions(flags: ProvisionSenderFlags): ProvisionOptions {
  const profile = requireFlag('profile', flags.profile);
  const user = requireFlag('user', flags.user);
  const from = requireFlag('from', flags.from);
  const region = requireFlag('region', flags.region);
  const project = requireFlag('project', flags.project);

  const resolved = resolveIdentity({ from, identity: flags.identity }, (field) => `--${field}`);
  if (!resolved.ok) throw new UsageError(resolved.problem);

  return { from, identity: resolved.identity, identityFlag: flags.identity, profile, project, region, user };
}

/** The options of a run, once validated. */
export interface ProvisionOptions {
  readonly from: string;
  readonly identity: string;
  /** The `--identity` value as given, which is `undefined` when the identity defaults to the From domain. */
  readonly identityFlag: string | undefined;
  readonly profile: string;
  readonly project: string;
  readonly region: string;
  readonly user: string;
}

/** The parsed `provision-sender` flags that name the run's targets. */
export interface ProvisionSenderFlags {
  readonly from?: string | undefined;
  readonly identity?: string | undefined;
  readonly profile?: string | undefined;
  readonly project?: string | undefined;
  readonly region?: string | undefined;
  readonly user?: string | undefined;
}

// region | Helpers

/** Returns a flag's value, throwing a `UsageError` when it is absent or empty. */
function requireFlag(name: string, value: string | undefined): string {
  if (value === undefined || value === '') throw new UsageError(`--${name} is required`);
  return value;
}

// endregion | Helpers
