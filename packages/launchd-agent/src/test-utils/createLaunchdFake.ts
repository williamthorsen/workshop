import type { AgentDomain } from '../agent/agent-targets.ts';
import type { LaunchctlRun } from '../launchctl/runLaunchctl.ts';
import { buildLaunchctlRun } from './buildLaunchctlRun.ts';

/** A stand-in for launchd that one agent's tests drive through `runLaunchctl`. */
export interface LaunchdFake {
  /** The arguments of every launchctl call, in order. */
  readonly calls: string[][];
  /** The domains that hold the agent. */
  readonly domains: Set<AgentDomain>;
  /** Answers one launchctl call by the domain that its target names. */
  run(args: readonly string[]): Promise<LaunchctlRun>;
}

/**
 * Creates a launchd that holds the agent in the given domains. `print` and `kickstart` succeed in a domain that holds
 * it, `bootout` drops it from its domain, and `bootstrap` loads it into the domain that its target names.
 */
export function createLaunchdFake(held: Iterable<AgentDomain> = [], printOutput = 'state = running\n'): LaunchdFake {
  const calls: string[][] = [];
  const domains = new Set(held);

  /** Records the call and answers it. */
  function run(args: readonly string[]): Promise<LaunchctlRun> {
    calls.push([...args]);
    return Promise.resolve(answer(args));
  }

  /** Answers the call from the domains that hold the agent, updating them for `bootout` and `bootstrap`. */
  function answer(args: readonly string[]): LaunchctlRun {
    const [subcommand] = args;
    const domain = findTargetDomain(args);
    if (domain === undefined) return buildLaunchctlRun(64, 'Unrecognized target');

    switch (subcommand) {
      case 'bootout':
        return domains.delete(domain) ? buildLaunchctlRun(0) : buildLaunchctlRun(3, 'No such process\n');
      case 'bootstrap':
        domains.add(domain);
        return buildLaunchctlRun(0);
      case 'kickstart':
      case 'print':
        return domains.has(domain)
          ? buildLaunchctlRun(0, printOutput)
          : buildLaunchctlRun(113, 'Could not find service');
      default:
        return buildLaunchctlRun(64, `Unknown subcommand ${subcommand}`);
    }
  }

  return { calls, domains, run };
}

// region | Helpers

/** Finds the domain that the call's domain or service target names. */
function findTargetDomain(args: readonly string[]): AgentDomain | undefined {
  for (const arg of args) {
    const domain = /^(gui|user)\/\d*(?:\/|$)/.exec(arg)?.[1];
    if (domain === 'gui' || domain === 'user') return domain;
  }
  return undefined;
}

// endregion | Helpers
