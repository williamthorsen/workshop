import { runLaunchctl } from '../launchctl/runLaunchctl.ts';
import { buildServiceTarget } from './agent-targets.ts';
import { readAgentState } from './readAgentState.ts';

/**
 * Kills the agent's process and starts it again, in whichever domain holds it. A keep-alive agent otherwise runs the
 * code that it loaded until its process exits. Rejects when launchd does not hold the agent.
 */
export async function restartAgent(label: string): Promise<void> {
  const state = await readAgentState(label);
  if (!state.loaded) {
    throw new Error(`Cannot restart ${label}: launchd does not hold it in the gui or the user domain.`);
  }

  const { exitCode, output } = await runLaunchctl(['kickstart', '-k', buildServiceTarget(label, state.domain)]);
  if (exitCode !== 0) {
    throw new Error(`launchctl kickstart failed: ${output.trim()}`);
  }
}
