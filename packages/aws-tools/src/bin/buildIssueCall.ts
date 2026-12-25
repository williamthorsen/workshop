import { SES_ROUTE_NAME } from '../ses/createSesRoute.ts';
import type { ProvisionOptions } from './validateProvisionOptions.ts';

/**
 * Returns the `thor-secret issue` call that issues the sender's first key: a secret named after the IAM user, the
 * SES issuer, and the settings that the issuer's route reads. `identity` is included only when `--identity` was
 * given, because the route defaults it to the From address's domain as this command does.
 */
export function buildIssueCall(options: ProvisionOptions): IssueCall {
  const { from, identityFlag, profile, region, user } = options;
  return {
    issuer: SES_ROUTE_NAME,
    secret: user,
    settings: { profile, user, region, from, ...(identityFlag !== undefined && { identity: identityFlag }) },
  };
}

/** The arguments of a `thor-secret issue` call, which a renderer formats as a command. */
export interface IssueCall {
  readonly issuer: string;
  readonly secret: string;
  /** The `--setting` pairs, by name, in the order that the command passes them. */
  readonly settings: Readonly<Record<string, string>>;
}
