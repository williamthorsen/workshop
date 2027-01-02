import { readFile } from 'node:fs/promises';

import { describeError, isError } from '@williamthorsen/toolbelt.errors';

import { type AgentCalendarTime, CALENDAR_FIELDS } from '../plist/calendar-times.ts';
import { parsePlist, type PlistDict, type PlistValue } from '../plist/parsePlist.ts';
import type { AgentSpec, AgentTrigger } from '../plist/renderPlist.ts';
import { type AgentDomain, findDomainForSessionType, findPlistPath } from './agent-targets.ts';

/** The top-level keys that `renderPlist` writes. */
const PLIST_KEYS = new Set([
  'EnvironmentVariables',
  'KeepAlive',
  'Label',
  'LimitLoadToSessionType',
  'ProgramArguments',
  'RunAtLoad',
  'StandardErrorPath',
  'StandardOutPath',
  'StartCalendarInterval',
  'StartInterval',
]);

/**
 * Reads the installed agent's plist back into the spec that renders it, or resolves with `undefined` when the plist
 * does not exist. The spec's `environment` holds every variable that the plist sets, `PATH` included, so it can differ
 * from the spec that was installed and still render the same plist. Its `domain` is the one to which the plist's
 * `LimitLoadToSessionType` confines the agent, and is absent when the plist does not set the key. Rejects, naming the
 * path, when the plist cannot be read or contains anything that `renderPlist` does not write, such as a binary plist,
 * an unknown key, or two trigger keys.
 */
export async function readAgentSpec(label: string): Promise<AgentSpec | undefined> {
  const plistPath = findPlistPath(label);

  let xml: string;
  try {
    xml = await readFile(plistPath, 'utf8');
  } catch (error) {
    if (isError(error) && 'code' in error && error.code === 'ENOENT') return undefined;
    throw new Error(`Could not read the agent plist ${plistPath}: ${describeError(error)}`, { cause: error });
  }

  try {
    return buildSpec(parsePlist(xml));
  } catch (error) {
    throw new Error(`Could not read the agent plist ${plistPath}: ${describeError(error)}`, { cause: error });
  }
}

// region | Helpers

/** Maps the plist's root dictionary to the spec that renders it. */
function buildSpec(root: PlistValue): AgentSpec {
  const plist = requireDict(root, 'The plist');
  for (const key of Object.keys(plist)) {
    if (!PLIST_KEYS.has(key)) throw new Error(`The plist sets \`${key}\`, which \`renderPlist\` does not write.`);
  }

  const runAtLoad = plist['RunAtLoad'];
  if (typeof runAtLoad !== 'boolean') throw new TypeError('`RunAtLoad` must be true or false.');

  const programArguments = requireStringList(plist['ProgramArguments'], '`ProgramArguments`');
  if (programArguments.length === 0) throw new Error('`ProgramArguments` must name a program.');

  const domain = readDomain(plist);
  return {
    ...(domain !== undefined && { domain }),
    environment: requireStringDict(plist['EnvironmentVariables'], '`EnvironmentVariables`'),
    label: requireString(plist['Label'], '`Label`'),
    logDir: readLogDir(plist),
    programArguments,
    trigger: readTrigger(plist, runAtLoad),
  };
}

/** Tells a plist array from the other values, which `Array.isArray` does not narrow for a readonly array. */
function isList(value: PlistValue | undefined): value is readonly PlistValue[] {
  return Array.isArray(value);
}

/** Maps one `StartCalendarInterval` dictionary to the calendar time that renders it. */
function readCalendarTime(value: PlistValue): AgentCalendarTime {
  const entries = requireDict(value, 'A `StartCalendarInterval` time');
  const time: AgentCalendarTime = {};

  for (const [key, fieldValue] of Object.entries(entries)) {
    const field = CALENDAR_FIELDS.find((candidate) => candidate.key === key)?.field;
    if (field === undefined)
      throw new Error(`\`StartCalendarInterval\` sets \`${key}\`, which is not a calendar field.`);
    if (typeof fieldValue !== 'number') throw new TypeError(`\`StartCalendarInterval\` \`${key}\` must be an integer.`);
    time[field] = fieldValue;
  }
  return time;
}

