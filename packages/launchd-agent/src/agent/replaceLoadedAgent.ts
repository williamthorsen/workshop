import { setTimeout } from 'node:timers/promises';

import { runLaunchctl } from '../launchctl/runLaunchctl.ts';
import { AGENT_DOMAINS, type AgentDomain, buildDomainTarget, buildServiceTarget } from './agent-targets.ts';

/** How often, and for how long, a replacement waits for launchd to finish dropping the previous instance. */
const BOOTOUT_POLL_MS = 100;
const BOOTOUT_TIMEOUT_MS = 10_000;

/**
 * Boots out whatever launchd holds under the label in either domain, waits until launchd has dropped it from both,
 * then bootstraps the plist into the given domain, so that the agent is never loaded in two domains.
 *
 * `bootout` can return while launchd is still tearing the service down, and a `bootstrap` issued in that window
 * fails with only launchctl's generic advice to retry as root.
 */
export async function replaceLoadedAgent(label: string, plistPath: string, domain: AgentDomain): Promise<void> {
  // A bootout that fails found nothing loaded, which is the state that the wait below looks for anyway.
  for (const loadedDomain of AGENT_DOMAINS) {
    await runLaunchctl(['bootout', buildServiceTarget(label, loadedDomain)]);
  }

  for (let waitedMs = 0; ; waitedMs += BOOTOUT_POLL_MS) {
    const holdingDomain = await findHoldingDomain(label);
    if (holdingDomain === undefined) break;
    if (waitedMs >= BOOTOUT_TIMEOUT_MS) {
      throw new Error(
        `launchd still held ${label} in the ${holdingDomain} domain ${BOOTOUT_TIMEOUT_MS / 1000}s after bootout.`,
      );
    }
    await setTimeout(BOOTOUT_POLL_MS);
  }

  const bootstrap = await runLaunchctl(['bootstrap', buildDomainTarget(domain), plistPath]);
  if (bootstrap.exitCode !== 0) {
    throw new Error(`launchctl bootstrap failed: ${bootstrap.output.trim()}`);
  }
}

// region | Helpers

/** Finds the first domain that still holds the agent, or `undefined` when neither does. */
async function findHoldingDomain(label: string): Promise<AgentDomain | undefined> {
  for (const domain of AGENT_DOMAINS) {
    if ((await runLaunchctl(['print', buildServiceTarget(label, domain)])).exitCode === 0) return domain;
  }
  return undefined;
}

// endregion | Helpers
