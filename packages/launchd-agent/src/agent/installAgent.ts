import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { resolveHomebrewBin } from '../homebrew/resolveHomebrewBin.ts';
import { CALENDAR_FIELDS, listCalendarTimes } from '../plist/calendar-times.ts';
import { type AgentSpec, type AgentTrigger, renderPlist } from '../plist/renderPlist.ts';
import { AGENT_DOMAINS, type AgentDomain, findAgentsDir, findPlistPath } from './agent-targets.ts';
import { readDomainState } from './readAgentState.ts';
import { replaceLoadedAgent } from './replaceLoadedAgent.ts';

/** What `installAgent` did: the plist's path, and whether it wrote the plist or loaded the agent. */
export interface InstallOutcome {
  changed: boolean;
  plistPath: string;
}

/**
 * Brings the agent up to date with the spec: writes the plist when it differs from the one on disk, and bootstraps it
 * into the spec's domain when the plist was written or that domain alone does not hold the agent, replacing whatever
 * either domain had loaded under the same label. Leaves an agent whose plist already matches and that only the spec's
 * domain holds untouched. Rejects a spec that launchd could not run before writing anything.
 */
export async function installAgent(spec: AgentSpec): Promise<InstallOutcome> {
  assertSpecIsInstallable(spec);
  const plistPath = findPlistPath(spec.label);

  await mkdir(spec.logDir, { recursive: true });
  await mkdir(findAgentsDir(), { recursive: true });

  const domain = spec.domain ?? 'gui';
  const plist = renderPlist(spec, { homebrewBin: await resolveHomebrewBin() });
  const isPlistCurrent = (await readExistingPlist(plistPath)) === plist;
  if (isPlistCurrent && (await isLoadedOnlyIn(spec.label, domain))) {
    return { changed: false, plistPath };
  }

  if (!isPlistCurrent) await writeFile(plistPath, plist);
  try {
    await replaceLoadedAgent(spec.label, plistPath, domain);
  } catch (error) {
    // Remove a plist that launchd may not have loaded, so that the next install sees a difference and retries.
    if (!isPlistCurrent) await rm(plistPath, { force: true });
    throw error;
  }

  return { changed: true, plistPath };
}

// region | Helpers

/**
 * Throws when a calendar trigger does not name any time, which launchd would never run, or sets a field to a value
 * that is not an integer in the field's range.
 */
function assertCalendarIsInstallable(label: string, trigger: AgentTrigger): void {
  if (!('startCalendarInterval' in trigger)) return;

  const times = listCalendarTimes(trigger.startCalendarInterval);
  if (times.length === 0) {
    throw new Error(`Invalid calendar trigger for ${label}: The trigger must name at least one time.`);
  }

  for (const time of times) {
    for (const { field, max, min } of CALENDAR_FIELDS) {
      const value = time[field];
      if (value !== undefined && !(Number.isSafeInteger(value) && value >= min && value <= max)) {
        throw new Error(
          `Invalid calendar trigger for ${label}: \`${field}\` is ${value}, but must be an integer from ${min} to ${max}.`,
        );
      }
    }
  }
}

/** Throws when the label cannot name a plist file, the program is not an absolute path, or the trigger is invalid. */
function assertSpecIsInstallable({ label, programArguments, trigger }: AgentSpec): void {
  // The label names the plist file, so a separator would write it outside the agents directory.
  if (label === '' || label.includes('/')) {
    throw new Error(`Invalid agent label "${label}": A label must be non-empty and must not contain "/".`);
  }

  const program = programArguments[0];
  if (program === undefined || !path.isAbsolute(program)) {
    throw new Error(`Invalid program for ${label}: The first program argument must be an absolute path.`);
  }

  assertCalendarIsInstallable(label, trigger);
}

/** Reports whether the domain holds the agent and the other domain does not. */
async function isLoadedOnlyIn(label: string, domain: AgentDomain): Promise<boolean> {
  if (!(await readDomainState(label, domain)).loaded) return false;

  for (const otherDomain of AGENT_DOMAINS) {
    if (otherDomain !== domain && (await readDomainState(label, otherDomain)).loaded) return false;
  }
  return true;
}

/** Reads the plist on disk, or returns `undefined` when it cannot be read, which makes the install rewrite it. */
async function readExistingPlist(plistPath: string): Promise<string | undefined> {
  try {
    return await readFile(plistPath, 'utf8');
  } catch {
    return undefined;
  }
}

// endregion | Helpers
