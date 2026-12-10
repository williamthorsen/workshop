import { UsageError } from '@williamthorsen/toolbelt.cli/candidate';

// The characters that IAM allows in a policy name, which embeds the From address's local part.
const POLICY_NAME_PATTERN = /^[\w+=,.@-]+$/;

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

  const at = from.lastIndexOf('@');
  const localPart = from.slice(0, at);
  const domain = from.slice(at + 1);
  if (at <= 0 || domain === '' || /\s/.test(from)) {
    throw new UsageError(`--from takes an email address, not '${from}'`);
  }
  if (!POLICY_NAME_PATTERN.test(localPart)) {
    throw new UsageError(
      `--from's local part '${localPart}' names the policy, so it may contain only letters, digits, and +=,.@_-`,
    );
  }

  const identity = flags.identity ?? domain;
  if (identity.includes('@')) {
    throw new UsageError(`--identity takes a domain, not an email address: '${identity}'`);
  }

  return { from, identity, profile, project, region, scope: flags.scope, user };
}

/** The options of a run, once validated. */
export interface ProvisionOptions {
  readonly from: string;
  readonly identity: string;
  readonly profile: string;
  readonly project: string;
  readonly region: string;
  readonly scope: string | undefined;
  readonly user: string;
}

/** The parsed `provision-sender` flags that name the run's targets. */
export interface ProvisionSenderFlags {
  readonly from?: string | undefined;
  readonly identity?: string | undefined;
  readonly profile?: string | undefined;
  readonly project?: string | undefined;
  readonly region?: string | undefined;
  readonly scope?: string | undefined;
  readonly user?: string | undefined;
}

// region | Helpers

/** Returns a flag's value, throwing a `UsageError` when it is absent or empty. */
function requireFlag(name: string, value: string | undefined): string {
  if (value === undefined || value === '') throw new UsageError(`--${name} is required`);
  return value;
}

// endregion | Helpers