/** Maps the plist's `LimitLoadToSessionType` to the domain to which it confines the agent. */
function readDomain(plist: PlistDict): AgentDomain | undefined {
  const sessionType = plist['LimitLoadToSessionType'];
  if (sessionType === undefined) return undefined;

  const domain = typeof sessionType === 'string' ? findDomainForSessionType(sessionType) : undefined;
  if (domain === undefined) throw new Error('`LimitLoadToSessionType` must be "Aqua" or "Background".');
  return domain;
}

/** Returns the directory that contains both log files, which must be `stdout.log` and `stderr.log` in one directory. */
function readLogDir(plist: PlistDict): string {
  const stdoutPath = requireString(plist['StandardOutPath'], '`StandardOutPath`');
  const stderrPath = requireString(plist['StandardErrorPath'], '`StandardErrorPath`');
  const logDir = stdoutPath.endsWith('/stdout.log') ? stdoutPath.slice(0, -'/stdout.log'.length) : '';

  if (logDir === '' || stderrPath !== `${logDir}/stderr.log`) {
    throw new Error(
      `The log paths "${stdoutPath}" and "${stderrPath}" must be stdout.log and stderr.log in one directory.`,
    );
  }
  return logDir;
}

/**
 * Maps the plist's trigger keys and `RunAtLoad` to the trigger that renders them. Only a calendar trigger can skip the
 * start at load.
 */
function readTrigger(plist: PlistDict, runAtLoad: boolean): AgentTrigger {
  const keepAlive = plist['KeepAlive'];
  const calendar = plist['StartCalendarInterval'];
  const interval = plist['StartInterval'];
  const keys = [keepAlive, calendar, interval].filter((value) => value !== undefined);
  if (keys.length > 1) {
    throw new Error('The plist sets more than one of `KeepAlive`, `StartCalendarInterval`, and `StartInterval`.');
  }
  if (!runAtLoad && calendar === undefined) {
    throw new Error('`RunAtLoad` can be false only with `StartCalendarInterval`.');
  }

  if (keepAlive !== undefined) {
    if (keepAlive !== true) throw new Error('`KeepAlive` must be true.');
    return { keepAlive: true };
  }

  if (interval !== undefined) {
    if (typeof interval !== 'number') throw new TypeError('`StartInterval` must be an integer.');
    return { startIntervalSec: interval };
  }

  if (calendar !== undefined) {
    const loadOption: { runAtLoad?: false } = runAtLoad ? {} : { runAtLoad: false };
    if (!isList(calendar)) return { ...loadOption, startCalendarInterval: readCalendarTime(calendar) };
    // `renderPlist` writes a single time as a dictionary, so only a list of several renders back as an array.
    if (calendar.length < 2) throw new Error('A `StartCalendarInterval` array must list at least two times.');
    return { ...loadOption, startCalendarInterval: calendar.map((time) => readCalendarTime(time)) };
  }

  return { runAtLoad: true };
}

/** Returns the value as a dictionary, or throws naming what it describes when it is missing or of another type. */
function requireDict(value: PlistValue | undefined, description: string): PlistDict {
  if (value === undefined) throw new Error(`${description} is missing.`);
  if (typeof value !== 'object' || isList(value)) throw new Error(`${description} must be a dictionary.`);
  return value;
}

/** Returns the value as a string, or throws naming what it describes when it is missing or of another type. */
function requireString(value: PlistValue | undefined, description: string): string {
  if (value === undefined) throw new Error(`${description} is missing.`);
  if (typeof value !== 'string') throw new TypeError(`${description} must be a string.`);
  return value;
}

/** Returns the value as a dictionary of strings, or throws naming what it describes. */
function requireStringDict(value: PlistValue | undefined, description: string): Record<string, string> {
  const entries = Object.entries(requireDict(value, description)).map(([key, entry]): [string, string] => [
    key,
    requireString(entry, `${description} \`${key}\``),
  ]);
  return Object.fromEntries(entries);
}

/** Returns the value as a list of strings, or throws naming what it describes when it is not one. */
function requireStringList(value: PlistValue | undefined, description: string): readonly string[] {
  if (value === undefined) throw new Error(`${description} is missing.`);
  if (!isList(value)) throw new Error(`${description} must be an array.`);
  return value.map((item, index) => requireString(item, `${description} item ${index + 1}`));
}

// endregion | Helpers
