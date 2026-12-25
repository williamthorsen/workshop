import { findBranchTicketRef } from '@williamthorsen/toolbelt.git/candidate';
import { hashString } from '@williamthorsen/toolbelt.strings/candidate';

import { type Invocation, refuse } from './invocation.ts';
import { composeProfileName } from './profile-names.ts';

/** An inclusive range of ports. */
export interface PortRange {
  max: number;
  min: number;
}

export const DEFAULT_PORT = '9222';

/**
 * The range in which the port of a branch that encodes no ticket falls, hashed from the repository and the branch. It
 * lies apart from the ticket range, so that a hashed port never takes a ticket's port and the two kinds stay
 * recognizable, and below 49152, where macOS starts assigning ephemeral ports.
 */
export const HASH_PORT_RANGE: PortRange = { max: 39_999, min: 30_000 };

/**
 * The range in which the port of a named profile without a recorded port falls, hashed from the profile's name. It lies
 * apart from both branch ranges, so that a named profile never takes the port of a working directory's own browser,
 * and below 49152, where macOS starts assigning ephemeral ports.
 */
export const NAMED_PORT_RANGE: PortRange = { max: 49_151, min: 40_000 };

/**
 * The range in which the port of a branch that encodes a ticket falls. Because it spans ten thousand ports, a ticket
 * numbered under ten thousand reads off the port's last four digits: Branch `321` debugs on 20321.
 */
export const TICKET_PORT_RANGE: PortRange = { max: 29_999, min: 20_000 };

/** Refuses a port that is not a valid TCP port number. */
export function assertValidPort(invocation: Invocation, port: string): void {
  if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65_535) {
    throw refuse(invocation, 'invalid-port', `invalid port: ${port} (must be 1–65535)`);
  }
}

/**
 * Derives a branch's debugging port: the ticket that the branch encodes, wrapped into the ticket range, else a hash of
 * `<repo>/<branch>` within the hash range, or of the bare branch when the repository is unknown.
 *
 * The branch is classified by its own name, so that a repository whose name begins with digits is not read as a
 * ticket.
 */
export function derivePort(branch: string, repo: string | undefined): number {
  const ref = findBranchTicketRef(branch);
  if (ref !== undefined) {
    const { max, min } = TICKET_PORT_RANGE;
    return min + (ref.number % (max - min + 1));
  }
  return hashString(repo === undefined ? branch : `${repo}/${branch}`, HASH_PORT_RANGE);
}

/** Derives a named profile's debugging port from its name alone, so that every working directory derives one port. */
export function deriveNamedPort(name: string): number {
  return hashString(name, NAMED_PORT_RANGE);
}

/**
 * Returns the port that a launch would use: the one given on the command line, already validated, else the one that a
 * named profile recorded at its last launch, else the one that a named profile's name derives, else the one derived
 * from the working context's repository and branch, else the default when no branch resolved.
 *
 * A named profile whose name is the one that the working context derives is that context's own profile, so it keeps
 * the branch's port.
 */
export function resolvePort(invocation: Invocation, given: string | undefined, recorded: number | undefined): string {
  if (given !== undefined) return given;
  if (recorded !== undefined) return String(recorded);
  const { branch, repo } = invocation.work;
  if (invocation.origin === 'named' && invocation.resolved !== undefined) {
    const { name } = invocation.resolved;
    const isOwnProfile = branch !== undefined && repo !== undefined && name === composeProfileName(repo, branch);
    if (!isOwnProfile) return String(deriveNamedPort(name));
  }
  if (branch === undefined) return DEFAULT_PORT;
  return String(derivePort(branch, repo));
}
