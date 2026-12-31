import { homedir } from 'node:os';
import path from 'node:path';

/**
 * The launchd domain that holds a per-user agent: `gui`, which exists while the user has a GUI login session, or
 * `user`, which exists without one.
 */
export type AgentDomain = 'gui' | 'user';

/** The domains in which an agent is looked for, in the order in which they are probed. */
export const AGENT_DOMAINS: readonly AgentDomain[] = ['gui', 'user'];

/** The `LimitLoadToSessionType` value that confines an agent to each domain. */
const SESSION_TYPES: Readonly<Record<AgentDomain, string>> = { gui: 'Aqua', user: 'Background' };

/** Builds the launchd domain target of the current uid. */
export function buildDomainTarget(domain: AgentDomain): string {
  return `${domain}/${process.getuid?.() ?? ''}`;
}

/** Builds the service target that launchctl subcommands address an agent by: its domain over its label. */
export function buildServiceTarget(label: string, domain: AgentDomain): string {
  return `${buildDomainTarget(domain)}/${label}`;
}

/** Locates the directory that launchd reads user agents from. */
export function findAgentsDir(): string {
  return path.join(homedir(), 'Library/LaunchAgents');
}

/** Finds the domain that a `LimitLoadToSessionType` value confines an agent to, or `undefined` for another value. */
export function findDomainForSessionType(sessionType: string): AgentDomain | undefined {
  return AGENT_DOMAINS.find((domain) => SESSION_TYPES[domain] === sessionType);
}

/** Locates an agent's plist: the label as a filename, in launchd's user-agent directory. */
export function findPlistPath(label: string): string {
  return path.join(findAgentsDir(), `${label}.plist`);
}

/** Finds the `LimitLoadToSessionType` value that confines an agent to the domain. */
export function findSessionType(domain: AgentDomain): string {
  return SESSION_TYPES[domain];
}
