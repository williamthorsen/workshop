import { resolveProfileState } from './browser-process.ts';
import { type Invocation, requireCommand } from './invocation.ts';
import { composeProfileEntry, listProfileNames, resolveDefaultPort, resolveProfileFacts } from './profiles.ts';
import type { ListResult, ProfileEntry } from './results.ts';

/**
 * Returns every profile, or every stale one, with its running and debugging state, derived from the port at which the
 * profile is expected to answer when the process list cannot be read.
 */
export function listProfiles(invocation: Invocation, isStaleOnly: boolean): ListResult {
  requireCommand(invocation, 'curl');
  requireCommand(invocation, 'pgrep');
  const entries = listProfileNames(invocation)?.flatMap((name): ProfileEntry[] => {
    const dir = `${invocation.profilesDir}/${name}`;
    const facts = resolveProfileFacts(invocation, dir);
    if (isStaleOnly && facts.stale !== true) return [];
    const defaultPort = resolveDefaultPort(facts);
    const state = resolveProfileState(invocation, dir, defaultPort === undefined ? undefined : String(defaultPort));
    return [composeProfileEntry(invocation, name, state, facts)];
  });
  return { entries, isStaleOnly, profilesDir: invocation.profilesDir, type: 'list' };
}
