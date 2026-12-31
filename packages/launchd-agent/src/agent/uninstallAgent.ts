import { rm } from 'node:fs/promises';

import { runLaunchctl } from '../launchctl/runLaunchctl.ts';
import { AGENT_DOMAINS, buildServiceTarget, findPlistPath } from './agent-targets.ts';

/** What `uninstallAgent` found: whether launchd held the agent, in either domain, when it was booted out. */
export interface UninstallOutcome {
  wasLoaded: boolean;
}

/**
 * Boots the agent out of every domain that holds it and removes its plist, leaving nothing for launchd to load at the
 * next login. Rejects, keeping the plist, when a bootout fails while that domain still holds the agent.
 */
export async function uninstallAgent(label: string): Promise<UninstallOutcome> {
  let wasLoaded = false;

  for (const domain of AGENT_DOMAINS) {
    const serviceTarget = buildServiceTarget(label, domain);
    const bootout = await runLaunchctl(['bootout', serviceTarget]);
    if (bootout.exitCode === 0) {
      wasLoaded = true;
    } else if ((await runLaunchctl(['print', serviceTarget])).exitCode === 0) {
      throw new Error(`launchctl bootout failed while launchd still holds ${label}: ${bootout.output.trim()}`);
    }
  }

  await rm(findPlistPath(label), { force: true });

  return { wasLoaded };
}
