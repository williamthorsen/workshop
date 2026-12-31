import { runLaunchctl } from '../launchctl/runLaunchctl.ts';
import { AGENT_DOMAINS, type AgentDomain, buildServiceTarget } from './agent-targets.ts';

/**
 * What launchd holds for an agent: nothing, or a loaded agent with the domain that holds it, the pid of its process
 * when one runs, and the exit code of its last run when it has exited.
 */
export type AgentState =
  { loaded: false } | { domain: AgentDomain; lastExitCode: number | undefined; loaded: true; pid: number | undefined };

/**
 * Reads whether launchd holds the agent and, when it does, the domain that holds it, its running pid, and its last
 * exit code. Looks in each domain in turn and reports the first that holds the agent.
 */
export async function readAgentState(label: string): Promise<AgentState> {
  for (const domain of AGENT_DOMAINS) {
    const state = await readDomainState(label, domain);
    if (state.loaded) return state;
  }
  return { loaded: false };
}

/** Reads whether the domain holds the agent and, when it does, its running pid and last exit code. */
export async function readDomainState(label: string, domain: AgentDomain): Promise<AgentState> {
  // `print` also fails for a domain that does not exist, such as `gui` on an account without a GUI login session.
  const { exitCode, output } = await runLaunchctl(['print', buildServiceTarget(label, domain)]);
  if (exitCode !== 0) return { loaded: false };

  const isRunning = /^\s*state = running$/m.test(output);
  const pid = /^\s*pid = (\d+)$/m.exec(output)?.[1];
  const lastExitCode = /^\s*last exit code = (-?\d+)$/m.exec(output)?.[1];

  return {
    domain,
    lastExitCode: lastExitCode === undefined ? undefined : Number(lastExitCode),
    loaded: true,
    pid: isRunning && pid !== undefined ? Number(pid) : undefined,
  };
}
